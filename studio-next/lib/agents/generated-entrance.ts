import type {Transition} from './scene-schema';

type Slice={top:number;bottom:number;dx:number;opacity:number};
const CURVE:Record<Transition,{seconds:number;power:number}>={
  push:{seconds:.53,power:2},zoom:{seconds:.46,power:3},
  whip:{seconds:.37,power:2.8},glitch:{seconds:.31,power:1.8},
  wipe:{seconds:.60,power:2},flash:{seconds:.42,power:3},shake:{seconds:.36,power:2},
};

// Move only the incoming artwork. Titles and captions retain their own timing.
export function generatedEntrance(kind:Transition,frame:number,fps:number,frames:number,tall:boolean,rtl:boolean){
  const {seconds,power}=CURVE[kind];
  const budget=Math.max(1,Math.min(Math.round(seconds*fps),Math.floor(frames*.43)));
  const step=Math.max(0,frame);
  const phase=Math.min(1,step/budget);
  const remaining=(1-phase)**power;
  const lane=rtl?-1:1;
  const base={x:0,y:0,scale:1,roll:0,blur:0,opacity:1,exposure:1,slices:[] as Slice[]};
  if(phase===1)return base;
  switch(kind){
    case 'push':
      return {...base,x:lane*(tall?0:82)*remaining,y:(tall?168:38)*remaining,scale:1-.09*remaining,opacity:1-.32*remaining};
    case 'zoom':
      return {...base,scale:1+.44*remaining,blur:10*remaining,opacity:1-.16*remaining};
    case 'whip':
      return {...base,x:lane*(tall?390:570)*remaining,roll:-lane*10*remaining,scale:1+.055*remaining,
        blur:17*remaining,opacity:1-.26*remaining};
    case 'glitch': {
      const direction=Math.floor(step/2)%2===0?lane:-lane;
      return {...base,x:direction*38*remaining,opacity:1-.22*remaining,
        slices:[{top:22,bottom:59,dx:-direction*102*remaining,opacity:.86*remaining},
          {top:61,bottom:29,dx:direction*138*remaining,opacity:.72*remaining}]};
    }
    case 'flash':
      return {...base,scale:1+.12*remaining,exposure:1+.56*remaining,opacity:1-.18*remaining};
    case 'shake':
      return {...base,x:lane*Math.cos(step*1.8)*53*remaining,y:Math.sin(step*2.7)*30*remaining,
        roll:Math.sin(step*2.1)*3*remaining,opacity:1-.18*remaining};
    case 'wipe':
      return {...base,opacity:1-.18*remaining};
  }
}
