import {professionalLocales} from '@/lib/agents/professional';
import {authRequired,boundedJson,issue,json,matches,mode,operatorVersion,verifiedOwner} from '@/lib/auth';
export const runtime='nodejs';
export async function GET(req:Request){return json({mode:mode(),authRequired:authRequired(),authenticated:!!await verifiedOwner(req),professionalNarrationLocales:professionalLocales(mode())});}
let failed=0, windowStart=0;
export async function POST(req:Request){
 const now=Date.now();
 if(now-windowStart>60000){windowStart=now;failed=0;}
 if(failed>=18)return json({error:'Too many sign-in attempts. Please wait a minute.'},429);
 try{
  const {code}=await boundedJson(req,2048);
  const expected=process.env.WATAD_STUDIO_ACCESS_CODE;
  if(!expected||typeof code!=='string'||!matches(code,expected)){failed++;return json({error:'Invalid studio access code.'},401);}
  const token=await issue('studio-operator',operatorVersion(),1);
  const secure=new URL(req.url).protocol==='https:'||req.headers.get('x-forwarded-proto')==='https'||process.env.WATAD_SECURE_COOKIES==='1';
  const response=json({ok:true});
  response.headers.set('Set-Cookie','watad_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400'+(secure?'; Secure':''));
  return response;
 }catch{return json({error:'Studio sign-in is not configured or the request is invalid.'},400);}
}
