import {authorize,mode} from '@/lib/auth';
import {hasCloudEntitlement} from '@/lib/entitlement';
import {createJob, JobError} from '@/lib/jobs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){
  const owner=await authorize(request);
  if(!owner)return Response.json({error:'Sign in to use the studio.'},{status:401});
  if(mode()==='live'&&owner.startsWith('apple-')&&!await hasCloudEntitlement(owner))return Response.json({error:'Cloud video access requires an active verified subscription.'},{status:403});
  const media=request.headers.get('content-type')??'';
  if(!/^(?:application\/json)(?:;|$)/i.test(media)||request.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'JSON requests only.'},{status:415});
  if(!request.body)return Response.json({error:'Missing idea.'},{status:400});
  const reader=request.body.getReader();const decoder=new TextDecoder();let bytes=0;let raw='';
  try {
    while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel().catch(()=>{});return Response.json({error:'Request is too large.'},{status:413});}raw+=decoder.decode(value,{stream:true});}
    raw+=decoder.decode();
    let parsed:unknown;
    try{parsed=JSON.parse(raw);}catch{return Response.json({error:'Invalid JSON.'},{status:400});}
    const j=await createJob(parsed,owner);
    return Response.json(j,{status:202,headers:{'Cache-Control':'no-store'}});
  }catch(e){return Response.json({error:e instanceof JobError?e.message:'Could not start the production job.'},{status:e instanceof JobError?e.status:500,headers:{'Cache-Control':'no-store'}});}
}
