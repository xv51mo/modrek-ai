import {test} from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {server} from './server.mjs';import {validateJob} from './integrations.mjs';
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',r));const close=s=>new Promise(r=>s.close(r));
test('واجهة الموقع وحالة الوكلاء والتحقق من إعداد النموذج والتكاملات',async()=>{await listen(server);const base='http://127.0.0.1:'+server.address().port;try{let r=await fetch(base+'/');assert.equal(r.status,200);assert.match(await r.text(),/تشغيل الوكلاء/);r=await fetch(base+'/api/status');const d=await r.json();assert.equal(d.agents.length,6);assert.equal(d.catalog.length,8);assert.equal(d.externalTools.length,21);r=await fetch(base+'/api/studio/status');assert.equal(typeof (await r.json()).ready,'boolean');r=await fetch(base+'/api/studio/render',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(r.status,400);if(!d.configured){r=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(r.status,503);}r=await fetch(base+'/api/integrations');assert.deepEqual(Object.keys(await r.json()),['openhands','browser','computer']);r=await fetch(base+'/api/job',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"kind":"openhands","task":"test"}'});assert.equal(r.status,400);r=await fetch(base+'/unknown');assert.equal(r.status,404);}finally{await close(server);}});
test('ربط خادم النموذج واستدعاء أدواته عبر مزود محاكاة HTTP',async()=>{let calls=0;const model=http.createServer(async(req,res)=>{let b='';for await(const c of req)b+=c;const p=JSON.parse(b);calls++;assert.equal(p.model,'mock-model');res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'}}]}));});await listen(model);process.env.AI_BASE_URL='http://127.0.0.1:'+model.address().port;process.env.AI_MODEL='mock-model';await listen(server);const base='http://127.0.0.1:'+server.address().port;try{const send=(path,data)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let r=await send('/api/test-model',{});assert.equal(r.status,200);assert.equal((await r.json()).answer,'OK');r=await send('/api/chat',{agent:'auto',messages:[{role:'user',content:'hello'}]});assert.equal(r.status,200);assert.equal((await r.json()).answer,'OK');assert.equal(calls,2);}finally{delete process.env.AI_MODEL;delete process.env.AI_BASE_URL;await close(server);await close(model);}});
test('التحقق من الموافقة والروابط وحدود الأوامر',()=>{assert.throws(()=>validateJob({kind:'openhands',task:'x'}));assert.throws(()=>validateJob({kind:'computer',confirm:true,url:'https://127.0.0.1',actions:[]}));assert.throws(()=>validateJob({kind:'computer',confirm:true,url:'https://example.com',actions:[{type:'click',x:1200,y:0}]}));assert.deepEqual(validateJob({kind:'computer',confirm:true,url:'https://example.com',actions:[{type:'scroll',dy:100}]}).actions,[{type:'scroll',dy:100}]);assert.equal(validateJob({kind:'browser',task:'research',confirm:true,url:'https://example.com'}).domains[0],'example.com');});

test('استوديو الريلز يستخدم الموارد المحلية دون تغيير سياسة أمان المحادثة',async()=>{
  await listen(server);
  const base='http://127.0.0.1:'+server.address().port;
  try{
    const main=await fetch(base+'/');
    assert.match(await main.text(),/href="\/reels"/);
    assert.doesNotMatch(main.headers.get('content-security-policy'),/googleapis/);
    const studio=await fetch(base+'/reels');
    assert.equal(studio.status,200);
    assert.match(await studio.text(),/href="\/#studio"/);
    assert.match(studio.headers.get('content-security-policy'),/generativelanguage/);
    for(const asset of ['app.js','style.css','assets/mark.svg','assets/plex-700.woff2']){
      const res=await fetch(base+'/reel/'+asset);
      assert.equal(res.status,200);
      await res.arrayBuffer();
    }
    assert.equal((await fetch(base+'/reel/missing.js')).status,404);
  }finally{await close(server)}
});
