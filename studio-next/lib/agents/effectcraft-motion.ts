// Timing adapted from EffectCraft (MIT option); see licenses/effectcraft.
const unit=(v:number)=>Math.max(0,Math.min(1,v));
const soften=(v:number)=>{const t=unit(v);return t*t*(3-2*t);};
export const EFFECTCRAFT = {
  fadeSeconds:.5, sweepSeconds:1.2, sweepAngle:45,
  sweepFeatherPx:160, titleRisePx:40, titleSeconds:1.5,
} as const;

export function motionIn(frame:number,fps:number,sceneFrames:number,outputHeight:number){
  const at=(seconds:number)=>frame/Math.max(1,Math.min(Math.round(seconds*fps),Math.floor(sceneFrames*.54)));
  const scale=outputHeight/1920;
  const fade=soften(at(EFFECTCRAFT.fadeSeconds));
  const rise=soften(at(EFFECTCRAFT.titleSeconds));
  const sweep=soften(at(EFFECTCRAFT.sweepSeconds));
  const feather=Math.round(EFFECTCRAFT.sweepFeatherPx*scale);
  // Start with both stops outside the artwork, end without a mask (fully visible).
  const leading=`calc(${sweep*100}% + ${(2*sweep-1)*feather}px)`;
  const trailing=`calc(${sweep*100}% + ${(2*sweep-2)*feather}px)`;
  return {
    fade,rise,sweep,
    titleOffset:EFFECTCRAFT.titleRisePx*scale*(1-rise),
    artworkMask:sweep===0?'linear-gradient(transparent, transparent)':sweep===1?undefined:`linear-gradient(${EFFECTCRAFT.sweepAngle}deg, #000 ${trailing}, transparent ${leading})`,
  };
}
