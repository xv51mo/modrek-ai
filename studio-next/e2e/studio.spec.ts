import {test, expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
async function measure(path:string,dimensions:[number,number]){
 const {streams,format}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{encoding:'utf8'}));
 const video=streams.find((x:{codec_type:string})=>x.codec_type==='video');
 expect([video.width,video.height]).toEqual(dimensions);
 expect(video.codec_name).toBe('h264');
 expect(video.r_frame_rate).toBe('30/1');
 expect(streams.some((x:{codec_name:string})=>x.codec_name==='aac')).toBe(true);
 expect(Number(format.duration)).toBeGreaterThan(3);
 execFileSync('ffmpeg',['-v','error','-xerror','-i',path,'-f','null','-'],{timeout:45000});
}
test('Arabic mobile creates, plays and exports a real vertical MP4; English revision exports landscape',async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.getByText('وضع تجريبي',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/تنزيل MP4/})).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 const posted=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/jobs'));
 await page.getByRole('textbox',{name:'أرسل فكرتك'}).fill('قهوة عراقية ببداية سينمائية');
 await page.getByRole('button',{name:'أرسل فكرتك'}).click();
 const response=await posted; expect(response.status()).toBe(202);
 const first=await response.json(); expect(first.mode).toBe('demo'); expect(first.format).toBe('vertical');
 const previewResponse=await page.waitForResponse(r=>r.url().endsWith('/preview')&&r.status()===200,{timeout:120000});
 const preview=await previewResponse.json();
 expect(preview.props.locale).toBe('ar');
 const arSound=await page.request.get(preview.audioUrl,{headers:{Range:'bytes=0-43'}});
 expect(arSound.status()).toBe(206);expect((await arSound.body()).toString('ascii',0,4)).toBe('RIFF');
 await expect(page.getByRole('link',{name:/تنزيل MP4/})).toBeVisible({timeout:330000});
 await expect.poll(()=>page.locator('video').evaluate(el=>(el as HTMLVideoElement).readyState),{timeout:20000}).toBeGreaterThanOrEqual(1);
 const playback=await page.locator('video').evaluate(async el=>{
  const v=el as HTMLVideoElement; v.muted=true; await v.play();
  await new Promise<void>((ok,no)=>{const timer=setTimeout(()=>no(Error('Playback did not progress')),6000);v.addEventListener('timeupdate',()=>{if(v.currentTime>.08){clearTimeout(timer);ok();}},{passive:true});});
  v.pause();return v.currentTime;
 });
 expect(playback).toBeGreaterThan(0);
 const d1=page.waitForEvent('download');await page.getByRole('link',{name:/تنزيل MP4/}).click();const f1=await (await d1).path();await measure(f1,[720,1280]);
 await page.reload();
 await expect(page.getByRole('link',{name:/تنزيل MP4/})).toBeVisible({timeout:10000});
 await page.getByRole('button',{name:'Switch to English'}).click();
 await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 const formatPost=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/jobs'));
 await page.getByRole('button',{name:'YouTube 16:9'}).click();
 const formatResponse=await formatPost;
 expect(formatResponse.status()).toBe(202);
 expect(formatResponse.request().postDataJSON()).toMatchObject({parentId:first.id,format:'landscape'});
 await expect(page.locator('.player.landscape video')).toBeVisible({timeout:330000});
 const d2=page.waitForEvent('download');await page.getByRole('link',{name:/Download MP4/}).click();
 await measure(await (await d2).path(),[1280,720]);
});


test('English generates a distinct English storyboard in landscape',async ({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'Switch to English'}).click();
 await page.getByRole('button',{name:'YouTube 16:9'}).click();
 const previewed=page.waitForResponse(r=>r.url().endsWith('/preview')&&r.status()===200,{timeout:120000});
 await page.getByRole('textbox',{name:'Send your idea'}).fill('An energetic video about reducing phone distractions');
 await page.getByRole('button',{name:'Send your idea'}).click();
 const preview=await (await previewed).json();
 expect(preview.props.locale).toBe('en');
 expect(preview.props.scenes[0].narration).toContain('notification');
 await expect(page.locator('.player.landscape video')).toBeVisible({timeout:330000});
 const download=page.waitForEvent('download');await page.getByRole('link',{name:/Download MP4/}).click();
 await measure(await (await download).path(),[1280,720]);
});
