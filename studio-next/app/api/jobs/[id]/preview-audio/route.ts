import {authorize} from '@/lib/auth';
import {readJob,previewAudioPath} from '@/lib/jobs';
import {mediaResponse} from '@/lib/media-response';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const owner=await authorize(request);
  if(!owner)return Response.json({error:'Sign in to use the studio.'},{status:401});
  const {id}=await params;
  const job=await readJob(id,owner);
  return mediaResponse(request,job?.previewUrl&&job.status!=='failed'?previewAudioPath(id):null,'audio/wav');
}
export const HEAD=GET;
