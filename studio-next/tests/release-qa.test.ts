import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {promisify} from 'node:util';

import {auditRelease,RELEASE_AUDIO_LIMITS} from '../lib/agents/release-qa.ts';

const exec=promisify(execFile);
const expected={width:160,height:90,frames:60,fps:30} as const;

// Tiny generated fixtures only: no actual speech, key, network, or licensed media.
async function fixture(path:string,{sound='normal',black=false}:
    {sound?:'normal'|'silent'|'loud'|'quiet'|'missing'|'short';black?:boolean|'tail'}={}){
  const video='testsrc2=size=160x90:rate=30:duration=2';
  const audio=sound==='silent'?'anullsrc=r=48000:cl=mono':
    `sine=frequency=880:sample_rate=48000:duration=${sound==='short'?'1.2':'2'}`;
  const options=sound==='missing'?[]:['-f','lavfi','-i',audio];
  const soundOptions=sound==='missing'?[]:['-map','1:a:0','-af',
    sound==='normal'?'loudnorm=I=-16:TP=-2:LRA=7,aresample=48000':
      sound==='loud'?'volume=8':sound==='quiet'?'volume=0.13':'anull',
    '-c:a','aac','-b:a','96k'];
  const dark=black?['-vf',`drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='${black==='tail'?'eq(n,59)':'between(t,0.75,1.20)'}'`]:[];
  await exec(process.env.FFMPEG_PATH||'ffmpeg',[
    '-hide_banner','-v','error','-nostdin','-y','-filter_threads','1',
    '-f','lavfi','-i',video,...options,'-map','0:v:0',...dark,
    '-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast','-threads','1',
    ...soundOptions,'-t','2','-movflags','+faststart',path,
  ],{timeout:16000,maxBuffer:16000});
}

test('independent MP4 QA fully decodes an actual H.264 + AAC export and hashes its exact bytes',async(t)=>{
  const folder=await mkdtemp(join(tmpdir(),'watad-release-qa-'));
  t.after(async()=>await rm(folder,{recursive:true,force:true}));
  const movie=join(folder,'final.mp4');
  await fixture(movie);
  const result=await auditRelease(movie,expected);
  assert.deepEqual(result.failures,[]);
  assert.equal(result.pass,true);
  assert.equal(result.creativeReview,'not_performed');
  const {evidence}=result;
  assert.deepEqual([evidence.width,evidence.height,evidence.fps],[160,90,30]);
  assert.equal(evidence.declaredFrames,60);
  assert.equal(evidence.decodedFrames,60);
  assert.equal(evidence.blackSections.length,0);
  assert.ok(evidence.integratedLufs!==null&&evidence.integratedLufs>RELEASE_AUDIO_LIMITS.minLufs);
  assert.ok(evidence.truePeakDbtp!==null&&evidence.truePeakDbtp<=RELEASE_AUDIO_LIMITS.maxTruePeakDbtp);
  const content=await readFile(movie);
  assert.equal(evidence.bytes,content.length);
  assert.equal(evidence.sha256,createHash('sha256').update(content).digest('hex'));

  const badTargets=await auditRelease(movie,{...expected,width:180,frames:61,fps:25});
  assert.equal(badTargets.pass,false);
  assert.deepEqual(badTargets.failures,['video_dimensions','video_rate','video_frames','audio_video_duration']);
  assert.equal(badTargets.evidence.sha256,null);
});

test('quality gate refuses black frames, silence, excessive level, weak or cut-off audio and no AAC',async(t)=>{
  const folder=await mkdtemp(join(tmpdir(),'watad-release-bad-'));
  t.after(async()=>await rm(folder,{recursive:true,force:true}));
  const rows=[
    [{black:true},'black_video'],
    [{black:'tail'},'black_video'],
    [{sound:'silent'},'silent_audio'],
    [{sound:'loud'},'true_peak_too_high'],
    [{sound:'quiet'},'loudness_outside_range'],
    [{sound:'missing'},'unexpected_streams'],
    [{sound:'short'},'audio_video_duration'],
  ] as const;
  for(const [index,[config,issue]] of rows.entries()){
    const movie=join(folder,`bad-${index}.mp4`);
    await fixture(movie,config);
    const result=await auditRelease(movie,expected);
    assert.equal(result.pass,false);
    assert.ok(result.failures.includes(issue),`expected ${issue}, saw ${JSON.stringify(result)}`);
    assert.equal(result.evidence.sha256,null);
    if(issue==='black_video'){
      const [segment]=result.evidence.blackSections;
      assert.ok(segment);
      if('black' in config&&config.black==='tail')assert.ok(segment.startSeconds>=1.9&&segment.endSeconds<=2.01);
      else assert.ok(segment.startSeconds>=.7&&segment.endSeconds<=1.3);
    }
  }
});

test('only regular bounded local MP4 files are considered and probe errors stay private',async(t)=>{
  const folder=await mkdtemp(join(tmpdir(),'watad-release-file-'));
  t.after(async()=>await rm(folder,{recursive:true,force:true}));
  const valid=join(folder,'real.mp4'),link=join(folder,'alias.mp4'),corrupt=join(folder,'corrupt.mp4');
  const quicktime=join(folder,'not-an-mp4.mp4');
  await fixture(valid);
  await symlink(valid,link);
  const fake=Buffer.alloc(32);
  fake.writeUInt32BE(32,0);
  fake.write('ftypisom',4,'ascii');
  await writeFile(corrupt,fake);
  fake.write('qt  ',8,'ascii');
  await writeFile(quicktime,fake);
  for(const path of [link,folder,quicktime,join(folder,'missing.mp4'),'https://invalid.example/draft.mp4']){
    const result=await auditRelease(path,expected);
    assert.equal(result.pass,false);
    assert.deepEqual(result.failures,['not_regular_mp4']);
    assert.ok(!JSON.stringify(result).includes(path));
  }
  const broken=await auditRelease(corrupt,expected);
  assert.equal(broken.pass,false);
  assert.deepEqual(broken.failures,['probe_failed']);
  assert.ok(!JSON.stringify(broken).includes(folder));
  const invalid=await auditRelease(valid,{...expected,frames:10_000_000});
  assert.equal(invalid.pass,false);
  assert.deepEqual(invalid.failures,['invalid_expectation']);
});
