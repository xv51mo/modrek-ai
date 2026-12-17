'use client';
import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import dynamic from 'next/dynamic';
const LivePreview=dynamic(()=>import('./live-preview'),{ssr:false});

type Language='ar'|'en';
type StudioMode='demo'|'local'|'live';
type Format='vertical'|'landscape';
type Stage='queued'|'script'|'scenes'|'motion'|'audio'|'captions'|'render'|'ready'|'failed';
type Job={id:string;idea:string;status:'queued'|'running'|'ready'|'failed';stage:Stage;progress:number;format:Format;mode:StudioMode;videoUrl?:string;previewUrl?:string;demoNarration?:boolean;error?:string};
type Entry={idea:string;id:string};
const stages:Stage[]=['script','scenes','motion','audio','captions','render'];
const strings={
 ar:{studio:'استوديو الإنتاج',director:'المخرج الذكي',tab:'مساحة العمل',new:'مشروع جديد',key:'اضغط Enter للإرسال',preview:'المعاينة',export:'تنزيل MP4',empty:'فكرتك تصير فيديو',intro:'اكتب فكرة قصيرة. وتد يكتب السكربت، يصمّم المشاهد، ويمنتجها إلك تلقائياً.',placeholder:'مثلاً: فيديو عن القهوة العراقية…',revise:'اطلب تعديلاً… مثلاً: خلّه أسرع',samples:['قهوة عراقية ببداية سينمائية','اشرح ليش السماء زرقاء','إعلان لمقهى خيالي ببغداد'],incoming:'وصلت الفكرة',revised:'استلمت التعديل',generating:'الإنتاج شغّال',waiting:'بانتظار بدء الإنتاج',view:'فيديوك يظهر هنا',viewDetail:'ما تحتاج ترتّب تايملاين أو تختار مؤثرات.',done:'الفيديو جاهز للمعاينة',retry:'حاول مجدداً',failed:'توقّف الإنتاج',demo:'وضع تجريبي',local:'ذكاء محلي · صوت آلي',live:'إنتاج بالذكاء الاصطناعي',format:'مقاس الفيديو',reels:'ريلز',youtube:'يوتيوب',connect:'تعذّر الاتصال. تحقّق من اتصالك وحاول مجدداً.',stages:['كتابة السكربت','تصميم المشاهد','تصميم الحركة والانتقالات','تجهيز الصوت والمؤثرات','مزامنة النصوص','رندر الفيديو'],label:'أرسل فكرتك',viewing:'تراجع النسخة',login:'دخول الاستوديو',pass:'رمز الدخول',noVoice:'في هذا العرض التجريبي تسمع الموسيقى والمؤثرات فقط.',consent:'أوافق على إرسال الفكرة ونص السرد إلى Google Gemini لإنشاء السكربت والصوت. لا تكتب معلومات شخصية أو سرية.'},
 en:{studio:'Production studio',director:'AI Director',tab:'Workspace',new:'New project',key:'Press Enter to send',preview:'Preview',export:'Download MP4',empty:'An idea becomes a film',intro:'Type a short idea. Watad writes, designs and edits the full video for you.',placeholder:'Try: A cinematic reel about Iraqi coffee…',revise:'Ask for a tweak… e.g. make it faster',samples:['A cinematic reel about Iraqi coffee','Explain why the sky is blue','A spot for a fictional Baghdad café'],incoming:'Idea received',revised:'Revision received',generating:'Production in progress',waiting:'Waiting for production to start',view:'Your video appears here',viewDetail:'No timeline, effect picker or manual editing.',done:'Your video is ready',retry:'Try again',failed:'Production stopped',demo:'Demo mode',local:'Local AI · synthetic voice',live:'AI production',format:'Video format',reels:'Reels',youtube:'YouTube',connect:'Could not connect. Check your connection and try again.',stages:['Writing script','Designing scenes','Designing motion and transitions','Preparing voice and sound','Syncing captions','Rendering video'],label:'Send your idea',viewing:'Reviewing version',login:'Studio sign-in',pass:'Access code',noVoice:'This demo includes music and effects only.',consent:'I agree to send the idea and narration text to Google Gemini to generate the script and voice. Do not include personal or confidential information.'},
};
const STORAGE='watad-next-v1';
function Sigil({size=34}:{size?:number}){return <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M32 5 57 19v26L32 59 7 45V19L32 5Z" stroke="currentColor" strokeWidth="3"/><path d="m15 23 9 19 8-14 8 14 9-19" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></svg>;}
function Arrow(){return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>;}
export default function Studio(){
 const [lang,setLang]=useState<Language>('ar'),[format,setFormat]=useState<Format>('vertical');
 const [history,setHistory]=useState<Entry[]>([]),[jobs,setJobs]=useState<Record<string,Job>>({}),[selected,setSelected]=useState<string>(),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[alert,setAlert]=useState(''),[restored,setRestored]=useState(false),[needsLogin,setNeedsLogin]=useState(false),[code,setCode]=useState('');
 const [consent,setConsent]=useState(false);
 const [serviceMode,setServiceMode]=useState<StudioMode>();
 const scroll=useRef<HTMLDivElement>(null);
 const copy=strings[lang]; const current=selected?jobs[selected]:undefined;
 const visibleMode=current?.mode??serviceMode;
 const newest=history.at(-1); const lastReady=[...history].reverse().find(e=>jobs[e.id]?.status==='ready');
 const displayed=current?.status==='ready'?current:lastReady?jobs[lastReady.id]:undefined;
 const pending=history.some(e=>!jobs[e.id]||jobs[e.id]?.status==='queued'||jobs[e.id]?.status==='running');
 const ids=history.map(e=>e.id).join(',');
 useEffect(()=>{try{const s=JSON.parse(localStorage.getItem(STORAGE)||'{}');if(s.geminiConsent===true)setConsent(true);if(s.lang==='ar'||s.lang==='en')setLang(s.lang);if(s.format==='vertical'||s.format==='landscape')setFormat(s.format);if(Array.isArray(s.history)){const h=s.history.filter((x:Entry)=>typeof x?.idea==='string'&&/^[a-zA-Z0-9-]{20,70}$/.test(x?.id)).slice(-30);setHistory(h);setSelected(h.at(-1)?.id);}}catch{}setRestored(true);},[]);
 useEffect(()=>{if(restored){try{localStorage.setItem(STORAGE,JSON.stringify({lang,format,history,geminiConsent:consent}));}catch{}}document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';},[restored,lang,format,history,consent]);
 useEffect(()=>{fetch('/api/session',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(x=>{if(x?.authRequired&&!x.authenticated)setNeedsLogin(true);if(x?.mode==='demo'||x?.mode==='live'||x?.mode==='local')setServiceMode(x.mode);}).catch(()=>{});},[]);
 useEffect(()=>{if(!ids||needsLogin)return;let cancelled=false;const done=new Set<string>();
 const update=async()=>{await Promise.all(ids.split(',').filter(id=>!done.has(id)).map(async id=>{try{const r=await fetch('/api/jobs/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(10000)});if(cancelled)return;if(r.status===401){setNeedsLogin(true);return;}if(r.status===404){done.add(id);setJobs(old=>({...old,[id]:{id,idea:'',format:'vertical',status:'failed',stage:'failed',progress:0,mode:'demo',error:lang==='ar'?'هذا المشروع لم يعد محفوظاً على الخادم.':'This project is no longer stored on the server.'}}));return;}if(!r.ok)return;const j:Job=await r.json();if(cancelled)return;if(j.id!==id)return;setJobs(old=>({...old,[id]:j}));if(j.status==='ready'||j.status==='failed')done.add(id);}catch{}}));};void update();const timer=setInterval(()=>void update(),1200);return()=>{cancelled=true;clearInterval(timer);};},[ids,needsLogin,lang]);
 useEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[history,busy]);
 async function submit(idea:string,requested=format){
  const value=idea.trim();if(!value||busy||pending||needsLogin||(serviceMode==='live'&&!consent))return;
  setBusy(true);setAlert('');setDraft('');
  try{const r=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idea:value,format:requested,locale:lang,parentId:current?.status==='ready'?current.id:lastReady?.id,providerConsent:consent}),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok){if(r.status===401)setNeedsLogin(true);throw Error(j.error||copy.connect);}if(!j.id)throw Error(copy.connect);setJobs(old=>({...old,[j.id]:j}));setFormat(j.format);setHistory(old=>[...old,{idea:value,id:j.id}].slice(-30));setSelected(j.id);}
  catch(e){setDraft(value);setAlert(e instanceof Error&&e.name==='Error'?e.message:copy.connect);}
  finally{setBusy(false);}
 }
 async function login(e:FormEvent){e.preventDefault();setAlert('');try{const r=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});if(!r.ok){const x=await r.json();throw Error(x.error);}setCode('');setNeedsLogin(false);}catch(e){setAlert(e instanceof Error?e.message:copy.connect);}}
 function reset(){if(pending||busy)return;setHistory([]);setJobs({});setSelected(undefined);setDraft('');setAlert('');}
 function selectFormat(f:Format){setFormat(f);if(current?.status==='ready'&&current.format!==f){void submit(f==='vertical'?'9:16':'16:9',f);}}
 const stageIndex=current?stages.indexOf(current.stage):-1;
 const progress=Math.max(0,Math.min(100,current?.progress??0));
 const editingPreview=current?.status==='running'&&current?.previewUrl?current:undefined;
 const panelFormat=editingPreview?.format??displayed?.format??format;
 return <main className="studio" dir={lang==='ar'?'rtl':'ltr'}>
  <header className="topbar">
   <div className="brand"><div className="brand-icon"><Sigil/></div><div><b dir="ltr">WATAD<span> / </span>TECH</b><small>{copy.studio}</small></div></div>
   <div className="heading-tab"><span></span>{copy.tab}</div>
   <div className="top-actions">
    {visibleMode&&<span className="mode"><i/>{copy[visibleMode]}</span>}
    <button type="button" className="utility lang" onClick={()=>setLang(lang==='ar'?'en':'ar')} aria-label={lang==='ar'?'Switch to English':'التبديل إلى العربية'}>{lang==='ar'?'EN':'عربي'}</button>
    <button type="button" className="utility new" onClick={reset} disabled={!history.length||pending||busy}><span>＋</span> {copy.new}</button>
   </div>
  </header>
  <div className="workroom">
   <section className="conversation pane" aria-label={copy.director}>
    <header className="pane-header"><div className="channel"><span className="channel-icon">✦</span><div><h1>{copy.director}</h1><small dir="ltr">WATAD INTELLIGENCE</small></div></div><small className="mono" dir="ltr">01 / CHAT</small></header>
    <div className="messages" ref={scroll}>
     {!history.length&&<div className="intro"><div className="intro-sigil"><Sigil size={62}/></div><p className="eyebrow" dir="ltr">IDEA → FILM</p><h2>{copy.empty}</h2><p className="lede">{copy.intro}</p>
      <div className="sample-list">{copy.samples.map(s=><button type="button" key={s} disabled={busy||needsLogin||(serviceMode==='live'&&!consent)} onClick={()=>void submit(s)}><span>✦</span> {s}<span className="sample-arr">↗</span></button>)}</div></div>}
     {history.map((e,k)=>{const j=jobs[e.id];return <div className="exchange" key={e.id}>
      <div className="bubble user-bubble" dir="auto">{e.idea}</div>
      <button type="button" className={'bubble director-bubble '+(e.id===selected?'chosen':'')} onClick={()=>setSelected(e.id)} aria-pressed={e.id===selected}>
       <span className="mini-sigil">✦</span><span><b>{j?.status==='ready'?copy.done:j?.status==='failed'?copy.failed:k===0?copy.incoming:copy.revised}</b><small dir="auto">{j?.error||(j?.status==='ready'?copy[j.mode]:j?.status==='running'?copy.generating:copy.waiting)}</small></span><span className="version" dir="ltr">{String(k+1).padStart(2,'0')}</span>
      </button>
     </div>;})}
    </div>
    <div className="compose">
     {alert&&<p role="alert" className="error">{alert}</p>}
     {!needsLogin&&serviceMode==='live'&&<label className="consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} /> {copy.consent}</label>}
     {needsLogin?<form onSubmit={login} className="composer"><input autoComplete="current-password" type="password" value={code} placeholder={copy.pass} aria-label={copy.pass} onChange={e=>setCode(e.target.value)}/><button type="submit" className="send" disabled={!code} aria-label={copy.login}><Arrow/></button></form>:
      <form className="composer" onSubmit={e=>{e.preventDefault();void submit(draft);}}>
       <textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={240} rows={2} dir="auto" aria-label={copy.label} placeholder={history.length?copy.revise:copy.placeholder} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void submit(draft);}}}/>
       <button className="send" type="submit" disabled={!draft.trim()||busy||pending||(serviceMode==='live'&&!consent)} aria-label={copy.label}><Arrow/></button>
      </form>}
     <small className="send-hint">{copy.key}</small>
    </div>
   </section>
   <section className="preview pane" aria-label={copy.preview}>
    <header className="pane-header"><div className="channel"><span className="channel-icon play-icon">▷</span><div><h2>{copy.preview}</h2><small dir="ltr">CLOUD RENDER</small></div></div><small className="mono" dir="ltr">02 / SCREEN</small></header>
    <div className="preview-controls"><div className="segments" aria-label={copy.format}>{(['vertical','landscape'] as const).map(f=><button type="button" key={f} aria-pressed={format===f} disabled={busy||pending||needsLogin} onClick={()=>selectFormat(f)}><span>{f==='vertical'?copy.reels:copy.youtube}</span><small dir="ltr">{f==='vertical'?'9:16':'16:9'}</small></button>)}</div>
    {current?.status==='ready'&&current.videoUrl?<a className="export" download="WATAD.mp4" href={current.videoUrl}>↓ {copy.export}</a>:<button type="button" className="export" disabled>↓ {copy.export}</button>}</div>
    <div className="screen">
     <div className={'player '+panelFormat}>
      {editingPreview?.previewUrl?<LivePreview key={editingPreview.id} url={editingPreview.previewUrl} format={editingPreview.format} locale={lang}/>:displayed?.videoUrl?<video key={displayed.id} src={displayed.videoUrl} controls playsInline preload="metadata" aria-label={copy.preview}/>:<div className="viewfinder"><div className="crosshair">+</div><div className="wait-logo"><Sigil size={52}/></div><b>{current?.status==='running'?copy.generating:copy.view}</b><small>{current?.status==='running'?progress+'%':copy.viewDetail}</small></div>}
     </div>
    </div>
    <footer className="timeline">
     <div className="stat" aria-live="polite"><b>{current?.status==='ready'?copy.done:current?.status==='failed'?copy.failed:stageIndex>=0?copy.stages[stageIndex]:copy.waiting}</b><span className="mono" dir="ltr">{progress}%</span></div>
     {current?.mode==='demo'&&current.demoNarration===false&&<small className="demo-note">{copy.noVoice}</small>}
     <progress aria-label={copy.generating} value={progress} max={100}/>
     <ol>{stages.map((s,i)=><li key={s} data-active={current?.stage===s} data-done={current?.status==='ready'||(stageIndex>=0&&i<stageIndex)}><span>{String(i+1).padStart(2,'0')}</span>{copy.stages[i]}</li>)}</ol>
    </footer>
   </section>
  </div>
 </main>;
}
