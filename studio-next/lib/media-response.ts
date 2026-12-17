import {createReadStream} from 'node:fs';
import {lstat} from 'node:fs/promises';
import {Readable} from 'node:stream';
export async function mediaResponse(request:Request,file:string|null,type:'video/mp4'|'audio/wav',downloadName?:string){
  const stats=file?await lstat(file).catch(()=>null):null;
  if(!file||!stats?.isFile())return Response.json({error:'Media is not available for this job.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const headers=new Headers({'Content-Type':type,'Cache-Control':'private,no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'});
  if(downloadName)headers.set('Content-Disposition',`attachment; filename="${downloadName}"`);
  let start=0,end=stats.size-1,status=200;
  const range=request.headers.get('range');
  const badRange=()=>new Response(null,{status:416,headers:{'Content-Range':`bytes */${stats.size}`,'Cache-Control':'no-store'}});
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!m||!m[1]&&!m[2])return badRange();
    if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
    else start=Math.max(0,stats.size-Number(m[2]));
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start<0||start>=stats.size)return badRange();
    status=206;
    headers.set('Content-Range',`bytes ${start}-${end}/${stats.size}`);
  }
  headers.set('Content-Length',String(end-start+1));
  if(request.method==='HEAD') return new Response(null,{status,headers});
  return new Response(Readable.toWeb(createReadStream(file,{start,end})) as ReadableStream<Uint8Array>,{status,headers});
}
