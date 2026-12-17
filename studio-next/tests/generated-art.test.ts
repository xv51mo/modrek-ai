import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
registerHooks({resolve(name,context,next){
 if(name.startsWith('.')&&!/\.[a-z]+$/i.test(name)&&context.parentURL?.endsWith('.ts'))return next(name+'.ts',context);
 return next(name,context);
}});
const {artSchema,checkedSceneArt}=await import(new URL('../lib/agents/generated-art.ts',import.meta.url).href) as typeof import('../lib/agents/generated-art');
const {professionalLocales}=await import(new URL('../lib/agents/professional.ts',import.meta.url).href) as typeof import('../lib/agents/professional');
const {checkVoxWav}=await import(new URL('../lib/agents/vox-provider.ts',import.meta.url).href) as typeof import('../lib/agents/vox-provider');
function artwork(offset:number){
 const poly=`M ${offset} 45 L 170 60 L 240 119 Z`;
 return {camera:'glide',layers:[{d:poly,depth:'back',paint:'muted',mode:'fill',opacity:.4},
 {d:'M 140 120 C 50 80 450 475 480 210 L 300 350 Z',depth:'subject',paint:'ink',mode:'fill',opacity:1},
 {d:'M 300 210 L 520 60 L 329 600 Z',depth:'detail',paint:'paper',mode:'line',opacity:.88},
 {d:'M 160 90 A 70 80 0 0 0 120 20 Z',depth:'detail',paint:'light',mode:'fill',opacity:.65}]};
}
test('generated art must have layered, finite geometry and unequal compositions',()=>{
 const art=[artwork(42),artwork(143),artwork(223)];
 assert.equal(checkedSceneArt({scenes:art},3).length,3);
 assert.equal(artSchema(3).properties.scenes.minItems,3);
 assert.throws(()=>checkedSceneArt({scenes:[art[0],art[0],art[0]]},3),/Repeated/);
 assert.throws(()=>checkedSceneArt({scenes:[{...art[0],layers:art[0].layers.map(l=>({...l,depth:'back'}))}]},1),/depth/);
 const fake=artwork(70);
 for(const bad of ['M 0 0 L 5','M 0 0 L 150 150 <script/>','M 0 0 L 1e20 40','M 0 0 A 70 40 0 8 8 10 90']){
   fake.layers[1].d=bad;assert.throws(()=>checkedSceneArt({scenes:[fake]},1),/layer/);
 }
});
test('demo cannot advertise the professional contract and local configuration is explicitly scoped',()=>{
 const previous={...process.env};
 try{
  process.env.WATAD_PROFESSIONAL='1';process.env.WATAD_PROFESSIONAL_LOCALES='ar';
  process.env.WATAD_OLLAMA_MODEL='qwen3.5:4b';process.env.WATAD_VOXCPM_PORT='8083';
  assert.deepEqual(professionalLocales('demo'),[]);
  assert.deepEqual(professionalLocales('local'),['ar']);
  process.env.WATAD_VOXCPM_PORT='https://www.example.com';
  assert.deepEqual(professionalLocales('local'),[]);
 }finally{for(const k of ['WATAD_PROFESSIONAL','WATAD_PROFESSIONAL_LOCALES','WATAD_OLLAMA_MODEL','WATAD_VOXCPM_PORT']){
   if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];
 }}
});
test('text or fabricated audio is not accepted as Vox narration',()=>{
 assert.throws(()=>checkVoxWav(Buffer.from('not audio')),/WAV/);
});
