import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {FPS, SIZE, type CompositionProps} from '../lib/agents/scene-schema';
import {StudioFilm} from './film';
const fallback:CompositionProps={title:'WATAD',locale:'en',energy:'clean',palette:['#071623','#7dcfff','#b4ffcc'],duration:90,demo:true,
  scenes:[{title:'WATAD Studio',narration:'A working example',keywords:['example'],motif:'orbit',role:'hook',frames:90,transition:'push',captions:[{start:1,end:89,words:[{start:1,end:89,hit:true,text:'WATAD'}]}]}]};
registerRoot(()=> <>{(['vertical','landscape'] as const).map(format=><Composition key={format} id={format==='vertical'?'Portrait':'Landscape'} component={StudioFilm} fps={FPS} {...SIZE[format]} durationInFrames={90} defaultProps={fallback} calculateMetadata={({props})=>({durationInFrames:props.duration})}/>)}</>);
