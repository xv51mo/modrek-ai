import type { Locale, Motif, Plan } from './scene-schema';
const labels:Record<Locale, Record<Motif,string>>={
  ar:{signal:'الإشارة',orbit:'المدار',spark:'الفكرة',steps:'الخطوات',pulse:'الإيقاع',grid:'التفاصيل',coffee:'القهوة',paper:'المستند',moon:'القمر',constellation:'السماء'},
  en:{signal:'SIGNAL',orbit:'ORBIT',spark:'IDEA',steps:'STEPS',pulse:'PULSE',grid:'DETAIL',coffee:'COFFEE',paper:'DOCUMENT',moon:'MOON',constellation:'NIGHT SKY'},
};
export type Artwork={kind:Motif; label:string; index:string; seed:number; variant:number};
export function assembleArtwork(plan:Pick<Plan,'title'|'locale'|'scenes'>):Artwork[]{
  return plan.scenes.map((s,i)=>{
    let seed=2166136261;
    for(const c of s.title) seed=Math.imul(seed^(c.codePointAt(0)??0),16777619);
    const theme=/\b(?:coffee|espresso|latte|cappuccino)\b|قهو[ةه]|إسبريسو|كابتشينو/iu.test(plan.title)?'coffee':
      /\b(?:moon|space|orbit|planet|stars|astronomy)\b|الفضاء|القمر|النجوم|الكواكب/iu.test(plan.title)?'space':null;
    const kind:Motif=theme==='coffee'?'coffee':theme==='space'&&['signal','grid','spark','steps','pulse'].includes(s.motif)?(['orbit','moon','constellation'] as const)[i%3]:s.motif;
    return {kind,label:labels[plan.locale][kind],index:String(i+1).padStart(2,'0'),seed:seed>>>0,variant:i%3};
  });
}
