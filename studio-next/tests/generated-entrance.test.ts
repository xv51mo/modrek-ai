import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generatedEntrance} from '../lib/agents/generated-entrance.ts';
import type {Transition} from '../lib/agents/scene-schema.ts';

const variants:Transition[]=['push','zoom','whip','glitch','wipe','flash','shake'];
test('generated artwork entrances have different motion signatures',()=>{
  const at=(name:Transition)=>generatedEntrance(name,1,30,100,true,false);
  assert.ok(at('push').y>100 && at('push').x===0 && at('push').scale<1 && at('push').blur===0);
  assert.ok(at('zoom').scale>1.25 && at('zoom').x===0 && at('zoom').y===0 && at('zoom').blur>0);
  assert.ok(at('whip').x>200 && at('whip').roll<0);
  assert.ok(at('glitch').slices.length===2 && at('glitch').slices[0].dx*at('glitch').slices[1].dx<0);
  assert.ok(at('shake').y>0 && Math.abs(at('shake').x)<60 && at('shake').blur===0);
  assert.ok(at('flash').exposure>1 && at('zoom').exposure===1);
  assert.equal(at('wipe').x,0);
});
test('generated entrances mirror horizontal direction and settle before a short scene ends',()=>{
  for(const type of variants){
    const ltr=generatedEntrance(type,2,30,90,false,false);
    const rtl=generatedEntrance(type,2,30,90,false,true);
    assert.equal(ltr.x+rtl.x,0);
    assert.equal(ltr.scale,rtl.scale);
    assert.deepEqual(generatedEntrance(type,5,30,10,false,false),
      {x:0,y:0,scale:1,roll:0,blur:0,opacity:1,exposure:1,slices:[]});
  }
});
