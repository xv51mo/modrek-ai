import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants,type Stats} from 'node:fs';
import {lstat,open,type FileHandle} from 'node:fs/promises';
import {resolve} from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const MAX_BYTES=256*1024*1024;
const MAX_SECONDS=180;
export const RELEASE_AUDIO_LIMITS={minLufs:-26,maxLufs:-8,maxTruePeakDbtp:-1} as const;

export type ReleaseExpectation={width:number;height:number;frames:number;fps:number};
export type ReleaseIssue=
  | 'invalid_expectation' | 'not_regular_mp4' | 'artifact_changed' | 'probe_failed'
  | 'unexpected_streams' | 'video_dimensions' | 'video_rate' | 'video_frames'
  | 'audio_video_duration' | 'decode_failed' | 'black_video' | 'audio_unmeasurable'
  | 'silent_audio' | 'loudness_outside_range' | 'true_peak_too_high';

export type ReleaseEvidence={
  bytes:number|null;
  sha256:string|null;
  width:number|null;
  height:number|null;
  fps:number|null;
  declaredFrames:number|null;
  decodedFrames:number|null;
  videoSeconds:number|null;
  audioSeconds:number|null;
  integratedLufs:number|null;
  truePeakDbtp:number|null;
  blackSections:{startSeconds:number;endSeconds:number}[];
};

export type ReleaseQA={
  pass:boolean;
  failures:ReleaseIssue[];
  evidence:ReleaseEvidence;
  creativeReview:'not_performed';
};

type Stream={
  codec_name?:string;
  codec_type?:string;
  width?:number;
  height?:number;
  avg_frame_rate?:string;
  nb_frames?:string;
  duration?:string;
  disposition?:{attached_pic?:number};
};

const mediaInput=(file:string)=>[
  '-protocol_whitelist','file','-enable_drefs','0','-use_absolute_path','0','-f','mov','-i',file,
];
const sameFile=(left:Stats,right:Stats)=>right.isFile()&&left.dev===right.dev&&left.ino===right.ino&&
  left.size===right.size&&left.mtimeMs===right.mtimeMs&&left.ctimeMs===right.ctimeMs;

function finite(value:unknown):number|null {
  if((typeof value!=='number'&&typeof value!=='string')||value==='')return null;
  const n=Number(value);
  return Number.isFinite(n)?n:null;
}

function rate(value:unknown):number|null {
  if(typeof value!=='string'||!/^\d+\/[1-9]\d*$/.test(value))return null;
  const [num,den]=value.split('/').map(Number);
  return finite(num/den);
}

function limits(expected:ReleaseExpectation|undefined):boolean {
  if(!expected)return false;
  const {width,height,frames,fps}=expected;
  return [width,height,frames,fps].every(Number.isSafeInteger)&&
    width>=16&&height>=16&&Math.max(width,height)<=3840&&Math.min(width,height)<=2160&&
    fps>=1&&fps<=120&&frames>=fps&&frames<=fps*MAX_SECONDS;
}

function lastFrameCount(progress:string):number|null {
  if(!/(?:^|\r?\n)progress=end(?:\r?\n|$)/.test(progress))return null;
  const all=[...progress.matchAll(/^frame=\s*(\d+)\s*$/gm)];
  return finite(all.at(-1)?.[1]);
}

function decodedMeasures(stderr:string) {
  const marker=stderr.lastIndexOf('Summary:');
  const summary=marker<0?'':stderr.slice(marker+8);
  const integrated=summary.match(/^\s*I:\s*(-?(?:\d+(?:\.\d+)?|inf))\s+LUFS/im);
  const peak=summary.match(/^\s*Peak:\s*(-?(?:\d+(?:\.\d+)?|inf))\s+dB(?:FS|TP)/im);
  const blackSections=[...stderr.matchAll(/\bblack_start:([\d.e+-]+)\s+black_end:([\d.e+-]+)/gi)]
    .flatMap((match)=>{
      const startSeconds=finite(match[1]),endSeconds=finite(match[2]);
      return startSeconds!==null&&endSeconds!==null?[{startSeconds,endSeconds}]:[];
    });
  return {integratedLufs:finite(integrated?.[1]),truePeakDbtp:finite(peak?.[1]),blackSections,
    hasMeter:!!integrated&&!!peak,minusInfinity:integrated?.[1].toLowerCase()==='-inf'||peak?.[1].toLowerCase()==='-inf'};
}

