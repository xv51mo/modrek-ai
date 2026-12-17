import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {rename,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import type {CompositionProps, Format} from './scene-schema';
import {SIZE,FPS} from './scene-schema';
const exec=promisify(execFile);
let bundleTask:Promise<string>|undefined;
function bundle(){
  if(!bundleTask) bundleTask= (async()=>{
    const r=await import('@remotion/bundler');
    const entryPoint=resolve(process.cwd(),'remotion/entry.tsx');
    return r.bundle({entryPoint,rootDir:process.cwd(),publicDir:null,enableCaching:false});
  })().catch(e=>{bundleTask=undefined; throw e;});
  return bundleTask;
}
async function availableChromium(){
  const preferred=process.env.WATAD_CHROMIUM_PATH?.trim();
  for(const path of preferred?[preferred]:['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome']){
    if(!existsSync(path)){if(preferred)throw new Error('Configured Chromium is missing.');continue;}
    try {await exec(path,['--version'],{timeout:5000,maxBuffer:20000});return path;}
    catch {if(preferred)throw new Error('Configured Chromium did not start.');}
  }
  // No usable system executable; Remotion can use its cached/downloaded Headless Shell.
  return null;
}
export async function renderVideo(folder:string,format:Format,props:CompositionProps,audio:string,onProgress:(f:number)=>void){
  const {selectComposition,renderMedia}=await import('@remotion/renderer');
  const serveUrl=await bundle();
  const browserExecutable=await availableChromium();
  const silent=join(folder,'picture.mp4'), draft=join(folder,'encoded.mp4');
  const chromiumOptions={gl:'swangle' as const};
  const scale=props.demo?2/3:1;
  const concurrency=Math.floor(Math.min(6,Math.max(1,Number(process.env.WATAD_RENDER_CONCURRENCY)||2)));
  try {
    const composition=await selectComposition({serveUrl,id:format==='vertical'?'Portrait':'Landscape',inputProps:props,browserExecutable,chromiumOptions,timeoutInMilliseconds:30000});
    if(composition.durationInFrames!==props.duration) throw new Error('Remotion returned incorrect duration.');
    await renderMedia({composition,serveUrl,codec:'h264',pixelFormat:'yuv420p',inputProps:props,outputLocation:silent,browserExecutable,chromiumOptions,
      scale,concurrency,timeoutInMilliseconds:35000,crf:21,x264Preset:'veryfast',muted:true,overwrite:true,onProgress:({progress})=>onProgress(progress)});
    const ffmpeg=process.env.FFMPEG_PATH||'ffmpeg';
    await exec(ffmpeg,['-hide_banner','-nostdin','-v','error','-y','-i',silent,'-i',audio,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','144k','-movflags','+faststart',draft],{timeout:60000,maxBuffer:200000});
    const probe=await exec(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type,width,height,nb_frames,duration','-of','json',draft],{timeout:15000});
    const {streams}=JSON.parse(probe.stdout) as {streams:{codec_name:string;codec_type:string;width:number;height:number;nb_frames:string;duration:string}[]};
    const v=streams.find(s=>s.codec_type==='video'), a=streams.find(s=>s.codec_type==='audio');
    const {width,height}=SIZE[format];
    if(!v||!a||v.width!==Math.round(width*scale)||v.height!==Math.round(height*scale)||v.codec_name!=='h264'||a.codec_name!=='aac'||Number(v.nb_frames)!==props.duration||!Number.isFinite(Number(a.duration))||Math.abs(Number(a.duration)-props.duration/FPS)>.105) throw new Error('The finished MP4 failed exact-frame validation.');
    await exec(ffmpeg,['-hide_banner','-nostdin','-v','error','-xerror','-i',draft,'-f','null','-'],{timeout:90000,maxBuffer:300000});
    await rename(draft,join(folder,'final.mp4'));
  } finally {await Promise.all([rm(silent,{force:true}),rm(draft,{force:true})]);}
}
