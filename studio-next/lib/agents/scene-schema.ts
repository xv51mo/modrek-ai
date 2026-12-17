import type {SceneArt} from './generated-art';
export type Format = 'vertical' | 'landscape';
export type Locale = 'ar' | 'en';
export type Energy = 'high-energy' | 'cinematic' | 'clean';
export type Motif = 'signal' | 'orbit' | 'spark' | 'steps' | 'pulse' | 'grid' | 'coffee' | 'paper' | 'moon' | 'constellation';
export type Shape = 'hook' | 'explain' | 'example' | 'payoff';
export type Scene = {title: string; narration: string; keywords: string[]; motif: Motif; role: Shape};
export type Plan = {title:string; locale:Locale; energy:Energy; palette:[string,string,string]; scenes:Scene[]; pace:number};
export type FrameWord = {text:string; start:number; end:number; hit:boolean};
export type Caption = {start:number; end:number; words:FrameWord[]};
export type Transition = 'whip' | 'zoom' | 'glitch' | 'flash' | 'wipe' | 'shake' | 'push';
export type MotionScene = Scene & {frames:number; transition:Transition; captions:Caption[]};
export type CompositionProps = { title:string; locale:Locale; energy:Energy; palette:[string,string,string]; scenes:MotionScene[]; duration:number; audioUrl?:string; demo:boolean; sceneArt?:SceneArt[] };
export const FPS = 30;
export const SIZE: Record<Format, {width: number; height: number}> = {vertical: {width:1080,height:1920}, landscape: {width:1920,height:1080}};
export const MOTIFS: Motif[] = ['signal','orbit','spark','steps','pulse','grid','coffee','paper','moon','constellation'];
const ROLES: Shape[] = ['hook','explain','example','payoff'];
const ENERGIES: Energy[] = ['high-energy','cinematic','clean'];
export const PALETTES: Record<Energy,Plan['palette']> = {
  'high-energy':['#07151d','#4df5e2','#ffe379'],
  cinematic:['#111027','#9c8cff','#fbad89'],
  clean:['#071523','#7dcfff','#b4ffcc'],
};
function luminance(hex:string){
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
function suitablePalette(colors:Plan['palette']){
  const background=luminance(colors[0]);
  return background<=.12&&colors.slice(1).every(c=>(luminance(c)+.05)/(background+.05)>=4.5);
}
export function checkedPlan(value: unknown, locale: Locale): Plan {
  if (!value || typeof value !== 'object') throw new Error('Invalid storyboard.');
  const p = value as Record<string,unknown>;
  const text = (v:unknown,max:number) => {
    if(typeof v !== 'string'||!v.trim()||Array.from(v).length > max||/[\u0000-\u0009\u000b-\u001f\u007f]/u.test(v)) throw new Error('Invalid script text.');
    return v.trim().replace(/\s+/g,' ');
  };
  if(p.needsVerification === true) throw new Error(locale==='ar'?'هالموضوع يحتاج مصادر مؤكدة قبل الإنتاج.':'This topic needs verified sources before production.');
  if(!ENERGIES.includes(p.energy as Energy)||!Array.isArray(p.scenes)||p.scenes.length<3||p.scenes.length>5) throw new Error('Invalid storyboard structure.');
  const scenes = p.scenes.map((s):Scene=>{
    if(!s||typeof s!=='object'||!MOTIFS.includes(s.motif)||!ROLES.includes(s.role)||!Array.isArray(s.keywords)||s.keywords.length>4) throw new Error('Invalid scene.');
    return {title:text(s.title,46),narration:text(s.narration,220),keywords:s.keywords.map((k: unknown)=>text(k,24)),motif:s.motif,role:s.role};
  });
  if(new Set(scenes.map(s=>s.narration)).size!==scenes.length || scenes[0]?.role!=='hook' || scenes.at(-1)?.role!=='payoff') throw new Error('Invalid arc.');
  if(locale==='ar' && scenes.some(s=>!/[\p{Script=Arabic}]/u.test(s.narration))) throw new Error('Arabic narration missing.');
  if(locale==='en' && scenes.some(s=>!/[A-Za-z]/.test(s.narration))) throw new Error('English narration missing.');
  const energy=p.energy as Energy;
  const requestedColors=Array.isArray(p.palette)&&p.palette.length===3&&p.palette.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)) ? p.palette as Plan['palette']:PALETTES[energy];
  const colors=suitablePalette(requestedColors)?requestedColors:PALETTES[energy];
  return {title:text(p.title,72),locale,energy,palette:colors,scenes,pace:1};
}
