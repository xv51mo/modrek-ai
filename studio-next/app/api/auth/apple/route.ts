import {appleConfigured,boundedJson,json,loginApple} from '@/lib/auth';
export const runtime='nodejs';
let attempts=0,windowStart=0;
export async function POST(req:Request){
 if(!appleConfigured())return json({error:'Sign in with Apple is not configured.'},503);
 if(Date.now()-windowStart>60000){windowStart=Date.now();attempts=0;}
 if(attempts++>=30)return json({error:'Retry in a minute.'},429);
 try{
  const {identityToken,authorizationCode,nonce}=await boundedJson(req);
  if(typeof identityToken!=='string'||typeof authorizationCode!=='string'||typeof nonce!=='string'||nonce.length<24||nonce.length>128)return json({error:'Invalid Apple sign-in.'},400);
  return json(await loginApple(identityToken,authorizationCode,nonce));
 }catch{return json({error:'Could not verify Apple sign-in. Start a new sign-in attempt.'},401);}
}
