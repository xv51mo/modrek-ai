import {authorize} from '@/lib/auth';
import {readJob} from '@/lib/jobs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const owner=await authorize(request);
  if(!owner)return Response.json({error:'Sign in to use the studio.'},{status:401});
  const {id}=await params;
  const job=await readJob(id,owner);
  return job?Response.json(job,{headers:{'Cache-Control':'no-store'}}):Response.json({error:'Job not found.'},{status:404,headers:{'Cache-Control':'no-store'}});
}
