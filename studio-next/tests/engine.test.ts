import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';

// Test the TS modules directly under Node, resolving the same .ts imports Next bundles.
registerHooks({resolve(name,context,next){
  if(name.startsWith('.')&&!/\.[a-z]+$/i.test(name)&&context.parentURL?.endsWith('.ts'))return next(name+'.ts',context);
  return next(name,context);
}});
const director = await import(new URL('../lib/agents/director.ts',import.meta.url).href) as typeof import('../lib/agents/director');
const audio= await import(new URL('../lib/agents/audio.ts',import.meta.url).href) as typeof import('../lib/agents/audio');
const motion= await import(new URL('../lib/agents/motion.ts',import.meta.url).href) as typeof import('../lib/agents/motion');
const schema=await import(new URL('../lib/agents/scene-schema.ts',import.meta.url).href) as typeof import('../lib/agents/scene-schema');
const storeRoot=await mkdtemp(join(tmpdir(),'watad-unit-'));
process.env.WATAD_JOB_ROOT=storeRoot;
const jobs=await import(new URL('../lib/jobs.ts',import.meta.url).href) as typeof import('../lib/jobs');

test('demo director follows language, changes motifs by brief, and retains exact text on pacing revision',async()=>{
  const a=await director.makePlan('فيديو عن القهوة','ar','demo');
  const e=await director.makePlan('Space and stars','en','demo');
  assert.equal(a.scenes.length,3);
  assert.match(a.scenes[0].narration,/رشفة/);
  assert.match(e.scenes[0].narration,/sky/);
  assert.notDeepEqual(a.scenes.map(s=>s.motif),e.scenes.map(s=>s.motif));
  const paced=await director.makePlan('make it faster','ar','demo',a);
  assert.ok(paced.pace>a.pace);
  assert.deepEqual(paced.scenes,a.scenes);
  const style=await director.makePlan('change the vibe','ar','demo',a);
  assert.notEqual(style.energy,a.energy);
  assert.deepEqual(style.scenes,a.scenes);
  for(const command of ['make it 16:9','حوّله أفقي','16:9']){
    assert.equal(director.requestedFormat(command),'landscape');
    assert.deepEqual(await director.makePlan(command,'ar','demo',a),a);
  }
  assert.equal(director.requestedFormat('export as 9:16'),'vertical');
  assert.equal(director.requestedFormat('explain why YouTube uses 16:9'),undefined);
});
test('reject unsupported verification requests and invalid language',async()=>{
  const a=await director.makePlan('Space','en','demo');
  assert.throws(()=>schema.checkedPlan({...a,needsVerification:true},'en'),/verified sources/);
  assert.throws(()=>schema.checkedPlan(a,'ar'),/Arabic narration/);
  assert.deepEqual(schema.checkedPlan({...a,palette:['#ffffff','#ffffff','#ffffff']},'en').palette,a.palette);
});
test('motion selection follows scene purpose and artwork without repeating adjacent transitions',()=>{
  const beat={title:'A test',narration:'A test',keywords:[],role:'example'} as const;
  assert.equal(motion.sceneTransition('cinematic',{...beat,keywords:[],motif:'paper'}),'wipe');
  assert.equal(motion.sceneTransition('cinematic',{...beat,keywords:[],motif:'orbit'},'wipe'),'zoom');
  assert.equal(motion.sceneTransition('high-energy',{...beat,keywords:[],motif:'signal'}),'glitch');
  assert.equal(motion.sceneTransition('high-energy',{...beat,keywords:[],motif:'signal'},'glitch'),'whip');
  assert.equal(motion.sceneTransition('clean',{...beat,keywords:[],motif:'paper',role:'payoff'},'wipe'),'push');
});
test('composition timing is frame exact and keyword hits get mix cues',async()=>{
  const plan=await director.makePlan('قلل وقت الهاتف','ar','demo');
  const segments=plan.scenes.map(()=>({frames:100,samples:new Int16Array(100*audio.SAMPLES_PER_FRAME),voiced:false}));
  const timeline=motion.makeMotion(plan,segments);
  assert.equal(timeline.duration,300);
  assert.ok(timeline.hits.some(e=>e.kind==='pop'));
  for(const s of timeline.scenes) {
    const monotonic=s.captions.flatMap(c=>c.words);
    assert.ok(monotonic.every((w,i)=>w.start<w.end&&w.end<=s.frames&&(i===0||monotonic[i-1].end===w.start)));
  }
  const wave=audio.soundMix(segments,plan,timeline.hits);
  assert.equal(wave.readUInt32LE(40),300*audio.SAMPLES_PER_FRAME*2);
  assert.equal(wave.toString('ascii',0,4),'RIFF');
  assert.ok(wave.subarray(8000).some(x=>x!==0));
});
test('live jobs reject missing provider consent without a provider request',async()=>{
  process.env.WATAD_MODE='live';
  try {
    await assert.rejects(jobs.createJob({idea:'Coffee'},'a'),e=>e instanceof jobs.JobError&&e.status===422);
  }finally{delete process.env.WATAD_MODE;}
});
test('job isolation and account removal scope; no job can enter during deletion',async()=>{
  const idA=randomUUID(),idB=randomUUID();
  const put=async(id:string,owner:string)=>{
    const path=join(storeRoot,id);
    await mkdir(path);
    await writeFile(join(path,'job.json'),JSON.stringify({id,owner:createHash('sha256').update(owner).digest('hex'),status:'ready',stage:'ready',progress:100,format:'vertical',idea:'test',mode:'demo',previewUrl:`/api/jobs/${id}/preview`}));
    await writeFile(join(path,'preview.json'), JSON.stringify({title:'Example',duration:90}));
  };
  try{
    await Promise.all([put(idA,'a'),put(idB,'b')]);
    assert.equal(await jobs.readJob(idA,'b'),null);
    assert.equal(await jobs.loadPreview(idA,'b'),null);
    assert.equal((await jobs.loadPreview(idA,'a'))?.audioUrl,`/api/jobs/${idA}/preview-audio`);
    const a=await jobs.readJob(idA,'a');
    assert.ok(a);
    assert.ok(!('owner' in a));
    const order:string[]=[];
    await jobs.deleteOwnerJobs('a',async()=>{
      order.push('before');
      await assert.rejects(jobs.createJob({idea:'Coffee'},'a'),e=>e instanceof jobs.JobError&&e.status===409);
      assert.ok(await jobs.readJob(idA,'a'));
    },async()=>{
      order.push('after');
      assert.equal(await jobs.readJob(idA,'a'),null);
    });
    assert.deepEqual(order,['before','after']);
    assert.ok(await jobs.readJob(idB,'b'));
  }finally{await rm(storeRoot,{recursive:true,force:true});}
});