/** Independent technical release gate. It never rates scripts, voice quality, or edit style. */
export async function auditRelease(file:string,expected:ReleaseExpectation):Promise<ReleaseQA> {
  const failures:ReleaseIssue[]=[];
  const evidence:ReleaseEvidence={
    bytes:null,sha256:null,width:null,height:null,fps:null,declaredFrames:null,decodedFrames:null,
    videoSeconds:null,audioSeconds:null,integratedLufs:null,truePeakDbtp:null,blackSections:[],
  };
  const result=():ReleaseQA=>({pass:failures.length===0,failures,evidence,creativeReview:'not_performed'});
  const fail=(code:ReleaseIssue)=>{failures.push(code);return result();};
  if(!limits(expected))return fail('invalid_expectation');
  if(typeof file!=='string'||!file||!file.toLowerCase().endsWith('.mp4')||/[\0\r\n]/.test(file))return fail('not_regular_mp4');

  const path=resolve(file);
  let handle:FileHandle|undefined;
  try{
    const initial=await lstat(path);
    if(!initial.isFile()||initial.size<16||initial.size>MAX_BYTES)return fail('not_regular_mp4');
    evidence.bytes=initial.size;
    handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    if(!sameFile(initial,await handle.stat()))return fail('artifact_changed');
    const magic=Buffer.alloc(12);
    const {bytesRead}=await handle.read(magic,0,magic.length,0);
    const majorBrand=magic.toString('ascii',8,12);
    if(bytesRead!==magic.length||magic.toString('ascii',4,8)!=='ftyp'||magic.readUInt32BE(0)<16||
      !/^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |dash)$/.test(majorBrand))return fail('not_regular_mp4');

    let streams:Stream[];
    try{
      const probe=await exec(process.env.FFPROBE_PATH||'ffprobe',[
        '-v','error',...mediaInput(path),'-show_entries',
        'stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration:stream_disposition=attached_pic',
        '-of','json',
      ],{timeout:12000,maxBuffer:50000});
      const parsed=JSON.parse(probe.stdout) as {streams?:unknown};
      if(!Array.isArray(parsed.streams))return fail('probe_failed');
      streams=parsed.streams as Stream[];
    }catch{return fail('probe_failed');}
    const v=streams.find(s=>s?.codec_type==='video'),a=streams.find(s=>s?.codec_type==='audio');
    if(streams.length!==2||!v||!a||v.codec_name!=='h264'||a.codec_name!=='aac'||v.disposition?.attached_pic===1)
      return fail('unexpected_streams');
    evidence.width=finite(v.width);evidence.height=finite(v.height);evidence.fps=rate(v.avg_frame_rate);
    evidence.declaredFrames=finite(v.nb_frames);
    evidence.videoSeconds=finite(v.duration);evidence.audioSeconds=finite(a.duration);
    if(evidence.width!==expected.width||evidence.height!==expected.height)failures.push('video_dimensions');
    if(evidence.fps===null||Math.abs(evidence.fps-expected.fps)>.02)failures.push('video_rate');
    if(evidence.declaredFrames!==expected.frames)failures.push('video_frames');
    const seconds=expected.frames/expected.fps,tolerance=Math.max(.10,1.5/expected.fps);
    if(evidence.videoSeconds===null||evidence.audioSeconds===null||
      [evidence.videoSeconds,evidence.audioSeconds].some(n=>Math.abs(n-seconds)>tolerance)||
      Math.abs(evidence.videoSeconds-evidence.audioSeconds)>tolerance)failures.push('audio_video_duration');
    if(failures.length)return result();

    try{
      // Decode both encoded streams fully in one local pass. Passthrough avoids
      // a CFR encoder disguising an incorrect decoded frame count by duplicating frames.
      const decoded=await exec(process.env.FFMPEG_PATH||'ffmpeg',[
        '-hide_banner','-nostats','-nostdin','-xerror','-threads','2','-filter_threads','1','-v','info',
        ...mediaInput(path),'-map','0:v:0','-map','0:a:0',
        '-vf','blackdetect=d=0:pix_th=0.13:pic_th=0.995','-af','ebur128=peak=true:framelog=verbose',
        '-fps_mode','passthrough','-progress','pipe:1','-f','null','-',
      ],{timeout:120000,maxBuffer:500000});
      evidence.decodedFrames=lastFrameCount(decoded.stdout);
      if(evidence.decodedFrames!==expected.frames)failures.push('video_frames');
      const measured=decodedMeasures(decoded.stderr);
      evidence.integratedLufs=measured.integratedLufs;
      evidence.truePeakDbtp=measured.truePeakDbtp;
      evidence.blackSections=measured.blackSections;
      if(measured.blackSections.length)failures.push('black_video');
      if(measured.minusInfinity||(measured.integratedLufs!==null&&measured.integratedLufs<=-65))failures.push('silent_audio');
      else if(!measured.hasMeter||measured.integratedLufs===null||measured.truePeakDbtp===null)failures.push('audio_unmeasurable');
      else{
        if(measured.integratedLufs<RELEASE_AUDIO_LIMITS.minLufs||measured.integratedLufs>RELEASE_AUDIO_LIMITS.maxLufs)
          failures.push('loudness_outside_range');
        if(measured.truePeakDbtp>RELEASE_AUDIO_LIMITS.maxTruePeakDbtp)failures.push('true_peak_too_high');
      }
    }catch{return fail('decode_failed');}

    if(!sameFile(initial,await lstat(path))||!sameFile(initial,await handle.stat()))
      return fail('artifact_changed');
    if(failures.length===0){
      const hash=createHash('sha256');
      for await(const chunk of handle.createReadStream({start:0,autoClose:false}))hash.update(chunk);
      if(!sameFile(initial,await lstat(path))||!sameFile(initial,await handle.stat()))
        return fail('artifact_changed');
      evidence.sha256=hash.digest('hex');
    }
    return result();
  }catch{
    return fail(handle?'artifact_changed':'not_regular_mp4');
  }finally{await handle?.close().catch(()=>{});}
}
