'use client';
import {useEffect,useState} from 'react';
import {Player} from '@remotion/player';
import {Html5Audio} from 'remotion';
import {StudioFilm} from '../remotion/film';
import {FPS,SIZE,type CompositionProps,type Format} from '@/lib/agents/scene-schema';
type FilmProps=CompositionProps&{audioUrl:string};
function SynchronizedPreview({audioUrl,...props}:FilmProps){return <><StudioFilm {...props}/><Html5Audio src={audioUrl}/></>;}
function relativeApi(path:unknown):path is string{return typeof path==='string'&&path.startsWith('/api/jobs/')&&!path.startsWith('//');}
export default function LivePreview({url,format,locale}:{url:string;format:Format;locale:'ar'|'en'}){
 const [input,setInput]=useState<FilmProps>(); const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const stop=new AbortController();setInput(undefined);setFailed(false);
  fetch(url,{cache:'no-store',signal:stop.signal}).then(async r=>{if(!r.ok)throw Error();const {props,audioUrl}=await r.json();if(!relativeApi(audioUrl)||!Number.isInteger(props?.duration)||props.duration<1)throw Error();if(!stop.signal.aborted)setInput({...props,audioUrl});}).catch(()=>{if(!stop.signal.aborted)setFailed(true);});
  return()=>stop.abort();
 },[url]);
 if(!input)return <div className="viewfinder"><b>{locale==='ar'?(failed?'المعاينة الحية غير متاحة':'لحظات وتظهر المعاينة'):(failed?'Live preview unavailable':'Preparing the live preview')}</b><small>{failed?(locale==='ar'?'رندر ملف MP4 مستمر':'The MP4 render is still running'):null}</small></div>;
 return <Player component={SynchronizedPreview} inputProps={input} durationInFrames={input.duration} fps={FPS}
  compositionWidth={SIZE[format].width} compositionHeight={SIZE[format].height}
  controls style={{width:'100%',height:'100%'}} showVolumeControls acknowledgeRemotionLicense
 />;
}
