import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FPS, type Plan } from './scene-schema';
import { interaction,type StudioMode } from './provider';
import {voxSpeech,checkVoxWav,VOX_PROFILE} from './vox-provider';
const exec=promisify(execFile);
const SR=24000;
export const SAMPLES_PER_FRAME=SR/FPS;
export type VoiceSegment={samples:Int16Array; frames:number; voiced:boolean};
export const VOICE = 'Fenrir';
const BASE_MODEL='gemini-3.8-flash-tts';
function samplesFromRaw(b:Buffer){
  const arr=new Int16Array(Math.floor(b.length/2));
  for(let i=0;i<arr.length;i++) arr[i]=b.readInt16LE(i*2);
  return arr;
}
export function makeWav(samples:Int16Array){
  const head=Buffer.alloc(44);head.write('RIFF');head.writeUInt32LE(36+samples.length*2,4);head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(SR,24);head.writeUInt32LE(SR*2,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write('data',36);head.writeUInt32LE(samples.length*2,40);
  return Buffer.concat([head,Buffer.from(samples.buffer,samples.byteOffset,samples.byteLength)]);
}
function normalize(input:string,pace:number){
  return new Promise<Int16Array>((resolve,reject)=>{
    const args=['-hide_banner','-loglevel','error','-nostdin','-i',input,'-vn','-ac','1','-ar',String(SR),'-af',`atempo=${pace}`,'-f','s16le','pipe:1'];
    const child=spawn(process.env.FFMPEG_PATH||'ffmpeg',args,{stdio:['ignore','pipe','ignore']});
    let bytes=0; const blocks:Buffer[]=[];
    const timer=setTimeout(()=>child.kill('SIGKILL'),15000);
    child.stdout.on('data',(data:Buffer)=>{bytes+=data.length;if(bytes>SR*2*40)child.kill('SIGKILL');else blocks.push(data);});
    child.once('error',()=>{clearTimeout(timer);reject(new Error('FFmpeg voice processing is unavailable.'));});
    child.once('close',code=>{clearTimeout(timer);if(code!==0||bytes<SR*.25||bytes>SR*2*40){reject(new Error('The narration audio was invalid.'));return;}resolve(samplesFromRaw(Buffer.concat(blocks)));});
  });
}
function checkedProviderWav(raw:Buffer) {
  if(raw.length<1200 || raw.length>SR*2*90 || raw.toString('ascii',0,4)!=='RIFF' || raw.toString('ascii',8,12)!=='WAVE' || raw.readUInt32LE(4)!==raw.length-8) throw new Error('Google returned an invalid or incomplete narration WAV.');
  let fmt=false;let sound=false;
  for(let i=12;i+8<=raw.length;){
    const type=raw.toString('ascii',i,i+4);const length=raw.readUInt32LE(i+4);
    if(i+8+length>raw.length) break;
    if(type==='fmt ' && length>=16) fmt=raw.readUInt16LE(i+8)===1&&raw.readUInt16LE(i+10)===1&&raw.readUInt32LE(i+12)===SR&&raw.readUInt16LE(i+22)===16;
    if(type==='data'&&length>1000&&length%2===0) sound=true;
    i+=8+length+(length%2);
  }
  if(!fmt||!sound) throw new Error('Google returned an unexpected narration audio format.');
}
const configuredEspeak = () => process.env.ESPEAK_PATH?.trim() || 'espeak-ng';
async function espeakTts(script:string, dest:string, locale:Plan['locale']){
  try { await exec(configuredEspeak(),['-v',locale==='ar'?'ar':'en-us','-s','168','-w',dest,'--',script],{timeout:8000,maxBuffer:100_000}); return true; }
  catch { return false; }
}
async function liveTts(script:string,dest:string,locale:Plan['locale']){
  const model=process.env.WATAD_GEMINI_TTS_MODEL||BASE_MODEL;
  const localeStyle=locale==='ar'?'Use clear, natural Iraqi Arabic pronunciation, with light conversational energy.':'Use clear natural English pronunciation, with conversational energy.';
  const response=await interaction({
    model,
    input:[{type:'user_input',content:[{type:'text',text:script,annotations:[{type:'speech_metadata',style:localeStyle+' Speak the supplied text verbatim, one speaker only; no added words, music, or effects.'}]}]}],
    response_format:{type:'audio',mime_type:'audio/wav',sample_rate:SR},
    generation_config:{speech_config:[{voice:VOICE}]},
  },105_000,locale,'Google Fenrir',5_000_000);
  const encoded=response.findLast(p=>p.type==='audio'&&typeof p.data==='string')?.data;
  if(!encoded||!/^[0-9A-Za-z+/=\s]+$/.test(encoded)) throw new Error('Google Fenrir returned no narration.');
  const raw=Buffer.from(encoded,'base64');
  checkedProviderWav(raw);
  const draft=dest+'.tmp';await writeFile(draft,raw,{mode:0o600});await rename(draft,dest);
}
function headTail(raw:Int16Array){
  let from=0; let to=raw.length; const step=SR/100;
  const signal=(at:number)=>{let n=0;for(let i=at;i<Math.min(at+step,raw.length);i++)n+=Math.abs(raw[i]);return n/step>110;};
  while(from<raw.length-step&&!signal(from))from+=step;
  while(to>step&&!signal(to-step))to-=step;
  if(to<=from||to-from<SR*.12) return null;
  return raw.subarray(Math.max(0,from-SR*.05),Math.min(raw.length,to+SR*.10));
}
function frameSegment(raw:Int16Array|undefined, duration:number): VoiceSegment {
  const trimmed=raw&&headTail(raw);
  if(raw&&!trimmed) throw new Error('Narration did not contain audible speech.');
  const frames=trimmed? Math.ceil((trimmed.length+.23*SR)/SAMPLES_PER_FRAME):Math.ceil(duration*FPS);
  const samples=new Int16Array(frames*SAMPLES_PER_FRAME);
  if(trimmed) samples.set(trimmed,Math.floor(.12*SR));
  return {samples,frames,voiced:!!trimmed};
}
export async function makeAudio(plan:Plan,mode:StudioMode, folder:string, previousFolder?:string, progress?:(i:number)=>void,professional=false){
  const directory=join(folder,'voice');await mkdir(directory,{recursive:true,mode:0o700});
  const segments:VoiceSegment[]=[];
  const localPro=mode==='local'&&professional;
  if(mode==='demo'&&professional)throw new Error('The narration audio is not a professional source.');
  for(const [index,scene] of plan.scenes.entries()){
    const key=createHash('sha256').update(JSON.stringify([mode, localPro?VOX_PROFILE:(process.env.WATAD_GEMINI_TTS_MODEL||BASE_MODEL),localPro?'voxcpm2':VOICE,plan.locale,scene.narration])).digest('hex');
    const file=join(directory,`${key}.wav`);
    let exists=false;
    if(previousFolder) {
      try {
        const previous=join(previousFolder,'voice',`${key}.wav`);
        if(mode==='live') checkedProviderWav(await readFile(previous));
        if(localPro) checkVoxWav(await readFile(previous));
        await copyFile(previous,file); exists=true;
      } catch { exists=false; }
    }
    if(!exists) {
      if(mode==='live'){await liveTts(scene.narration,file,plan.locale);exists=true;}
      else if(localPro){
        try{
          const wav=await voxSpeech(scene.narration,plan.locale);
          const draft=file+'.tmp';await writeFile(draft,wav,{mode:0o600});await rename(draft,file);
          exists=true;
        }catch{throw new Error(plan.locale==='ar'?'الصوت المحلي: ما اكتمل التعليق العصبي. ما استبدلناه بصوت النظام.':'Local speech synthesis failed; no system voice was substituted.');}
      }else {
        exists=await espeakTts(scene.narration,file,plan.locale);
        if(mode==='local'&&!exists)throw new Error(plan.locale==='ar'?'الصوت المحلي يحتاج eSpeak-ng وإعداد دعم اللغة على الخادم.':'Local speech requires a working eSpeak-ng installation and language support.');
      }
    }
    const raw=exists?await normalize(file,plan.pace):undefined;
    const dur=Math.min(5,Math.max(2.4,scene.narration.split(/\s+/u).length*.27))/plan.pace;
    segments.push(frameSegment(raw,dur));
    progress?.(index+1);
  }
  return segments;
}

const TAU=Math.PI*2;
function sin(hz:number,t:number){return Math.sin(TAU*hz*t);}
type Hit = {frame: number; kind: 'pop' | 'impact' | 'whoosh' | 'riser'};
export function soundMix(segments:VoiceSegment[],plan:Plan,hits:Hit[]):Buffer{
  const length=segments.reduce((n,s)=>n+s.samples.length,0);
  const speech=new Int16Array(length);let offset=0;
  for(const s of segments){speech.set(s.samples,offset);offset+=s.samples.length;}
  const acc=new Float32Array(length);
  // A generated, license-free bed. Limit transients and keep ambience below speech.
  const tempo=plan.energy==='high-energy'?132:plan.energy==='cinematic'?84:108;
  const notes=plan.energy==='cinematic'?[130.81,155.56,196,233.08]:[130.81,164.81,196,246.94];
  let envelope=0;
  for(let i=0;i<length;i++){
    const t=i/SR,beat=t*tempo/60,frac=beat-Math.floor(beat);
    const voice=speech[i]/32768;
    const peak=Math.min(1,Math.abs(voice)*7);
    envelope+= (peak-envelope)*(peak>envelope?.008:.0010);
    const duck=1-.68*envelope;
    let bed=0;
    for(let k=0;k<notes.length;k++) bed+=sin(notes[k]*(k===0?.5:1),t)*(.56+.44*sin(.08+k*.014,t))/6;
    const pluck=sin(notes[Math.floor(beat/2)%notes.length]*2,t)*Math.exp(-frac*8)*.18;
    const fade=Math.min(1,t*6,(length-i)/(SR*.26));
    acc[i]=(bed*.062+pluck*.045)*duck*fade + voice*.84;
  }
  let seed=10595;
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x80000000-1;};
  for(const hit of hits.slice(0,35)){
    const starts=Math.round(hit.frame*SAMPLES_PER_FRAME);
    const duration=hit.kind==='pop'?.155:hit.kind==='impact'?.32:hit.kind==='riser'?.45:.26;
    for(let j=0;j<duration*SR&&starts+j<length;j++){
      if(starts+j<0)continue;
      const t=j/SR,f=t/duration;
      const sample=hit.kind==='pop'?sin(660+320*f,t)*Math.exp(-f*5)*.1:
        hit.kind==='impact'?(sin(68-23*f,t)*.135+noise()*.018)*Math.exp(-f*4):
        (noise()*.085+sin(hit.kind==='riser'?260+470*f:490-290*f,t)*.04)*Math.sin(Math.PI*f)**2;
      acc[starts+j]+=sample*Math.min(1,t*180);
    }
  }
  const out=new Int16Array(length);
  for(let i=0;i<length;i++)out[i]=Math.round(Math.max(-.94,Math.min(.94,acc[i]))*32767);
  return makeWav(out);
}

// Normalize the finished mix before either preview or export. Keep the exact PCM
// sample count after FFmpeg resampling so an audio master cannot shift scene cuts.
export async function masterMix(rawWav:string,finalWav:string,sampleCount:number,voiced:boolean){
  if(!Number.isInteger(sampleCount)||sampleCount<SAMPLES_PER_FRAME||sampleCount>SR*180)throw new Error('Invalid mix duration.');
  const ffmpeg=process.env.FFMPEG_PATH||'ffmpeg';
  const dynamics=voiced?'acompressor=threshold=-22dB:ratio=2.3:attack=3:release=100:makeup=1.4,':'';
  const filter=`${dynamics}loudnorm=I=${voiced?-14:-16}:TP=-1.65:LRA=7,aresample=${SR},apad,atrim=end_sample=${sampleCount}`;
  try{await exec(ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-y','-i',rawWav,'-af',filter,'-ac','1','-ar',String(SR),'-c:a','pcm_s16le',finalWav],{timeout:30000,maxBuffer:100000});}
  catch{throw new Error('The narration audio mix could not be mastered.');}
}
