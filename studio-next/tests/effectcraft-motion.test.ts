import assert from 'node:assert/strict';
import {test} from 'node:test';
const {motionIn}=await import(new URL('../lib/agents/effectcraft-motion.ts',import.meta.url).href) as typeof import('../lib/agents/effectcraft-motion');

test('EffectCraft-inspired entrances are bounded, deterministic, and settle fully',()=>{
  const first=motionIn(0,30,150,1920);
  const mid=motionIn(12,30,150,1920);
  const last=motionIn(45,30,150,1920);
  assert.equal(first.fade,0);
  assert.equal(first.titleOffset,40);
  assert.ok(mid.fade>0&&mid.fade<1&&mid.titleOffset>0&&mid.titleOffset<40);
  assert.match(mid.artworkMask!,/^linear-gradient\(45deg/);
  assert.equal(last.artworkMask,undefined);
  assert.equal(last.titleOffset,0);
  assert.equal(last.fade,1);
  assert.deepEqual(mid,motionIn(12,30,150,1920));
});
test('short beats finish entrance early and landscape scales the reveal',()=>{
  const short=motionIn(12,30,20,1080);
  assert.equal(short.sweep,1);
  assert.equal(short.titleOffset,0);
  assert.match(motionIn(7,30,100,1080).artworkMask!,/px/);
  assert.equal(motionIn(0,30,100,1080).titleOffset,22.5);
});
