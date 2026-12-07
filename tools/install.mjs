import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const list=JSON.parse(readFileSync(join(root,'tools/catalog.json'),'utf8'));
const base=join(root,'.modrek-tools');
const groups=['media','voice','agents','cli'];
const args=process.argv.slice(2), key=args[0];
if(!key||key==='list'){for(const t of list)console.log(t.id.padEnd(20),t.mode.padEnd(8),t.note);process.exit(0);}
const selected=list.filter(t=>t.id===key||t.group===key||key==='all'||key==='light'&&['open-edit','remotion','piper','langgraph','openai-agents','codex','gemini'].includes(t.id));
if(!selected.length){console.error('Unknown tool/group');process.exit(1);}
if(!args.includes('--confirm')){console.log('Plan (no changes):',selected.map(t=>t.id+' ('+t.mode+')').join(', '));console.log('Add --confirm to install. Downloads and Codespaces time may incur charges.');process.exit(0);}
mkdirSync(base,{recursive:true});
const receiptPath=join(base,'receipts.json');let receipts={};try{receipts=JSON.parse(readFileSync(receiptPath,'utf8'));}catch{}
const record=(id,status,extra={})=>{receipts[id]={status,at:new Date().toISOString(),...extra};writeFileSync(receiptPath,JSON.stringify(receipts,null,2));};
const cleanEnv={PATH:process.env.PATH,HOME:process.env.HOME,LANG:process.env.LANG||'C.UTF-8',CI:'true',GIT_TERMINAL_PROMPT:'0',npm_config_fund:'false',npm_config_audit:'false'};
function run(cmd,args,cwd=root){const r=spawnSync(cmd,args,{cwd,env:cleanEnv,stdio:'inherit',timeout:20*60*1000});if(r.status!==0)throw Error(cmd+' failed ('+(r.error?.message||r.status)+')');}
let failures=0;
for(const t of selected){const dir=join(base,t.id);try{
  if(t.mode==='api'||t.mode==='manual'){console.log(t.name+': manual provider setup required: '+t.url);continue;}
  if(t.mode==='source'){if(!existsSync(join(dir,'.git'))){if(existsSync(dir))throw Error('Existing target is not a git checkout');run('git',['clone','--depth','1','--single-branch',t.url+'.git',dir]);}const r=spawnSync('git',['-C',dir,'rev-parse','HEAD'],{encoding:'utf8',env:cleanEnv});record(t.id,'source-ready',{revision:r.stdout?.trim()||null});console.log('Source downloaded only; read upstream instructions before building.');continue;}
  if(t.mode==='worker'){run('bash',['workers/build.sh','openhands']);record(t.id,'image-built');continue;}
  mkdirSync(dir,{recursive:true});
  if(t.mode==='npm'){run('npm',['install','--prefix',dir,'--no-audit','--no-fund',...t.packages]);if(!existsSync(join(dir,'node_modules','.bin',t.check))&&t.id!=='open-edit')throw Error('Expected executable missing');record(t.id,'package-installed',{check:t.check});continue;}
  if(t.mode==='pip'){const v=join(dir,'venv');if(!existsSync(join(v,'bin','python')))run('python3',['-m','venv',v]);run(join(v,'bin','python'),['-m','pip','install','--disable-pip-version-check',...t.packages]);run(join(v,'bin','python'),['-c','import importlib.util,sys;sys.exit(0 if importlib.util.find_spec(sys.argv[1]) else 1)',t.check]);record(t.id,'package-installed',{check:t.check});continue;}
}catch(e){failures++;record(t.id,'failed',{error:String(e.message).slice(0,300)});console.error(t.id+': '+e.message);}}
console.log('Finished; failures:',failures,'— package/source status is not proof of a working AI integration.');process.exitCode=failures?1:0;