test('Google live adapters send expected structured JSON and reuse validated narration in a revision',async()=>{
  const previous=await mkdtemp(join(tmpdir(),'watad-voice-original-'));
  const revision=await mkdtemp(join(tmpdir(),'watad-voice-revision-'));
  const savedFetch=globalThis.fetch;
  const savedKey=process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY='unit-test-fixture-not-a-credential';
  const counters={writer:0,voice:0};
  const local=await director.makePlan('Coffee','en','demo');
  const dryTone=new Int16Array(12000);
  for(let i=0;i<dryTone.length;i++)dryTone[i]=Math.round(Math.sin(i*.04)*3200);
  globalThis.fetch=async(input,opts)=>{
    assert.equal(input,'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(opts?.redirect,'error');
    const payload=JSON.parse(String(opts?.body));
    assert.equal(payload.store,false);
    if(payload.response_format.type==='audio'){
      assert.equal(payload.generation_config.speech_config[0].voice,'Fenrir');
      assert.equal(payload.input[0].content[0].annotations[0].type,'speech_metadata');
      assert.equal(payload.input[0].content[0].text,local.scenes[counters.voice].narration);
      counters.voice++;
      return Response.json({steps:[{type:'model_output',content:[{type:'audio',data:audio.makeWav(dryTone).toString('base64')}]}]});
    }
    assert.equal(payload.response_format.mime_type,'application/json');
    counters.writer++;
    return Response.json({steps:[{type:'model_output',content:[{type:'text',text:JSON.stringify({...local, needsVerification:false})}]}]});
  };
  try{
    const plan=await director.makePlan('Coffee','en','live');
    const a=await audio.makeAudio(plan,'live',previous);
    assert.equal(a.filter(s=>s.voiced).length,3);
    const revised=await director.makePlan('make it faster','en','live',plan);
    const b=await audio.makeAudio(revised,'live',revision,previous);
    assert.deepEqual(counters,{writer:1,voice:3});
    assert.ok(b.every((s,i)=>s.frames<a[i].frames));
  }finally{
    globalThis.fetch=savedFetch;
    if(savedKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=savedKey;
    await Promise.all([rm(previous,{recursive:true,force:true}),rm(revision,{recursive:true,force:true})]);
  }
});
test('HTTP media replies serve a bounded range and HEAD without body',async()=>{
  const media=await import(new URL('../lib/media-response.ts',import.meta.url).href) as typeof import('../lib/media-response');
  const location=await mkdtemp(join(tmpdir(),'watad-media-'));
  const archive=join(location,'clip.mp4');
  try{
    await writeFile(archive,Buffer.from('0123456789'));
    const part=await media.mediaResponse(new Request('http://localhost/',{headers:{range:'bytes=3-6'}}),archive,'video/mp4');
    assert.equal(part.status,206);
    assert.equal(part.headers.get('content-range'),'bytes 3-6/10');
    assert.equal(await part.text(),'3456');
    const head=await media.mediaResponse(new Request('http://localhost/',{method:'HEAD'}),archive,'video/mp4');
    assert.equal(head.headers.get('content-length'),'10');
    assert.equal(await head.text(),'');
    const outside=await media.mediaResponse(new Request('http://localhost/',{headers:{range:'bytes=99-100'}}),archive,'video/mp4');
    assert.equal(outside.status,416);
  }finally{await rm(location,{recursive:true,force:true});}
});
test('asset agent keeps coffee/space illustrations aligned to topic even with generic model motifs',async()=>{
  const assets=await import(new URL('../lib/agents/assets.ts',import.meta.url).href) as typeof import('../lib/agents/assets');
  const coffee=await director.makePlan('قهوة مختصة','ar','demo');
  assert.deepEqual(assets.assembleArtwork(coffee).map(x=>[x.kind,x.variant]),[['coffee',0],['coffee',1],['coffee',2]]);
  const space=await director.makePlan('Living in space','en','demo');
  assert.deepEqual(assets.assembleArtwork(space).map(x=>x.kind),['orbit','moon','constellation']);
  assert.deepEqual(assets.assembleArtwork({...space,scenes:space.scenes.map(s=>({...s,motif:'spark'}))}).map(x=>x.kind),['orbit','moon','constellation']);
});

test('mastering preserves the precise PCM duration in samples',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'watad-level-'));
 try{
  const samples=Int16Array.from({length:48000},(_,i)=>Math.sin(i*.17)*3400);
  const raw=join(dir,'raw.wav'),master=join(dir,'master.wav');
  await writeFile(raw,audio.makeWav(samples));await audio.masterMix(raw,master,samples.length,true);
  const decoded=await readFile(master);
  let matched=false;
  for(let i=12;i+8<=decoded.length;){
   const size=decoded.readUInt32LE(i+4);if(decoded.toString('ascii',i,i+4)==='data'){assert.equal(size,samples.length*2);matched=true;break;}
   i+=8+size+(size%2);
  }
  assert.equal(matched,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
