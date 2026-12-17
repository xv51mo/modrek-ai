import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {makePlan,localeFor,requestedFormat} from './agents/director';
import {makeAudio,masterMix,soundMix} from './agents/audio';
import {makeMotion} from './agents/motion';
import {renderVideo} from './agents/render';
import {studioMode,type StudioMode} from './agents/provider';
import {SIZE,FPS,type CompositionProps,type Format,type Locale,type Plan} from './agents/scene-schema';
import {professionalLocales,neuralProof,type NarrationProof,type CreativeProof} from './agents/professional';
export type Stage='queued'|'script'|'scenes'|'motion'|'audio'|'captions'|'render'|'ready'|'failed';
export type JobStatus='queued'|'running'|'ready'|'failed';
export type Job={id:string;status:JobStatus;stage:Stage;progress:number;format:Format;idea:string;mode:StudioMode;videoUrl?:string;previewUrl?:string;error?:string;demoNarration?:boolean;narration?:NarrationProof;creative?:CreativeProof};
type Stored = Job & {owner:string;locale:Locale;parentId?:string;workerId:string;createdMs:number;requireNeuralNarration?:boolean;};
class JobError extends Error {readonly status:number; constructor(message:string,status:number){super(message);this.status=status;}}
export {JobError};
export const WATAD_JOB_ROOT=resolve(process.env.WATAD_JOB_ROOT||'.watad-jobs');
const ID=/^[0-9a-f-]{36}$/;
export function validJob(id:string){return ID.test(id)&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);}
const ownerKey=(owner:string)=>createHash('sha256').update(owner).digest('hex');
const jobDir=(id:string)=>join(WATAD_JOB_ROOT,id);
export const videoPath=(id:string)=>join(jobDir(id),'final.mp4');
export const previewAudioPath=(id:string)=>join(jobDir(id),'sound.wav');
export async function loadPreview(id:string,owner:string){
  const job=await readJob(id,owner);
  if(!job?.previewUrl||job.status==='failed')return null;
  try {
    const props=JSON.parse(await readFile(join(jobDir(id),'preview.json'),'utf8')) as CompositionProps;
    return {props,audioUrl:`/api/jobs/${id}/preview-audio`};
  } catch {return null;}
}
type WorkerState={id:string;running: boolean; queue:Stored[]; active:Set<string>; deleting:Set<string>; reserved:number};
const ctx=globalThis as typeof globalThis & { _watadStudioWorker?: WorkerState };
const state=ctx._watadStudioWorker??= {id:randomUUID(),running:false,queue:[],active:new Set(),deleting:new Set(),reserved:0};
const publicJob=(j:Stored):Job=>({id:j.id,status:j.status,stage:j.stage,progress:j.progress,format:j.format,idea:j.idea,mode:j.mode,videoUrl:j.videoUrl,previewUrl:j.previewUrl,error:j.error,demoNarration:j.demoNarration,narration:j.narration,creative:j.creative});
async function record(j:Stored,patch:Partial<Job>={}){
  Object.assign(j,patch);
  const tmp=join(jobDir(j.id),`job-${randomUUID()}.json`);
  await writeFile(tmp,JSON.stringify(j),{mode:0o600});
  await rename(tmp,join(jobDir(j.id),'job.json'));
}
async function load(id:string):Promise<Stored|null>{
  if(!validJob(id))return null;
  try{
    const location=jobDir(id);
    const st=await lstat(location);
    if(!st.isDirectory()||st.isSymbolicLink())return null;
    const manifest=join(location,'job.json');
    if(!(await lstat(manifest)).isFile())return null;
    const row=JSON.parse(await readFile(manifest,'utf8')) as Stored;
    if(row.id!==id||!row.owner)return null;
    return row;
  }catch{return null;}
}
function validOwner(j:Stored|null,ownerHash:string):j is Stored{return !!j&&j.owner===ownerHash;}
export async function readJob(id:string,rawOwner:string):Promise<Job|null>{
  const j=await load(id);
  if(!validOwner(j,ownerKey(rawOwner)))return null;
  if(j.status==='queued'||j.status==='running') {
    if(j.workerId!==state.id) return publicJob({...j,status:'failed',stage:'failed',error:j.locale==='ar'?'أُعيد تشغيل عامل الرندر قبل اكتمال المهمة.':'The render worker restarted before this job finished.'});
  }
  return publicJob(j);
}
export async function createJob(body:unknown,rawOwner:string):Promise<Job>{
  if(!body||typeof body!=='object')throw new JobError('Invalid request.',400);
  const {idea,format,parentId,locale,providerConsent,requireNeuralNarration}=body as Record<string,unknown>;
  if(typeof idea!=='string'||!idea.trim()||Array.from(idea).length>240||/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(idea))throw new JobError('Write an idea of 1–240 characters.',400);
  if(format!==undefined&&format!=='vertical'&&format!=='landscape')throw new JobError('Invalid format.',400);
  if(locale!==undefined&&locale!=='ar'&&locale!=='en')throw new JobError('Invalid language.',400);
  if(parentId!==undefined&&(typeof parentId!=='string'||!validJob(parentId)))throw new JobError('Invalid previous job.',400);
  if(requireNeuralNarration!==undefined&&typeof requireNeuralNarration!=='boolean')throw new JobError('Invalid production profile.',400);
  if(studioMode()==='live'&&providerConsent!==true)throw new JobError('Consent is required before sending this idea and narration to Google.',422);
  const owner=ownerKey(rawOwner);
  if(state.deleting.has(owner))throw new JobError('Account removal is in progress.',409);
  if(state.active.has(owner))throw new JobError('Only one production job can run per account.',409);
  if(state.queue.length+state.reserved>=5)throw new JobError('The studio queue is full. Try again shortly.',429);
  state.active.add(owner);
  state.reserved++;
  let j:Stored|undefined;
  try {
    const parent=typeof parentId==='string'?await load(parentId):null;
    if(parentId&&(!validOwner(parent,owner)||parent.status!=='ready'))throw new JobError('Previous job is unavailable.',404);
    const candidateMode=studioMode();
    const language=parent?.locale??localeFor(idea,(locale??'en') as Locale);
    if(requireNeuralNarration&&!professionalLocales(candidateMode).includes(language))throw new JobError(language==='ar'?'ما متوفر حالياً محرك إخراج احترافي وصوت مؤهل على خادم الاستوديو.':'Professional generation and verified neural narration are not configured.',422);
    j={owner,workerId:state.id,id:randomUUID(),status:'queued',stage:'queued',progress:0,format:(requestedFormat(idea)||format||parent?.format||'vertical') as Format,idea:idea.trim(),mode:candidateMode,locale:language,parentId:parent?.id,requireNeuralNarration:requireNeuralNarration===true,createdMs:Date.now()};
    await mkdir(WATAD_JOB_ROOT,{recursive:true,mode:0o700});
    await mkdir(jobDir(j.id),{mode:0o700});
    await record(j);
    state.queue.push(j);
  } catch(e) {
    if(j)await rm(jobDir(j.id),{recursive:true,force:true}).catch(()=>{});
    state.active.delete(owner);
    throw e;
  } finally {state.reserved--;}
  setImmediate(()=>void processQueue());
  return publicJob(j);
}
async function processQueue(){
  if(state.running)return;
  state.running=true;
  try{
    let j:Stored|undefined;
    while((j=state.queue.shift())) {
      try{await execute(j);}catch(e){
        // Store only operational errors we raised. Avoid leaking provider content or machine paths.
        const msg=e instanceof Error? e.message:'';
        const safe=/^(?:Google (?:Director|Fenrir)|The director|This topic|خدمة Google|هالموضوع|تعذّر الاتصال|المخرج|Google returned|Google is not configured|The narration audio|Local Director|Local speech|المخرج المحلي|الصوت المحلي|المصمم|The designer|فحص التصدير|Export verification)/u.test(msg);
        await record(j,{status:'failed',stage:'failed',error:safe?msg.slice(0,190):j.locale==='ar'?'ما اكتمل الرندر. ما صدر فيديو لهالمهمة.':'Rendering did not finish. No video was released.'}).catch(()=>{});
        // Provider/body or script text must never be dumped. Log only error class and stage.
        console.error('WATAD job failed',j.id,e instanceof Error?e.name:'Error',/^(?:Configured Chromium|Failed to launch the browser)/.test(msg) ? 'Check WATAD_CHROMIUM_PATH and installed Chromium runtime libraries.' : j.stage);
      }finally{state.active.delete(j.owner);}
    }
  }finally{state.running=false;}
}
async function execute(j:Stored){
  const folder=jobDir(j.id);
  await record(j,{status:'running',stage:'script',progress:6});
  const prior=j.parentId?await load(j.parentId):null;
  const previous=validOwner(prior,j.owner)&&prior.status==='ready'?jobDir(prior.id):undefined;
  const previousPlan=previous ? JSON.parse(await readFile(join(previous,'plan.json'),'utf8')) as Plan : undefined;
  // An English tweak of an Arabic clip should retain the Arabic script on style-only jobs.
  const plan=await makePlan(j.idea,j.locale,j.mode,previousPlan);
  await writeFile(join(folder,'plan.json'),JSON.stringify(plan),{mode:0o600});
  await record(j,{stage:'scenes',progress:23});
  const production=j.requireNeuralNarration===true;
  if(production&&!professionalLocales(j.mode).includes(j.locale))throw Error('الصوت المحلي: إعداد الإنتاج الاحترافي غير متاح.');
  const {assembleArtwork}=await import('./agents/assets');
  type Art=import('./agents/generated-art').SceneArt[];
  let sceneArt:Art|undefined;
  if(production&&j.mode!=='demo'){
    const reuse=previous&&prior?.creative?.kind==='ai'&&prior.creative.visuals==='generated'&&previousPlan&&JSON.stringify(previousPlan.scenes)===JSON.stringify(plan.scenes);
    if(reuse){
      try {const {checkedSceneArt}=await import('./agents/generated-art');sceneArt=checkedSceneArt({scenes:(JSON.parse(await readFile(join(previous,'preview.json'),'utf8')) as CompositionProps).sceneArt},plan.scenes.length);}catch{sceneArt=undefined;}
    }
    if(!sceneArt)sceneArt=await (await import('./agents/art-agent')).designScenes(j.idea,plan,j.mode);
  }
  const artwork=sceneArt??assembleArtwork(plan);
  await writeFile(join(folder,'artwork.json'),JSON.stringify(artwork),{mode:0o600});
  await record(j,{stage:'motion',progress:36});
  // Compose layered vector assets and estimate pacing before narration; real frame durations
  // and scene transitions are finalized against the measured audio data below.
  const specs=plan.scenes.map(s=>({role:s.role,motif:s.motif,keywords:s.keywords,energy:plan.energy}));
  await writeFile(join(folder,'motion-spec.json'),JSON.stringify(specs),{mode:0o600});
  await record(j,{stage:'audio',progress:42});
  const voice=await makeAudio(plan,j.mode,folder,previous,undefined,production);
  if(production&&(!sceneArt||!voice.every(s=>s.voiced)))throw Error('الصوت المحلي: ما اكتمل إنتاج مشاهد بصوت صالح.');
  await record(j,{stage:'captions',progress:63,...(j.mode==='demo'?{demoNarration:voice.every(s=>s.voiced)}:{})});
  const timeline=makeMotion(plan,voice);
  const audio=previewAudioPath(j.id);
  const rawAudio=join(folder,'mix-raw.wav');
  await writeFile(rawAudio,soundMix(voice,plan,timeline.hits),{mode:0o600});
  try{await masterMix(rawAudio,audio,voice.reduce((n,s)=>n+s.samples.length,0),voice.some(s=>s.voiced));}
  finally{await rm(rawAudio,{force:true});}
  await writeFile(join(folder,'timing.json'),JSON.stringify({fps:30,scenes:timeline.scenes.map(({frames,captions})=>({frames,captions}))}),{mode:0o600});
  const props:CompositionProps={title:plan.title,locale:plan.locale,energy:plan.energy,palette:plan.palette,scenes:timeline.scenes,duration:timeline.duration,demo:j.mode==='demo',sceneArt};
  await writeFile(join(folder,'preview.json'),JSON.stringify(props),{mode:0o600});
  await record(j,{stage:'render',progress:70,previewUrl:`/api/jobs/${j.id}/preview`});
  let previousProgress=70;
  let pending=Promise.resolve();
  try {
    await renderVideo(folder,j.format,props,audio,p=>{
      const progress=Math.min(97,70+Math.round(p*27));
      if(progress>=previousProgress+2){
        previousProgress=progress;
        pending=pending.then(()=>record(j,{progress})).catch(()=>{});
      }
    });
  } finally{await pending;}
  if(production){
    const {auditRelease}=await import('./agents/release-qa');
    const qa=await auditRelease(videoPath(j.id),{...SIZE[j.format],frames:props.duration,fps:FPS});
    await writeFile(join(folder,'release-qa.json'),JSON.stringify(qa),{mode:0o600});
    if(!qa.pass){await rm(videoPath(j.id),{force:true});throw Error(j.locale==='ar'?'فحص التصدير كشف مشكلة بالصوت أو الصورة. ما صدر الفيديو.':'Export verification rejected the media. No video was released.');}
  }
  const proof=production&&j.mode!=='demo'?{narration:neuralProof(j.mode,j.locale),creative:{kind:'ai',visuals:'generated'} as CreativeProof}:{};
  await record(j,{status:'ready',stage:'ready',progress:100,...proof,videoUrl:`/api/jobs/${j.id}/video`});
}
export async function deleteOwnerJobs(rawOwner:string,beforeDelete?:()=>Promise<void>,afterDelete?:()=>Promise<void>){
  const owner=ownerKey(rawOwner);
  if(state.active.has(owner)||state.deleting.has(owner))throw new JobError('Finish active production before removing the account.',409);
  state.deleting.add(owner);
  try {
    await beforeDelete?.();
    const ids=await readdir(WATAD_JOB_ROOT).catch(e=>{if(e?.code==='ENOENT')return [];throw e;});
    for(const id of ids) {
      if(!validJob(id))continue;
      const job=await load(id);
      if(validOwner(job,owner)) await rm(jobDir(id),{recursive:true,force:true});
    }
    await afterDelete?.();
  }finally{state.deleting.delete(owner);}
}
