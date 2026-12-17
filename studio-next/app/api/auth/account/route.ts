import {forgetApple,json,revokeApple,verifiedOwner} from '@/lib/auth';
import {forgetEntitlement} from '@/lib/entitlement';
import {deleteOwnerJobs,JobError} from '@/lib/jobs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function DELETE(req:Request){
 if(req.headers.get('sec-fetch-site')==='cross-site')return json({error:'This origin is not authorized.'},403);
 const owner=await verifiedOwner(req);
 if(!owner?.startsWith('apple-'))return json({error:'Sign in with Apple before deleting your account.'},401);
 try{
  await deleteOwnerJobs(owner,()=>revokeApple(owner),async()=>{await forgetEntitlement(owner);await forgetApple(owner);});
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }catch(e){
  return json({error:e instanceof JobError?e.message:'Account removal could not be confirmed. Try again or contact studio support.'},e instanceof JobError?e.status:503);
 }
}
