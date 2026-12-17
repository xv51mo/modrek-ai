import {localVoicePort} from './professional';
import type {Locale} from './scene-schema';
const MAX_WAV=4_200_000;
export const VOX_PROFILE='watad-voxcpm2-warm-v1';
export function checkVoxWav(raw:Buffer){
 if(raw.length<4096||raw.length>MAX_WAV||raw.toString('ascii',0,4)!=='RIFF'||
    raw.toString('ascii',8,12)!=='WAVE'||raw.readUInt32LE(4)!==raw.length-8)throw Error('Not a bounded PCM WAV.');
 let pcm=false,samples=0,rate=0;
 for(let i=12;i+8<=raw.length;){
  const tag=raw.toString('ascii',i,i+4),n=raw.readUInt32LE(i+4),o=i+8;
  if(o+n>raw.length)throw Error('Truncated WAV.');
  if(tag==='fmt '){
   if(pcm||n<16)throw Error('Unexpected WAV format segment.');
   rate=raw.readUInt32LE(o+4);
   pcm=raw.readUInt16LE(o)===1&&raw.readUInt16LE(o+2)===1&&raw.readUInt16LE(o+14)===16&&[24_000,48_000].includes(rate);
  }
  if(tag==='data'){
   if(samples||n%2)throw Error('Invalid WAV payload.');
   samples=n/2;
  }
  i=o+n+(n%2);
 }
 if(!pcm||samples<rate*.35||samples>rate*36)throw Error('Invalid voice audio duration or format.');
}
export async function voxSpeech(script:string,locale:Locale,call:typeof fetch=fetch){
 const port=localVoicePort();
 if(!port||!script.trim()||Array.from(script).length>220||/[\u0000-\u001f\u007f]/u.test(script))throw Error('Invalid local voice request.');
 // Only original voice design, never voice cloning. No remote routes, presets or user-controlled parameters.
 const style=locale==='ar'?'A warm conversational Arabic male narrator, concise expressive advertising, close microphone, clear pronunciation':
   'A warm conversational English male narrator, concise expressive advertising, close microphone, clear pronunciation';
 const response=await call(`http://127.0.0.1:${port}/v1/audio/speech`,{
  method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(140_000),
  headers:{'Content-Type':'application/json','Accept':'audio/wav'},
  body:JSON.stringify({model:'voxcpm2',input:`(${style})${script}`,voice:'',response_format:'wav',seed:7512,max_tokens:180}),
 });
 if(!response.ok||!response.body||!/^audio\/(?:x-)?wav(?:;|$)/i.test(response.headers.get('content-type')??'')){
  await response.body?.cancel().catch(()=>{});throw Error('No WAV from voice service.');
 }
 const reader=response.body.getReader(), blocks:Uint8Array[]=[];let total=0;
 try{for(;;){const chunk=await reader.read();if(chunk.done)break;total+=chunk.value.length;
  if(total>MAX_WAV)throw Error('Voice response exceeds cap.');
  blocks.push(chunk.value);}}
 finally{await reader.cancel().catch(()=>{});}
 const wav=Buffer.concat(blocks);
 checkVoxWav(wav);
 return wav;
}
