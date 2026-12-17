import {createHash, timingSafeEqual, createCipheriv, createDecipheriv, randomBytes, randomUUID} from 'node:crypto';
import {mkdir, readFile, writeFile, rename, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRemoteJWKSet, jwtVerify, SignJWT} from 'jose';
import {studioMode} from './agents/provider.ts';

const ISSUER='watad-studio';
export const mode=studioMode;
export function authRequired(){return mode()!=='demo'||process.env.WATAD_AUTH==='1';}
export function secrets(){const value=process.env.WATAD_SESSION_SECRET;if(!value||Buffer.byteLength(value)<32)throw Error('Studio session secret is not configured.');return Buffer.from(value,'utf8');}
function hash(x:string){return createHash('sha256').update(x).digest();}
export function matches(actual:string, expected:string){return timingSafeEqual(hash(actual),hash(expected));}
function accountRoot(){return resolve(process.env.WATAD_ACCOUNT_ROOT||'.watad-private');}
function recordPath(id:string){if(!/^[a-z0-9-]{5,85}$/.test(id))throw Error('Invalid account ID.');return resolve(accountRoot(),id+'.json');}
function key(){return createHash('sha256').update(secrets()).update('\0accounts').digest();}
function seal(token:string){const iv=randomBytes(12);const c=createCipheriv('aes-256-gcm',key(),iv);const encrypted=Buffer.concat([c.update(token,'utf8'),c.final()]);return Buffer.concat([iv,encrypted,c.getAuthTag()]).toString('base64url');}
function unseal(token:string){const b=Buffer.from(token,'base64url');const d=createDecipheriv('aes-256-gcm',key(),b.subarray(0,12));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString('utf8');}
type Account={version:string;refresh:string};
async function account(id:string):Promise<Account|null>{
 try {const data=JSON.parse(await readFile(recordPath(id),'utf8'));return typeof data.version==='string'&&typeof data.refresh==='string'?data:null;}
 catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
}
async function issueSession(owner:string,version:string,expiration:string){
 return new SignJWT({version}).setProtectedHeader({alg:'HS256'}).setSubject(owner).setIssuer(ISSUER).setAudience(ISSUER).setIssuedAt().setExpirationTime(expiration).sign(secrets());
}
export async function issue(owner:string,version:string,days=7){
 return issueSession(owner,version,days+'d');
}
export function issueNativeOperator(){return issueSession('studio-operator',operatorVersion(),'2h');}
export async function verifiedOwner(req:Request):Promise<string|null> {
 const bearer=req.headers.get('authorization')?.match(/^Bearer ([^\s]{20,4096})$/i)?.[1];
 const cookie=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('watad_session='))?.slice(14);
 const token=bearer??cookie;
 if(!token)return null;
 try{
  const {payload}=await jwtVerify(token,secrets(),{issuer:ISSUER,audience:ISSUER,algorithms:['HS256']});
  if(payload.sub==='studio-operator'){
   return process.env.WATAD_STUDIO_ACCESS_CODE&&payload.version===operatorVersion()?payload.sub:null;
  }
  const data=payload.sub?await account(payload.sub):null;
  return data&&payload.version===data.version?payload.sub??null:null;
 }catch{return null;}
}
export function operatorVersion(){
 const code=process.env.WATAD_STUDIO_ACCESS_CODE;
 if(!code||code.length<12)throw Error('Set a studio access code of at least 12 characters.');
 return createHash('sha256').update(secrets()).update('\0operator\0').update(code).digest('base64url');
}
export async function authorize(req:Request):Promise<string|null>{
 // Anonymous is for a trusted workstation only. Bind demo to localhost.
 const user=await verifiedOwner(req);
 return user??(!authRequired()?'local-demo':null);
}
const appleKeys=createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'),{timeoutDuration:7000});
function appleConfig(){
 const id=process.env.WATAD_APPLE_CLIENT_ID, secret=process.env.WATAD_APPLE_CLIENT_SECRET;
 if(!id||!secret)throw Error('Sign in with Apple is not configured.');
 secrets();
 return {id,secret};
}
export function appleConfigured(){try{appleConfig();return true;}catch{return false;}}
export async function loginApple(identityToken:string,authorizationCode:string,nonce:string){
 const {id,secret}=appleConfig();
 const {payload}=await jwtVerify(identityToken,appleKeys,{issuer:'https://appleid.apple.com',audience:id,algorithms:['RS256']});
 if(!payload.sub||typeof payload.nonce!=='string'||!matches(payload.nonce,hash(nonce).toString('hex')))throw Error('Apple identity could not be verified.');
 const resp=await fetch('https://appleid.apple.com/auth/token',{method:'POST',body:new URLSearchParams({client_id:id,client_secret:secret,code:authorizationCode,grant_type:'authorization_code'}),signal:AbortSignal.timeout(10000)});
 if(!resp.ok)throw Error('Apple code exchange failed. Start a new Apple sign-in.');
 const token=await resp.json();
 if(typeof token.id_token!=='string'||typeof token.refresh_token!=='string')throw Error('Apple code exchange returned no account token.');
 const exchanged=await jwtVerify(token.id_token,appleKeys,{issuer:'https://appleid.apple.com',audience:id,algorithms:['RS256']});
 if(exchanged.payload.sub!==payload.sub)throw Error('Apple identity and code did not match.');
 const owner='apple-'+hash(payload.sub).toString('hex');
 const version=(await account(owner))?.version??randomUUID();
 const dest=recordPath(owner), temp=dest+'.'+randomUUID()+'.tmp';
 await mkdir(accountRoot(),{recursive:true,mode:0o700});
 try{await writeFile(temp,JSON.stringify({version,refresh:seal(token.refresh_token)}),{flag:'wx',mode:0o600});await rename(temp,dest);}
 finally{await rm(temp,{force:true});}
 return {accessToken:await issue(owner,version),appAccountToken:version};
}
export async function revokeApple(owner:string){
 if(!owner.startsWith('apple-'))throw Error('Only Apple accounts can be deleted here.');
 const {id,secret}=appleConfig(), data=await account(owner);
 if(!data)throw Error('Account does not exist.');
 const r=await fetch('https://appleid.apple.com/auth/revoke',{method:'POST',body:new URLSearchParams({client_id:id,client_secret:secret,token:unseal(data.refresh),token_type_hint:'refresh_token'}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Account revocation failed.');
}
export async function forgetApple(owner:string){await rm(recordPath(owner),{force:true});}
export const json=(x:unknown,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
export async function boundedJson(req:Request, max=12000){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Error('Expected JSON.');
 const reader=req.body?.getReader();if(!reader)throw Error('Expected request body.');
 let n=0;const chunks:Uint8Array[]=[];
 try{for(;;){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>max)throw Error('Request is too large.');chunks.push(r.value);}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function appleAccountToken(owner:string){
 if(!owner.startsWith('apple-'))return null;
 return (await account(owner))?.version??null;
}
