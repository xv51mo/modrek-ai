import {authorize} from '@/lib/auth';
import {readJob,videoPath} from '@/lib/jobs';
import {mediaResponse} from '@/lib/media-response';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const owner=await authorize(request);
  if(!owner)return Response.json({error:'Sign in to use the studio.'},{status:401});
  const {id}=await params;
  const job=await readJob(id,owner);
  const name=job?.status==='ready'&&new URL(request.url).searchParams.get('download')==='1'?`watad-${id}.mp4`:undefined;
  return mediaResponse(request,job?.status==='ready'?videoPath(id):null,'video/mp4',name);
}
export const HEAD=GET;
