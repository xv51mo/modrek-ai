import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerHooks} from 'node:module';
import {decodeJwt} from 'jose';
import {authorize,authRequired} from '../lib/auth.ts';
import {nativeSession,nativeTransportAllowed} from '../lib/native-auth.ts';
import {localStoryboard} from '../lib/agents/local-director.ts';
const untouched=process.env.GEMINI_API_KEY;
test('local planner uses only the validated loopback chat-completions service and does not send a credential',async t=>{
 const previous=globalThis.fetch, oldModel=process.env.WATAD_OLLAMA_MODEL, oldPort=process.env.WATAD_OLLAMA_PORT;
 t.after(()=>{
  globalThis.fetch=previous;
  if(oldModel===undefined)delete process.env.WATAD_OLLAMA_MODEL;else process.env.WATAD_OLLAMA_MODEL=oldModel;
  if(oldPort===undefined)delete process.env.WATAD_OLLAMA_PORT;else process.env.WATAD_OLLAMA_PORT=oldPort;
 });
 process.env.WATAD_OLLAMA_MODEL='watad-fixture';
 process.env.WATAD_OLLAMA_PORT='11434';
 let calls=0;
 globalThis.fetch=async(input,init)=>{
  calls++;
  assert.equal(input,'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(init?.redirect,'error');
  const headers=new Headers(init?.headers);
  assert.ok(!headers.has('authorization'));
  assert.ok(!headers.has('x-goog-api-key'));
  const x=JSON.parse(String(init?.body));
  assert.equal(x.model,'watad-fixture');
  assert.equal(x.response_format.type,'json_schema');
  return Response.json({choices:[{finish_reason:'stop',message:{content:'{"title":"اختبار"}'}}]});
 };
 assert.equal(await localStoryboard('fixture only',{type:'object'},'ar'),'{"title":"اختبار"}');
 assert.equal(calls,1);
 process.env.WATAD_OLLAMA_PORT='443/foo?remote=https://example.com';
 await assert.rejects(localStoryboard('fixture',{type:'object'},'en'),/valid loopback/);
 assert.equal(calls,1);
 process.env.WATAD_OLLAMA_PORT='11434';
 process.env.WATAD_OLLAMA_MODEL='test:remote-cloud';
 await assert.rejects(localStoryboard('fixture',{type:'object'},'en'),/locally installed/);
 delete process.env.WATAD_OLLAMA_MODEL;
 await assert.rejects(localStoryboard('fixture',{type:'object'},'en'),/locally installed/);
 assert.equal(calls,1);
 assert.equal(process.env.GEMINI_API_KEY,untouched);
});
test('operator-native access is protected, limited and revocable by rotating the operator code',async t=>{
 const old={...process.env};
 t.after(()=>{
  for(const k of ['WATAD_MODE','WATAD_AUTH','WATAD_SESSION_SECRET','WATAD_STUDIO_ACCESS_CODE','WATAD_TRUST_TLS_PROXY','WATAD_NATIVE_DEV_HTTP']){
   if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];
  }
 });
 process.env.WATAD_MODE='local';process.env.WATAD_AUTH='0';
 process.env.WATAD_SESSION_SECRET='unit-fixture-not-for-deployment-session-secret';
 process.env.WATAD_STUDIO_ACCESS_CODE='unit-operator-login-code';
 delete process.env.WATAD_TRUST_TLS_PROXY;delete process.env.WATAD_NATIVE_DEV_HTTP;
 const url='https://watad.example.test/api/session/native';
 const request=(code:string,path=url,headers:Record<string,string>={})=>new Request(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({code})});
 assert.equal(authRequired(),true);
 assert.equal(await authorize(new Request(url)),null);
 assert.equal(nativeTransportAllowed(request('none','http://watad.example.test/',{'x-forwarded-proto':'https'})),false);
 assert.equal(nativeTransportAllowed(request('none',url,{'x-forwarded-proto':'https'})),false);
 assert.equal((await nativeSession(request('none','http://watad.example.test/'))).status,400);
 assert.equal(nativeTransportAllowed(request('none','http://127.0.0.1:3000/')),false);
 process.env.WATAD_NATIVE_DEV_HTTP='1';
 assert.equal(nativeTransportAllowed(request('none','http://127.0.0.1:3000/')),true);
 process.env.WATAD_TRUST_TLS_PROXY='1';
 assert.equal(nativeTransportAllowed(request('none',url,{'x-forwarded-proto':'https'})),true);
 const fail=await nativeSession(request('wrong-test-code'));
 assert.equal(fail.status,401);
 const success=await nativeSession(request(process.env.WATAD_STUDIO_ACCESS_CODE,url));
 assert.equal(success.status,200);
 assert.equal(success.headers.get('cache-control'),'no-store');
 assert.equal(success.headers.has('set-cookie'),false);
 const {accessToken}=await success.json();
 const claims=decodeJwt(accessToken);
 assert.equal((claims.exp??0)-(claims.iat??0),7200);
 const authorized=new Request(url,{headers:{authorization:`Bearer ${accessToken}`}});
 assert.equal(await authorize(authorized),'studio-operator');
 process.env.WATAD_STUDIO_ACCESS_CODE='rotated-unit-fixture-code';
 assert.equal(await authorize(authorized),null);
 for(let i=0;i<10;i++)assert.equal((await nativeSession(request('wrong-test-code'))).status,401);
 const blocked=await nativeSession(request('wrong-test-code'));
 assert.equal(blocked.status,429);
 assert.ok(blocked.headers.get('retry-after'));
});

