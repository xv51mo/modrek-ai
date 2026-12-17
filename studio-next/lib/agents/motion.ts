import {FPS, type Caption, type FrameWord, type MotionScene, type Plan, type Transition} from './scene-schema';
import {type VoiceSegment,SAMPLES_PER_FRAME} from './audio';
const SETS: Record<Plan['energy'], readonly Transition[]> = {
  'high-energy':['whip','glitch','flash','shake','zoom','wipe','push'],
  cinematic:['push','wipe','zoom','push','flash'],
  clean:['wipe','push','zoom','wipe','push']
};
const norm=(word:string)=>word.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function weight(w:string){return Math.max(1.5,Math.sqrt(Array.from(w).length)+( /[.!؟?,،]/u.test(w) ? .85 : 0));}
export function makeMotion(plan:Plan,voices:VoiceSegment[]){
  const hits:{frame:number;kind:'whoosh'|'pop'|'impact'|'riser'}[]=[];
  let offset=0;
  const scenes:MotionScene[]=plan.scenes.map((scene,i)=>{
    const {frames,samples}=voices[i];
    const choices=SETS[plan.energy];const transition=choices[(i+(scene.motif==='signal'?1:0))%choices.length];
    if(i>0)hits.push({frame:offset,kind:transition==='flash'||transition==='shake'?'impact':transition==='glitch'?'pop':'whoosh'});
    if(i===0&&frames>FPS)hits.push({frame:0,kind:'riser'});
    const terms=scene.narration.split(/\s+/u).filter(Boolean);
    const markers=new Set(scene.keywords.flatMap(k=>k.split(/\s+/u)).map(norm).filter(Boolean));
    const words:FrameWord[]=[];
    const energyAt=(frame:number)=>{
      let level=0;const a=Math.max(0,frame*SAMPLES_PER_FRAME);
      for(let x=a;x<Math.min(samples.length,a+SAMPLES_PER_FRAME);x+=12)level+=Math.abs(samples[x]);
      return level/67;
    };
    const weights=terms.map(weight);
    const end=frames-3;const start=Math.min(3,Math.max(0,end-terms.length));
    const sum=weights.reduce((a,b)=>a+b,0);
    let elapsed=0;let prev=start;
    for(const [j,word] of terms.entries()) {
      elapsed+=weights[j];
      let next=j===terms.length-1?end:start+Math.round((end-start)*elapsed/sum);
      if(j!==terms.length-1&&voices[i].voiced) {
        let bestScore=Infinity;let boundary=next;
        for(let delta=-2;delta<=2;delta++){
          const candidate=next+delta;
          if(candidate<=prev||candidate>end-(terms.length-j-1))continue;
          const score=energyAt(candidate)+Math.abs(delta)*90;
          if(score<bestScore){bestScore=score;boundary=candidate;}
        }
        next=boundary;
      }
      next=Math.max(prev+1,Math.min(next,end-(terms.length-j-1)));
      const hit=markers.has(norm(word));
      words.push({text:word,start:prev,end:next,hit});
      if(hit)hits.push({frame:offset+prev,kind:'pop'});
      prev=next;
    }
    const captions:Caption[]=[];
    let group:FrameWord[]=[];let chars=0;
    for(const word of words){
      const n=Array.from(word.text).length;
      if(group.length&&(group.length===4||chars+n>22)){
        captions.push({start:group[0].start,end:group.at(-1)!.end,words:group});group=[];chars=0;
      }
      group.push(word);chars+=n+1;
    }
    if(group.length)captions.push({start:group[0].start,end:group.at(-1)!.end,words:group});
    offset+=frames;
    return {...scene,transition,frames,captions};
  });
  return {scenes,duration:offset,hits};
}
