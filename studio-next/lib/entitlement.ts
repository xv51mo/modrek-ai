import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {AppStoreServerAPIClient, Environment, SignedDataVerifier} from '@apple/app-store-server-library';
import type {JWSTransactionDecodedPayload} from '@apple/app-store-server-library';
import {appleAccountToken} from './auth';
type Grant={transactionId:string;expiresAt:number;checkedAt:number;accountToken:string;environment:string;productId:string};
const MAX_CACHE_MS=5*60*1000;
const ROOT=()=>resolve(process.env.WATAD_ACCOUNT_ROOT||'.watad-private');
const file=(owner:string)=>{
 if(!/^apple-[0-9a-f]{64}$/.test(owner))throw Error('Invalid Apple account.');
 return resolve(ROOT(),owner+'.entitlement.json');
};
const products=()=>new Set((process.env.WATAD_APPLE_PRODUCT_IDS??'').split(',').map(x=>x.trim()).filter(Boolean));
async function services(){
 const bundleId=process.env.WATAD_APPLE_CLIENT_ID;
 const keyId=process.env.WATAD_STORE_KEY_ID,issuer=process.env.WATAD_STORE_ISSUER_ID;
 const key=process.env.WATAD_STORE_PRIVATE_KEY?.replace(/\\n/g,'\n');
 const rootPaths=(process.env.WATAD_STORE_ROOT_CERTS??'').split(',').map(x=>x.trim()).filter(Boolean);
 const id=Number(process.env.WATAD_STORE_APP_ID);
 const env=process.env.WATAD_STORE_ENV==='sandbox'?Environment.SANDBOX:Environment.PRODUCTION;
 if(!bundleId||!keyId||!issuer||!key||!rootPaths.length||!products().size||(env===Environment.PRODUCTION&&!(Number.isSafeInteger(id)&&id>0)))throw Error('App Store subscriptions are not configured.');
 const roots=await Promise.all(rootPaths.map(p=>readFile(p)));
 return {verify:new SignedDataVerifier(roots,true,env,bundleId,id||undefined),client:new AppStoreServerAPIClient(key,keyId,issuer,bundleId,env)};
}
export function eligible(tx:JWSTransactionDecodedPayload,accountToken:string,allowed:Set<string>,now=Date.now()):tx is JWSTransactionDecodedPayload&{transactionId:string;expiresDate:number;productId:string}{
 return typeof tx.transactionId==='string'&&/^\d{1,40}$/.test(tx.transactionId)
  && typeof tx.productId==='string'&&allowed.has(tx.productId)
  && tx.appAccountToken?.toLowerCase()===accountToken.toLowerCase()
  && tx.inAppOwnershipType==='PURCHASED'&&tx.type==='Auto-Renewable Subscription'
  && !tx.revocationDate&&!tx.isUpgraded&&typeof tx.expiresDate==='number'
  && Number.isSafeInteger(tx.expiresDate)&&tx.expiresDate>now;
}
async function latest(servicesResult:Awaited<ReturnType<typeof services>>,txId:string,accountToken:string){
 const payload=await servicesResult.client.getTransactionInfo(txId);
 if(!payload.signedTransactionInfo)throw Error('Store returned no signed transaction.');
 const tx=await servicesResult.verify.verifyAndDecodeTransaction(payload.signedTransactionInfo);
 if(tx.transactionId!==txId||!eligible(tx,accountToken,products()))throw Error('Subscription is not active for this account.');
 return {transactionId:txId,expiresAt:tx.expiresDate,checkedAt:Date.now(),accountToken,environment:process.env.WATAD_STORE_ENV==='sandbox'?'sandbox':'production',productId:tx.productId};
}
async function save(owner:string,grant:Grant){
 if(await appleAccountToken(owner)!==grant.accountToken)throw Error('Account no longer exists.');
 const dest=file(owner), staging=dest+'.'+randomUUID()+'.tmp';
 await mkdir(ROOT(),{recursive:true,mode:0o700});
 try{await writeFile(staging,JSON.stringify(grant),{flag:'wx',mode:0o600});await rename(staging,dest);}
 finally{await rm(staging,{force:true});}
}
export async function establishEntitlement(owner:string,signedTransaction:string){
 const token=await appleAccountToken(owner);if(!token)throw Error('Invalid Apple account.');
 const s=await services();
 const tx=await s.verify.verifyAndDecodeTransaction(signedTransaction);
 if(!eligible(tx,token,products()))throw Error('Subscription is not active for this account.');
 const grant=await latest(s,tx.transactionId,token);
 await save(owner,grant);
 return {active:true,expiresAt:grant.expiresAt,cloudAccess:grant.environment==="production"};
}
export async function hasCloudEntitlement(owner:string){
 try{
  const token=await appleAccountToken(owner);if(!token)return false;
  // Test/sandbox entitlements never authorize live/billable rendering.
  if(process.env.WATAD_STORE_ENV==='sandbox')return false;
  const g=JSON.parse(await readFile(file(owner),'utf8')) as Grant;
  if(g.environment!=='production'||!products().has(g.productId)||g.accountToken!==token||!/^\d{1,40}$/.test(g.transactionId)||!Number.isFinite(g.checkedAt)||!Number.isFinite(g.expiresAt)||g.expiresAt<=Date.now())return false;
  if(g.checkedAt<=Date.now()&&Date.now()-g.checkedAt<MAX_CACHE_MS)return true;
  await save(owner,await latest(await services(),g.transactionId,token));
  return true;
 }catch{return false;}
}
export async function forgetEntitlement(owner:string){await rm(file(owner),{force:true});}