test('named local scene slots preserve creative order and reject repeated scripts',async t=>{
 const oldFetch=globalThis.fetch,oldModel=process.env.WATAD_OLLAMA_MODEL,oldPort=process.env.WATAD_OLLAMA_PORT;
 t.after(()=>{
  globalThis.fetch=oldFetch;
  if(oldModel===undefined)delete process.env.WATAD_OLLAMA_MODEL;else process.env.WATAD_OLLAMA_MODEL=oldModel;
  if(oldPort===undefined)delete process.env.WATAD_OLLAMA_PORT;else process.env.WATAD_OLLAMA_PORT=oldPort;
 });
 registerHooks({resolve(name,context,next){
  if(name.startsWith('.')&&!/\.[a-z]+$/i.test(name)&&context.parentURL?.endsWith('.ts'))return next(name+'.ts',context);
  return next(name,context);
 }});
 const {makePlan}=await import('../lib/agents/director.ts');
 process.env.WATAD_OLLAMA_MODEL='unit-local-fixture';
 process.env.WATAD_OLLAMA_PORT='11434';
 const hook={title:'Watch one leaf',narration:'Check the leaves before you decide which pot needs water.',keywords:['leaves'],motif:'spark'};
 const example={title:'Test before watering',narration:'Press the soil lightly with your fingertip next to the stem. Your plant can respond to a careful routine without an elaborate plan. This is a hanging phrase and',keywords:['soil','routine'],motif:'steps'};
 const payoff={title:'One useful signal',narration:'If it still feels damp, wait and check again tomorrow.',keywords:['damp'],motif:'pulse'};
 let repeat=false;
 globalThis.fetch=async(_input,init)=>{
  const {response_format}=JSON.parse(String(init?.body));
  assert.ok(response_format.json_schema.schema.required.includes('payoff'));
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
   title:'A plant on your desk',energy:'clean',needsVerification:false,hook,example,payoff:repeat?hook:payoff
  })}}]});
 };
 const v=await makePlan('A plant on your desk','en','local');
 assert.deepEqual(v.scenes.map(s=>s.role),['hook','example','payoff']);
 assert.equal(v.scenes[2].narration,payoff.narration);
 assert.equal(v.scenes[1].narration,'Press the soil lightly with your fingertip next to the stem.');
 assert.deepEqual(v.scenes[1].keywords,['soil']);
 assert.deepEqual(await makePlan('export it in 16:9','en','local',v),v);
 repeat=true;
 await assert.rejects(makePlan('A plant on your desk','en','local'),/usable storyboard/);
});
