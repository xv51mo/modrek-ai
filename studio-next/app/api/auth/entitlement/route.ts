import {boundedJson,json,verifiedOwner} from '@/lib/auth';
import {establishEntitlement} from '@/lib/entitlement';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const pending=new Set<string>();
export async function POST(req:Request){
 const owner=await verifiedOwner(req);
 if(!owner?.startsWith('apple-'))return json({error:'Sign in with Apple to restore access.'},401);
 if(pending.has(owner)||pending.size>=5)return json({error:'Subscription verification is busy. Try again shortly.'},429);
 pending.add(owner);
 try{
  const {signedTransaction}=await boundedJson(req,40000);
  if(typeof signedTransaction!=='string'||signedTransaction.length>36000||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(signedTransaction))return json({error:'Invalid signed App Store transaction.'},400);
  try{return json(await establishEntitlement(owner,signedTransaction));}
  catch{return json({error:'Cloud subscription access could not be verified. Try Restore Purchases or contact support.'},403);}
 }catch{return json({error:'Invalid request.'},400);}
 finally{pending.delete(owner);}
}
