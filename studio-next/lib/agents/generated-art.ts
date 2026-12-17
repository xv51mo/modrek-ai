/** Validated drawable data, never executable SVG source or an asset URL. */
export type Paint='ink'|'accent'|'light'|'paper'|'muted';
export type Depth='back'|'subject'|'detail';
export type VectorLayer={d:string;paint:Paint;depth:Depth;opacity:number;mode:'fill'|'line'};
export type SceneArt={camera:'glide'|'close'|'rise'|'orbit';layers:VectorLayer[]};
const depth=['back','subject','detail'] as const;
const paint=['ink','accent','light','paper','muted'] as const;
const camera=['glide','close','rise','orbit'] as const;
const safePath=/^M[-0-9.,\sACHLMQSVTZ]+$/u;
const arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
function checkedPath(d:string){
 if(d.length<12||d.length>2200||!safePath.test(d))return false;
 const parts=d.match(/[A-Z][^A-Z]*/g)??[];
 let segments=0;
 for(const segment of parts){
  const op=segment[0],n=arity[op];
  const raw=segment.slice(1).trim().split(/[\s,]+/u).filter(Boolean);
  if(n===undefined||(!n&&raw.length>0)||(n&&(raw.length<n||raw.length%n!==0)))return false;
  const values=raw.map(v=>/^-?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(v)?Number(v):NaN);
  if(values.some(v=>!Number.isFinite(v)||Math.abs(v)>1600))return false;
  if(op==='A')for(let i=0;i<values.length;i+=7)if(values[i]<0||values[i+1]<0||!([0,1].includes(values[i+3])&&[0,1].includes(values[i+4])))return false;
  if(op!=='M'&&op!=='Z')segments+=values.length/n;
 }
 return segments>=1&&segments<=32;
}
const enumSet=(values:readonly string[])=>({type:'string',enum:[...values]});
export function artSchema(sceneCount:number){
 return {type:'object',required:['scenes'],additionalProperties:false,properties:{scenes:{
  type:'array',minItems:sceneCount,maxItems:sceneCount,items:{type:'object',required:['camera','layers'],additionalProperties:false,
   properties:{camera:enumSet(camera),layers:{type:'array',minItems:4,maxItems:16,items:{type:'object',additionalProperties:false,required:['d','paint','depth','opacity','mode'],properties:{
    d:{type:'string'},paint:enumSet(paint),depth:enumSet(depth),opacity:{type:'number'},mode:enumSet(['fill','line'])}}}}}}}};
}
const choice=<T extends string>(value:unknown,allowed:readonly T[]):value is T=>typeof value==='string'&&(allowed as readonly string[]).includes(value);
export function checkedSceneArt(value:unknown,sceneCount:number):SceneArt[]{
 const raw=(value as {scenes?:unknown}|null)?.scenes;
 if(!Array.isArray(raw)||raw.length!==sceneCount)throw Error('Wrong number of art compositions.');
 const signatures=new Set<string>();
 return raw.map((scene):SceneArt=>{
  if(!scene||!choice(scene.camera,camera)||!Array.isArray(scene.layers)||scene.layers.length<4||scene.layers.length>16)throw Error('Invalid art composition.');
  const layers:VectorLayer[]=scene.layers.map((entry:unknown):VectorLayer=>{
   const v=entry as Partial<VectorLayer>|null;
   if(!v||typeof v.d!=='string'||!checkedPath(v.d)||!choice(v.depth,depth)||
       !choice(v.paint,paint)||!choice(v.mode,['fill','line'])||typeof v.opacity!=='number'||!Number.isFinite(v.opacity)||v.opacity<.1||v.opacity>1)throw Error('Invalid art layer.');
   return {d:v.d,depth:v.depth,paint:v.paint,mode:v.mode,opacity:v.opacity};
  });
  if(new Set(layers.map(v=>v.depth)).size<3||!layers.some(v=>v.depth==='subject'&&v.mode==='fill'))throw Error('Art must include three meaningful depth planes.');
  const key=layers.map(v=>v.d.replace(/[\s,]+/g,'')).sort().join('|');
  if(signatures.has(key))throw Error('Repeated art composition.');
  signatures.add(key);
  return {camera:scene.camera,layers};
 });
}
