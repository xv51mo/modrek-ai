import { boundedJson, issueNativeOperator, json, matches } from './auth.ts';

const attempts:{started:number;count:number}={started:0,count:0};
const LIMIT=12, WINDOW=60_000;
export function nativeTransportAllowed(req:Request){
 const url=new URL(req.url);
 const forwarded=req.headers.get('x-forwarded-proto');
 if(url.protocol==='https:'&&forwarded===null)return true;
 // Honor proxy TLS information only when the operator explicitly configured a
 // trusted HTTPS reverse proxy and separately blocked direct origin access.
 if(process.env.WATAD_TRUST_TLS_PROXY==='1'&&forwarded==='https')return true;
 // Explicit opt-in for a workstation smoke test, never anonymous LAN HTTP.
 return process.env.WATAD_NATIVE_DEV_HTTP==='1'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname);
}
export async function nativeSession(req:Request){
 if(!nativeTransportAllowed(req))return json({error:'Native studio sign-in requires HTTPS.'},400);
 if(req.headers.get('sec-fetch-site')==='cross-site')return json({error:'Native sign-in requests only.'},403);
 const now=Date.now();
 if(now-attempts.started>=WINDOW){attempts.started=now;attempts.count=0;}
 if(attempts.count>=LIMIT){
  const r=json({error:'Too many sign-in attempts. Please wait a minute.'},429);
  r.headers.set('Retry-After',String(Math.max(1,Math.ceil((attempts.started+WINDOW-now)/1000))));
  return r;
 }
 // Reserve before asynchronous body reads so concurrent requests share the limit.
 attempts.count++;
 const expected=process.env.WATAD_STUDIO_ACCESS_CODE;
 if(!expected||expected.length<12||expected.length>256)return json({error:'Studio sign-in is not configured.'},503);
 try{
  const body:unknown=await boundedJson(req,2048);
  const code=typeof body==='object'&&body&&'code' in body?body.code:undefined;
  if(typeof code!=='string'||code.length>256||!matches(code,expected))return json({error:'Invalid studio access code.'},401);
  return json({accessToken:await issueNativeOperator(),displayName:'WATAD Studio'});
 }catch{return json({error:'Studio sign-in is not configured or the request is invalid.'},400);}
}
