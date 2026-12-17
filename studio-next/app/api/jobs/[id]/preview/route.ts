import {authorize} from '@/lib/auth';
import {loadPreview} from '@/lib/jobs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const owner=await authorize(request);
  if(!owner)return Response.json({error:'Sign in to use the studio.'},{status:401});
  const {id}=await params;
  const data=await loadPreview(id,owner);
  return data?Response.json(data,{headers:{'Cache-Control':'private,no-store'}}):Response.json({error:'Preview not found.'},{status:404,headers:{'Cache-Control':'no-store'}});
}
