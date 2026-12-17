import type {Locale} from './scene-schema';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export function geminiKey():string { return process.env.GEMINI_API_KEY?.trim() || ''; }
export type StudioMode='demo'|'local'|'live';
export function studioMode(): StudioMode {
  const mode=process.env.WATAD_MODE;
  return mode==='live'||mode==='local'?mode:'demo';
}
export async function interaction(payload:Record<string,unknown>, timeout:number, locale:Locale, service:string, maxBytes=1_500_000) {
  const key=geminiKey();
  if(!key) throw new Error(locale==='ar'?'خدمة Google مو مربوطة بخادم الاستوديو.':'Google is not configured on this studio server.');
  let r:Response;
  try {
    r=await fetch(ENDPOINT, {method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(timeout), headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({...payload,store:false})});
  } catch {
    throw new Error(locale==='ar'?`تعذّر الاتصال بخدمة ${service} ضمن الوقت المحدد.`:`${service} could not connect within its time limit.`);
  }
  if(!r.ok) {
    await r.body?.cancel();
    if(r.status===429) throw new Error(locale==='ar'?`خدمة ${service} وصلت حدّ الطلبات. ما صدر فيديو.`:`${service} hit its request limit. No video was released.`);
    throw new Error(`${service} HTTP ${r.status}.`);
  }
  if(!r.body) throw new Error(`${service}: empty response.`);
  const reader=r.body.getReader(); const chunks:Uint8Array[]=[]; let size=0;
  try {
    while(true) {
      const {done, value}= await reader.read(); if (done) break;
      size+=value.byteLength; if(size>maxBytes) throw new Error('Provider response too large.');
      chunks.push(value);
    }
  } catch(error) { await reader.cancel().catch(()=>{}); throw error; }
  let data:unknown;
  try { data=JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error(`${service}: invalid response.`); }
  const result=data as {steps?:{type?:string;content?:{type?:string;text?:string;data?:string}[]}[]};
  return (result.steps??[]).filter(s=>s.type==='model_output').flatMap(s=>s.content??[]);
}
