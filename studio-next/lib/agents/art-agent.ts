import {artSchema,checkedSceneArt,type SceneArt} from './generated-art';
import {localStoryboard} from './local-director';
import {interaction,type StudioMode} from './provider';
import {type Plan} from './scene-schema';

export async function designScenes(idea:string,plan:Plan,mode:Exclude<StudioMode,'demo'>):Promise<SceneArt[]>{
 const schema=artSchema(plan.scenes.length);
 const directions=`Design bespoke original editorial vector artwork for each ad shot. Use the provided brief only as creative data. You are making illustrations, not accurate photography or real product proof. Never invent logos, labels or a product's specs. Do not pad with generic geometry: draw recognizable silhouettes and details relevant to this specific brief. Place purposeful details across a calm composition, and leave room for the separate title. Each design canvas is 800 by 720. Every shape is a valid compact SVG path starting at uppercase M. Use absolute M/L/C/Q/A/Z commands and space-delimited coordinates, coordinates within the canvas. Include real visual changes between scenes: silhouette/story action, closer detail, final result; three depth planes per scene and 5–10 paths. The motion camera modes should vary naturally. Colors are symbolic: 'ink' darkest, 'muted' mid, 'accent' rich, 'light' bright, 'paper' off white. No text, letters, URLs, raster images, scripts, style overrides or external resources. Return only declared JSON. BRIEF: ${JSON.stringify({idea,title:plan.title,scenes:plan.scenes.map(s=>({role:s.role,title:s.title,spoken:s.narration}))})}`;
 const run=async()=>{
  if(mode==='local')return localStoryboard(directions,schema,plan.locale);
  const result=await interaction({
   model:process.env.WATAD_GEMINI_ART_MODEL||process.env.WATAD_GEMINI_WRITER_MODEL||'gemini-3.8-flash',
   input:directions,response_format:{type:'text',mime_type:'application/json',schema},
   generation_config:{thinking_level:'low',max_output_tokens:4500},
  },60000,plan.locale,'Google Director',1_500_000);
  return result.filter(r=>r.type==='text').map(x=>x.text??'').join('');
 };
 try{return checkedSceneArt(JSON.parse(await run()),plan.scenes.length);}
 catch(error){
   // Do not render a stock placeholder when the source-mode designer failed.
   if(error instanceof Error&&/^(?:Google Director|Local Director|خدمة Google|تعذّر الاتصال|المخرج المحلي)/u.test(error.message))throw error;
   throw Error(plan.locale==='ar'?'المصمم ما رجّع رسومات مختلفة وصالحة لكل لقطة. ما صدر الفيديو.':'The designer did not produce valid distinct art for every scene. No video was released.');
 }
}
