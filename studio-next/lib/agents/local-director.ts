import type { Locale } from './scene-schema';

const MAX_BYTES=1_000_000;
function message(locale:Locale,english:string,arabic:string){return locale==='ar'?arabic:english;}
/**
 * Optional local OpenAI-compatible Chat Completions (e.g. Ollama). Deliberately
 * accept only a server-side model name and numeric port; clients cannot supply
 * an endpoint, headers, model parameters or routing data.
 */
export async function localStoryboard(prompt:string,schema:Record<string,unknown>,locale:Locale):Promise<string>{
  const model=process.env.WATAD_OLLAMA_MODEL?.trim();
  if(!model||model.length>100||!/^[a-z0-9][a-z0-9_.:/-]*$/i.test(model)||/[:_-]cloud(?:$|[/:])/i.test(model)) {
    throw new Error(message(locale,'Local Director requires a locally installed non-cloud model.','المخرج المحلي يحتاج موديل مثبّت محلياً على الخادم.'));
  }
  const port=process.env.WATAD_OLLAMA_PORT?.trim()||'11434';
  if(!/^\d{1,5}$/.test(port)||Number(port)<1024||Number(port)>65535) {
    throw new Error(message(locale,'Local Director port must be a valid loopback service port.','منفذ المخرج المحلي لازم يكون رقم صحيح.'));
  }
  let response:Response;
  try{
    response=await fetch(`http://127.0.0.1:${Number(port)}/v1/chat/completions`,{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120_000),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        model,messages:[{role:'user',content:prompt}],
        response_format:{type:'json_schema',json_schema:{name:'watad_storyboard',strict:true,schema}},
        stream:false,max_tokens:1700,temperature:.25,
      }),
    });
  }catch{
    throw new Error(message(locale,'Local Director did not respond. Start the local model server first.','المخرج المحلي ما رد. تأكد إن خادم الموديل شغّال.'));
  }
  if(!response.ok||!response.body){
    await response.body?.cancel().catch(()=>{});
    throw new Error(message(locale,`Local Director returned HTTP ${response.status}. Check the configured model.`,`المخرج المحلي رجّع HTTP ${response.status}. تأكد من اسم الموديل.`));
  }
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let byteCount=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      byteCount+=value.length;
      if(byteCount>MAX_BYTES)throw new Error('oversized');
      chunks.push(value);
    }
    const value=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {choices?:{finish_reason?:string;message?:{content?:unknown}}[]};
    const choice=value.choices?.[0], content=choice?.message?.content;
    if(choice?.finish_reason==='length'||typeof content!=='string'||!content.trim())throw new Error('empty or truncated');
    return content;
  }catch{
    throw new Error(message(locale,'Local Director did not return a complete storyboard.','المخرج المحلي ما رجّع سيناريو كامل.'));
  }finally{await reader.cancel().catch(()=>{});}
}
