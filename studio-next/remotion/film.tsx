import React, {useEffect} from 'react';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import {AbsoluteFill, Audio, Easing, interpolate, useCurrentFrame, useVideoConfig, useDelayRender} from 'remotion';
import {FPS, type MotionScene, type Transition, type CompositionProps} from '../lib/agents/scene-schema';
import {assembleArtwork, type Artwork} from '../lib/agents/assets';
import {motionIn} from '../lib/agents/effectcraft-motion';
import {GeneratedScene} from './generated-scene';
const W='WATAD / STUDIO';
const font='"Cairo","IBM Plex Sans Arabic","Noto Sans Arabic","DejaVu Sans",Arial,sans-serif';
const mono='"DejaVu Sans Mono",monospace';
const ramp=(n:number,a:number,b:number,x:number,y:number)=>interpolate(n,[a,b],[x,y],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.out(Easing.cubic)});
function start(t:number,type:Transition){
  const k=1-ramp(t,0,15,0,1);
  if(type==='whip')return {transform:`translateX(${170*k}px) rotate(${-4*k}deg)`,filter:`blur(${9*k}px)`};
  if(type==='zoom')return {transform:`scale(${1+0.22*k})`,filter:`blur(${7*k}px)`};
  if(type==='glitch')return {transform:`translateX(${(t%2===0?1:-1)*k*52}px)`,clipPath:`inset(${t<8?14*k:0}% 0 0 0)`};
  if(type==='flash')return {transform:`scale(${1+.09*k})`,filter:`brightness(${1+2*k})`};
  if(type==='wipe')return {clipPath:`inset(0 ${76*k}% 0 0 round 8px)`};
  if(type==='shake')return {transform:`translate(${Math.sin(t*3.1)*k*35}px,${Math.cos(t*3)*k*18}px)`};
  return {transform:`translateY(${44*k}px) scale(${1-.06*k})`};
}
function Grain({seed}:{seed:number}){
  let n=seed;
  const rnd=()=>{n=Math.imul(n^(n>>>13),0x5bd1e995)>>>0;return n/4294967296;};
  const bits=Array.from({length:96},(_,i)=><circle key={i} cx={rnd()*640} cy={rnd()*590} r={rnd()*.8+.25} opacity={rnd()*.6+.2}/>);
  return <svg width="100%" height="100%" viewBox="0 0 640 590" preserveAspectRatio="none" style={{position:'absolute',inset:0,pointerEvents:'none',opacity:.28}} fill="#fff">{bits}</svg>;
}
function Graphic({art,t,accent,second}:{art:Artwork;t:number;accent:string;second:string}){
  const drift=Math.sin(t/19+art.seed%17);
  const anchor=`translate(${drift*8} ${Math.sin(t/22)*8})`;
  const ring=(r:number,index:number)=><circle key={r} cx="320" cy="280" r={r} fill="none" stroke={index===0?second:accent} opacity={.2+index*.19} strokeWidth={index===2?2:1}/>;
  const fg=(()=>{
    switch(art.kind){
      case 'orbit': return <g transform={`rotate(${t*.9} 320 280)`}>
        {[110,152,217].map((r,i)=><React.Fragment key={r}>{ring(r,i)}<circle cx={320+r} cy={280} r={i*4+7} fill={i%2?accent:second}/></React.Fragment>)}
        <circle cx="320" cy="280" r="73" fill="url(#body)" opacity=".88"/><path d="M260 310Q305 245 371 239" fill="none" stroke="#fff" opacity=".4" strokeWidth="3"/>
      </g>;
      case 'steps': return <g>{[0,1,2].map(i=>{
        const h=110+i*73+Math.sin(t/15+i)*14;const y=442-h;
        return <g key={i}><rect x={115+145*i} y={y} width="106" height={h} rx="22" fill="url(#body)" opacity={.48+i*.19} stroke={accent} strokeWidth="2"/><circle cx={168+i*145} cy={y+28} r="8" fill={second}/><path d={`M${137+i*145} ${y+58}h62`} stroke="#fff" opacity=".55" strokeWidth="2"/></g>;
      })}<path d="M93 462H555" stroke={accent} strokeDasharray="5 10" opacity=".55"/></g>;
      case 'signal': return <g><rect x="205" y="111" width="230" height="336" rx="44" fill="#131f2d" stroke={accent} strokeWidth="3"/><rect x="221" y="129" width="198" height="299" rx="34" fill="url(#body)" opacity=".42"/><rect x="280" y="149" width="83" height="12" rx="6" fill="#020712"/><path d="M250 331 Q320 276 390 331 M263 310 Q320 266 377 310 M275 289 Q320 254 365 289" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".85"/><circle cx={388+drift*8} cy="205" r={15+drift*4} fill={second}/><circle cx="320" cy="361" r="8" fill={second}/></g>;
      case 'pulse': return <g><path d="M93 299H189 L244 207 L301 364 L371 185 L425 299H551" fill="none" stroke={accent} strokeWidth="22" opacity=".17"/><path d="M93 299H189 L244 207 L301 364 L371 185 L425 299H551" fill="none" stroke={accent} strokeWidth="4" strokeLinejoin="round"/>{[244,301,371].map((x,i)=><circle key={x} cx={x} cy={[207,364,185][i]} r={5+(1+Math.sin(t/9+i))*5} fill={second}/>)}</g>;
      case 'coffee': {
        const cup=<g>
          <path d="M196 257h243v50a122 122 0 0 1-243 0z" fill="url(#body)" opacity=".81" stroke={accent} strokeWidth="3"/>
          <path d="M438 264h28a37 37 0 0 1 0 74h-52" stroke={accent} strokeWidth="9" fill="none"/>
          <path d="M172 429h305" stroke={second} strokeWidth="4" opacity=".7" strokeLinecap="round"/>
          <ellipse cx="318" cy="256" rx="120" ry="32" fill={second} stroke={accent} strokeWidth="3"/>
          <ellipse cx="318" cy="260" rx="103" ry="18" fill="#332135" opacity=".84"/>
          <path d="M275 262q34-20 62-4q-29-9-48 9m17-2q31-22 56-5" stroke={second} strokeWidth="3" fill="none" strokeLinecap="round"/>
        </g>;
        const steam=[260,320,380].map((x,i)=><path key={x} d={`M${x} ${207+Math.sin(t/15+i)*5} q${16+drift*10} -24 0 -45 q-22 -28 3 -45`} stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" opacity={.38+.28*Math.sin(t/14+i)**2}/>);
        if(art.variant===1) return <g transform={`rotate(${drift*6} 320 280)`}>{[[240,213,-25],[400,236,28],[309,365,47]].map(([x,y,a],i)=><g key={x} transform={`rotate(${a} ${x} ${y})`}><ellipse cx={x} cy={y} rx="48" ry="68" fill="url(#body)" opacity={.62+i*.13} stroke={accent} strokeWidth="2"/><path d={`M${x-4} ${y-42}q-19 25 4 44t3 42`} stroke={second} strokeWidth="4" fill="none" opacity=".8" strokeLinecap="round"/></g>)}</g>;
        if(art.variant===2)return <g>{cup}{steam}</g>;
        return <g>{cup}<path d={`M132 ${130+drift*6} q79 -22 105 47 l-37 16 q-29 -35 -70 -13z`} fill="url(#body)" stroke={accent} strokeWidth="3"/><path d={`M205 ${192+drift*6} q52 18 98 59`} fill="none" stroke={second} strokeWidth="6" strokeLinecap="round"/><ellipse cx="303" cy="251" rx={12+5*Math.abs(drift)} ry="3" fill="none" stroke={second} strokeWidth="2"/></g>;
      }
      case 'moon':return <g>
        <circle cx="320" cy="275" r="126" fill="url(#body)" opacity=".91"/>
        <circle cx={366+drift*6} cy="242" r="119" fill="#0c1021"/>
        {[[-28,111,5],[66,95,4],[-64,42,8],[101,-58,3]].map(([x,y,r])=><circle key={x} cx={320+x} cy={275+y} r={r} fill={second} opacity=".47"/>)}
        <path d="M92 400 Q322 303 565 399" fill="none" stroke={accent} strokeDasharray="7 10" opacity=".54" strokeWidth="2"/>
      </g>;
      case 'constellation':return <g>
        <path d="M104 419 Q182 364 255 420 T414 410 T554 420" fill="#122239" opacity=".95" stroke={accent} strokeWidth="2"/>
        <path d="M140 263 L206 169 L275 256 L355 198 L443 137 L504 248" fill="none" stroke={accent} strokeWidth="3" strokeDasharray="4 9"/>
        {[[140,263],[206,169],[275,256],[355,198],[443,137],[504,248]].map(([x,y],i)=><circle key={x} cx={x} cy={y} r={7+(Math.sin(t/13+i)+1)*3} fill={i%2?accent:second}/>)}
      </g>;
      case 'paper': return <g><rect x="180" y="109" width="280" height="344" rx="18" fill="#0a1525" stroke={accent} strokeWidth="4"/><path d="M223 162h184 M223 200h148 M223 301h186 M223 344h139 M223 388h170" stroke={second} opacity=".51" strokeWidth="5" strokeLinecap="round"/><rect x={210+drift*6} y="233" width="210" height="40" rx="11" fill={accent} opacity=".34"/><path d="M230 252h131" stroke={accent} strokeWidth="7" strokeLinecap="round"/></g>;
      case 'grid': return <g>{Array.from({length:15},(_,i)=><rect key={i} x={95+91*(i%5)} y={138+97*Math.floor(i/5)} width="74" height="78" rx="14" fill={i%4===0?'url(#body)':'#111b2e'} stroke={i%4===0?accent:second} opacity={.52+(Math.sin(i+t/20)+1)*.2}/>)}</g>;
      default: return <g transform={`rotate(${t*.31} 320 280)`}><path d="M320 82L345 217L476 146L401 248L535 280L401 313L476 416L345 343L320 482L294 343L163 416L238 313L104 280L238 248L163 146L294 217Z" fill="url(#body)" stroke={accent} strokeWidth="2"/><circle cx="320" cy="280" r="43" fill="#ecfbf8" opacity=".78"/></g>;
    }
  })();
  return <svg viewBox="0 0 640 560" style={{width:'100%',height:'100%',overflow:'visible'}}>
    <defs><linearGradient id="body" x1="0%" x2="85%" y1="4%" y2="100%"><stop stopColor={accent}/><stop offset=".54" stopColor={second}/><stop offset="1" stopColor="#0a1432"/></linearGradient><radialGradient id="Aura"><stop stopColor={accent} stopOpacity=".24"/><stop offset="1" stopColor={accent} stopOpacity="0"/></radialGradient></defs>
    <circle cx="320" cy="280" r="263" fill="url(#Aura)"/>
    <g transform={`translate(0 ${-drift*9})`}>{[103,156,220,250].map(ring)}
      <path d="M73 280H566M320 33V527" stroke={accent} strokeDasharray="2 8" opacity=".34"/>
      <path d="M105 215v-74h74m281 0h74v74M105 350v74h74m281 0h74v-74" stroke={accent} strokeWidth="2" fill="none" opacity=".63"/>
      {[0,1,2,3].map(i=><circle key={i} cx={138+115*i} cy={485+Math.sin(t/11+i)*9} r="3" fill={second} opacity={.35+.11*i}/>)}
    </g>
    <g transform={anchor}>{fg}</g>
  </svg>;
}
const unify=(v:number)=>Math.round(v);
function SceneView({scene,art,t,p}:{scene:MotionScene;art:Artwork;t:number;p:CompositionProps;}){
  const {width,height}=useVideoConfig();const portrait=height>width;
  const [base,accent,second]=p.palette;
  const ar=p.locale==='ar';
  const sec=t/FPS, f=scene.frames;
  const active=scene.captions.find(c=>t>=c.start&&t<c.end) ?? (t<5?scene.captions[0]:scene.captions.at(-1));
  const visualFrame=t+Math.sin(t/8)*2;
  const hit=active?.words.some(w=>w.hit&&t>=w.start&&t<=w.start+5);
  const zoom=1.006+.018*Math.sin(t/31)+(hit?.035:0)+.013*Math.exp(-(t%19)/4);
  const titleSize=portrait?(scene.title.length>32?66:90):(scene.title.length>30?66:80);
  const titlePos=portrait?{left:86,right:86,top:291}:{left:107,right:'53%',top:310};
  const plate=portrait?{left:117,right:117,top:590,height:740}:{left:'48%',right:70,top:197,height:620};
  const craft=motionIn(t,FPS,f,height);
  const sweeping=scene.transition==='wipe';
  const incoming=scene.role==='hook'?start(t,'push'):sweeping?{}:start(t,scene.transition);
  const typeEffect=scene.transition==='glitch'&&t<9;
  return <AbsoluteFill style={{background:base,color:'#f2f7fc',fontFamily:font,overflow:'hidden'}}>
    <AbsoluteFill style={{background:`radial-gradient(ellipse at ${50+10*Math.sin(sec)}% ${46+9*Math.cos(sec*.7)}%, ${accent}28, transparent 60%),radial-gradient(ellipse at 0% 100%, ${second}18, transparent 53%)`}}/>
    <AbsoluteFill style={{backgroundImage:`linear-gradient(${accent}0d 1px,transparent 1px),linear-gradient(90deg,${accent}0d 1px,transparent 1px)`,backgroundSize:'55px 55px',backgroundPosition:`${t*.36}px ${t*.22}px`,maskImage:'linear-gradient(180deg,transparent,#000 40%,#000 88%,transparent)'}}/>
    <Grain seed={art.seed}/>
    <div style={{position:'absolute',top:portrait?103:77,left:85,right:85,display:'flex',justifyContent:'space-between',alignItems:'center',fontFamily:mono,fontSize:portrait?21:23,letterSpacing:4,color:'#d3e4ee'}}>
      <span style={{display:'flex',alignItems:'center',gap:16}}><span style={{background:accent,width:17,height:17,display:'inline-block',transform:'rotate(-12deg)',borderRadius:5}}/>{W}</span>
      <span>{art.index} / {String(p.scenes.length).padStart(2,'0')}</span>
    </div>
    <AbsoluteFill style={{...incoming,...(p.demo?{filter:undefined}:{}),opacity:scene.role==='hook'?craft.fade:ramp(t,0,8,.56,1)}}>
      <div style={{position:'absolute',...titlePos,transform:`translateY(${craft.titleOffset}px)`,textAlign:ar?'right':'left'}} dir={ar?'rtl':'ltr'}>
        <div style={{fontSize:portrait?26:23,color:accent,fontWeight:800,letterSpacing:ar?0:4,marginBottom:14}}>{ar?({hook:'البداية',explain:'الفكرة',example:'التطبيق',payoff:'الخلاصة'}[scene.role]):scene.role.toUpperCase()}</div>
        <div style={{fontSize:titleSize,fontWeight:800,lineHeight:1.16,textWrap:'balance',overflowWrap:'anywhere',opacity:.3+.7*craft.rise}}>{scene.title}</div>
        <div style={{width:124+42*Math.sin(sec*1.1),height:5,marginTop:23,borderRadius:6,background:`linear-gradient(90deg,${second},${accent})`}}/>
      </div>
      <div style={{position:'absolute',...plate,display:'grid',placeItems:'center',padding:'29px 40px',borderRadius:38,border:`2px solid ${accent}50`,background:`linear-gradient(145deg,${accent}0a,#06101f80)`,transform:`translateY(${unify(Math.sin(t/23)*8)}px) scale(${zoom})`,boxShadow:p.demo?`0 8px 17px ${base}`:`0 28px 95px ${base}, inset 0 0 50px ${accent}14`}}>
        <div style={{position:'absolute',inset:19,borderRadius:30,border:`1px dashed ${accent}26`}}/>
        <div style={{position:'absolute',top:36,left:44,fontSize:21,color:accent,letterSpacing:ar?0:3}}>{art.label}</div>
        <div style={{width:'86%',height:'89%',maskImage:sweeping?craft.artworkMask:undefined,filter:p.demo?undefined:`drop-shadow(0 2px 22px ${accent}27)`}}><Graphic art={art} t={visualFrame} accent={accent} second={second}/></div>
        <div style={{position:'absolute',bottom:37,right:44,fontFamily:mono,fontSize:16,color:'#c9dae5',letterSpacing:3}}>0{art.seed%8+1} / {String(Math.min(99,Math.floor(t/f*100))).padStart(2,'0')}</div>
      </div>
    </AbsoluteFill>
    {typeEffect&&<div style={{position:'absolute',left:0,top:height*.42,width:'100%',height:12,background:accent,opacity:.5*(1-t/9)}}/>}
    {active&&<div dir={ar?'rtl':'ltr'} style={{position:'absolute',left:portrait?95:135,right:portrait?95:135,bottom:portrait?279:114,minHeight:104,display:'flex',alignItems:'center',justifyContent:'center',gap:portrait?18:23,padding:'12px 26px',borderRadius:28,background:'#06101ede',border:`1px solid ${accent}39`,fontSize:Math.min(portrait?52:46,(portrait?800:1540)/Math.max(8,(active.words.map(w=>w.text).join(' ').length)*.72)),fontWeight:750,whiteSpace:'nowrap'}}>
      {active.words.map(w=>{
        const on=t>=w.start&&t<w.end;
        const pulse=on?1+.11*Math.exp(-Math.max(0,t-w.start)/4):1;
        return <bdi key={w.start} style={{display:'inline-block',transform:`scale(${pulse}) translateY(${on?-2:0}px)`,color:on?accent:w.hit?second:'#e2edf7',opacity:t<w.start?.56:1,background:on?`${accent}15`:'transparent',borderRadius:9,padding:on?'0 5px':0,textShadow:on?`0 0 25px ${accent}44`:undefined}}>{w.text}</bdi>;
      })}
    </div>}
    <div style={{position:'absolute',bottom:portrait?139:53,left:87,right:87,display:'flex',gap:8}}>
      {p.scenes.map((s,i)=><div key={i} style={{flex:1,height:4,background:`linear-gradient(90deg,${accent} ${s===scene?100*t/f:art.index>String(i+1).padStart(2,'0')?100:0}%,${accent}39 0%)`,borderRadius:4}}/>)}
    </div>
  </AbsoluteFill>;
}

export function StudioFilm(p:CompositionProps) {
  const frame=useCurrentFrame();let left=frame;let index=0;
  const {delayRender,continueRender,cancelRender}=useDelayRender();
  useEffect(()=>{
    const h=delayRender('Waiting for Cairo Arabic/Latin font shaping');
    Promise.all([document.fonts.load('700 54px Cairo','العراق Studio'),document.fonts.load('800 80px Cairo','العراق Studio'),document.fonts.ready]).then(()=>continueRender(h),e=>cancelRender(e));
  },[delayRender,continueRender,cancelRender]);
  while(index<p.scenes.length-1&&left>=p.scenes[index].frames){left-=p.scenes[index].frames;index++;}
  const generated=p.sceneArt?.[index];
  const art=generated?null:assembleArtwork(p)[index];
  return <>{generated?<GeneratedScene design={generated} scene={p.scenes[index]} t={left} props={p} index={index}/>:art&&<SceneView scene={p.scenes[index]} art={art} t={left} p={p}/>} {p.audioUrl&&<Audio src={p.audioUrl}/>}</>;
}
