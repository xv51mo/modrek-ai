import assert from 'node:assert/strict';
import test from 'node:test';
import {authorize,issue,matches,operatorVersion} from '../lib/auth.ts';
test('anonymous mock stays local; protected and live modes fail closed',async t=>{
 const current={...process.env};
 t.after(()=>{for(const k of ['WATAD_MODE','WATAD_AUTH','WATAD_SESSION_SECRET','WATAD_STUDIO_ACCESS_CODE']){
  if(current[k]===undefined)delete process.env[k];else process.env[k]=current[k];
 }});
 process.env.WATAD_AUTH='0';process.env.WATAD_MODE='demo';
 const req=new Request('http://127.0.0.1:3000/api/jobs');
 assert.equal(await authorize(req),'local-demo');
 process.env.WATAD_MODE='live';
 assert.equal(await authorize(req),null);
 process.env.WATAD_SESSION_SECRET='test-only-not-for-deployment-at-least-32-bytes';
 process.env.WATAD_STUDIO_ACCESS_CODE='local-test-passcode';
 const signed=await issue('studio-operator',operatorVersion(),1);
 assert.equal(await authorize(new Request(req,{headers:{Cookie:'watad_session='+signed}})),'studio-operator');
 assert.equal(await authorize(new Request(req,{headers:{Authorization:'Bearer '+signed}})),'studio-operator');
 assert.equal(await authorize(new Request(req,{headers:{Authorization:'Bearer tampered.'+signed}})),null);
 process.env.WATAD_STUDIO_ACCESS_CODE='changed-local-passcode';
 assert.equal(await authorize(new Request(req,{headers:{Cookie:'watad_session='+signed}})),null);
 assert.equal(matches('x','xx'),false);assert.equal(matches('x','x'),true);
});
