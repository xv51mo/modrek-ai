import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const url='http://127.0.0.1:3000';
const child=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,HOST:'127.0.0.1',PORT:'3000'},stdio:'inherit'});
let ended=false;
child.on('error',e=>{console.error(e.message);ended=true;process.exitCode=1;});
child.on('exit',code=>{ended=true;process.exitCode=code||0;});
process.on('SIGINT',()=>child.kill());
process.on('SIGTERM',()=>child.kill());
for(let i=0;i<30&&!ended;i++){await delay(500);try{const r=await fetch(url+'/api/status',{signal:AbortSignal.timeout(1500)});if(!r.ok&&r.status!==401)continue;if(ended)break;const open=spawn('explorer.exe',[url],{stdio:'ignore',detached:true});open.on('error',()=>{});open.unref();console.log('Open '+url+' in your browser. Keep this window open.');break;}catch{}}
