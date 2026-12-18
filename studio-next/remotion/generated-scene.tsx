import React from 'react';
import {AbsoluteFill,useVideoConfig} from 'remotion';
import {motionIn} from '../lib/agents/effectcraft-motion';
import {generatedEntrance} from '../lib/agents/generated-entrance';
import {type SceneArt} from '../lib/agents/generated-art';
import {type CompositionProps,type MotionScene} from '../lib/agents/scene-schema';

const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const eased=(x:number)=>{const t=clamp(x);return t*t*(3-2*t);};
const titleFont='"Cairo","Noto Sans Arabic","DejaVu Sans",Arial,sans-serif';

export function GeneratedScene({design,scene,t,props,index}:{design:SceneArt;scene:MotionScene;t:number;props:CompositionProps;index:number}){
 const {width,height,fps}=useVideoConfig();
 const tall=height>width;const arabic=props.locale==='ar';
 const [ink,accent,light]=props.palette;
 const q=t/Math.max(1,scene.frames-1);
 const entrance=generatedEntrance(scene.transition,t,fps,scene.frames,tall,arabic);
 const layout=scene.role==='hook'?'opening':scene.role==='payoff'?'payoff':'detail';
 const large=tall?78:98;
 const bottom=layout==='payoff';
 const caption=scene.captions.find(c=>t>=c.start&&t<c.end);
 const act=motionIn(t,fps,scene.frames,height);
 const palette={ink,accent,light,paper:'#f7f4ee',muted:layout==='detail'?'#bac7dd':'#a6a8c1'};
 const artX=design.camera==='glide'?-26+44*eased(q):design.camera==='orbit'?Math.sin(q*2.2)*16:0;
 const artY=design.camera==='rise'?42-66*eased(q):0;
 const zoom=design.camera==='close'?1.01+.16*eased(q):1+.09*eased(q);
 const reverse=layout==='detail'&&!tall;
 const titlePosition=tall?{left:84,right:84,...(bottom?{top:1240}:{top:236})}:{width:'44%',...(reverse?{right:92}:{left:92}),top:239};
 const artPosition=tall?{left:28,right:28,top:bottom?259:510,bottom:bottom?587:282}:reverse?{left:12,width:'53%',top:145,bottom:151}:{right:12,width:'54%',top:148,bottom:148};
 const artwork=(part:string)=><svg viewBox="0 0 800 720" preserveAspectRatio="xMidYMid meet" width="100%" height="100%" style={{overflow:'visible'}}>
    <defs><linearGradient id={`paint${index}-${part}`} x2="95%" y2="100%"><stop stopColor={light}/><stop offset=".92" stopColor={accent}/></linearGradient></defs>
    {(['back','subject','detail'] as const).map((depth,di)=><g key={depth} transform={`translate(${(q-.46)*(di-1)*27},${Math.sin(q*1.92)*(di-1)*-14})`} opacity={.54+.46*eased((t-di*2)/(fps*.5))}>
     {design.layers.filter(v=>v.depth===depth).map((v,i)=>{
       const color=v.paint==='accent'?`url(#paint${index}-${part})`:palette[v.paint];
       return <path key={i} d={v.d} opacity={v.opacity} fill={v.mode==='fill'?color:'none'} stroke={v.mode==='line'?color:undefined} strokeWidth={v.mode==='line'?5:undefined} strokeLinecap="round" strokeLinejoin="round"/>;
     })}
    </g>)}
   </svg>;
 return <AbsoluteFill style={{background:'#eeeaf0',color:ink,fontFamily:titleFont,overflow:'hidden'}}>
  <AbsoluteFill style={{background:layout==='opening'?`radial-gradient(ellipse at 66% 39%, #fff 0%, #f5eef5 43%, ${light}66 100%)`:layout==='detail'?`linear-gradient(120deg, #f9fbfb, ${accent}42 100%)`:`radial-gradient(ellipse at 30% 26%, #fff, #e7edfa 53%, ${accent}55 100%)`}}/>
  <div style={{position:'absolute',top:tall?120:74,left:85,right:85,display:'flex',alignItems:'center',gap:20,fontSize:25,fontWeight:800,opacity:.77}}>
   <span style={{width:52,height:5,borderRadius:8,background:ink}}/>
   <span>WATAD / STUDIO</span>
   <span style={{marginLeft:'auto',fontVariantNumeric:'tabular-nums'}}>{String(index+1).padStart(2,'0')}</span>
  </div>
  <div style={{position:'absolute',...artPosition,opacity:entrance.opacity,
    maskImage:scene.transition==='wipe'?act.artworkMask:undefined,
    transform:`translate(${artX+entrance.x}px,${artY+entrance.y}px) rotate(${entrance.roll}deg) scale(${zoom*entrance.scale})`,
    filter:entrance.blur>.1?`blur(${entrance.blur}px)`:entrance.exposure>1.002?`brightness(${entrance.exposure})`:undefined}}>
   {artwork('base')}
   {entrance.slices.map((slice,i)=><div key={i} style={{position:'absolute',inset:0,opacity:slice.opacity,
     clipPath:`inset(${slice.top}% 0 ${slice.bottom}% 0)`,transform:`translateX(${slice.dx}px)`,pointerEvents:'none'}}>
     {artwork(String(i))}
   </div>)}
  </div>
  <div dir={arabic?'rtl':'ltr'} style={{position:'absolute',...titlePosition,transform:`translateY(${act.titleOffset}px)`,opacity:.24+.76*act.rise,textAlign:arabic?'right':'left'}}>
    <div style={{fontSize:tall?29:25,fontWeight:800,opacity:.7,marginBottom:8}}>{layout==='opening'?props.title:layout==='detail'?(arabic?'التفاصيل':'DETAIL'):(arabic?'النتيجة':'RESULT')}</div>
    <div style={{fontSize:scene.title.length>29?large*.74:large,lineHeight:1.13,fontWeight:800,textWrap:'balance',overflowWrap:'anywhere'}}>{scene.title}</div>
  </div>
  {caption&&<div dir={arabic?'rtl':'ltr'} style={{position:'absolute',bottom:tall?178:70,left:tall?82:136,right:tall?82:136,textAlign:'center',fontSize:tall?46:42,lineHeight:1.2,fontWeight:800,padding:'13px 25px',borderRadius:20,background:ink,color:'#fff'}}>
    {caption.words.map(w=><React.Fragment key={w.start}><bdi style={{color:t>=w.start&&t<w.end?light:undefined}}>{w.text}</bdi>{' '}</React.Fragment>)}
  </div>}
 </AbsoluteFill>;
}
