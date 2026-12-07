import json, math, os, pathlib, subprocess, sys, wave
import shutil
from PIL import Image, ImageDraw, ImageFont, features
try:
    from piper_tts import PiperVoice
except ImportError:
    from piper import PiperVoice
ROOT=pathlib.Path(__file__).resolve().parent.parent
MODEL=ROOT/'.modrek-studio/models/ar_JO-kareem-medium.onnx'
FONT='/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf'
BOLD='/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf'
if os.name=='nt':
    FONT=str(pathlib.Path(os.environ.get('WINDIR',r'C:\Windows'))/'Fonts/tahoma.ttf')
    BOLD=str(pathlib.Path(os.environ.get('WINDIR',r'C:\Windows'))/'Fonts/tahomabd.ttf')
FFMPEG=shutil.which('ffmpeg')
if not FFMPEG:
    import imageio_ffmpeg
    FFMPEG=imageio_ffmpeg.get_ffmpeg_exe()
W,H=1080,1920
FREE=os.environ.get('MODREK_LOW_RESOURCE')=='1'
FPS=15 if FREE else 24
OUT_W,OUT_H=(720,1280) if FREE else (1080,1920)
PALETTES=[('#101625','#BDF479','#FFFFFF','#253449'),('#172039','#80E8FF','#FFFFFF','#263D56'),('#281D35','#FBC7F0','#FFFFFF','#4A365B'),('#182B27','#F6DD85','#FFFFFF','#36594C')]
def run(args,timeout=150):
    subprocess.run([FFMPEG,*args[1:]],check=True,timeout=timeout,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def wrap(draw,text,font,limit):
    result=[];line=''
    for word in text.split():
        test=(line+' '+word).strip()
        if draw.textlength(test,font=font,direction='rtl')>limit and line:
            result.append(line);line=word
        else: line=test
    if line:result.append(line)
    return result
def text_block(d,text,center_y,size,limit,max_lines,color,bold=False):
    for sz in range(size,25,-4):
        font=ImageFont.truetype(BOLD if bold and pathlib.Path(BOLD).exists() else FONT,sz)
        lines=wrap(d,text,font,limit)
        if len(lines)<=max_lines and all(d.textlength(x,font=font,direction='rtl')<=limit for x in lines):break
    else:raise ValueError('Text exceeds layout')
    step=int(sz*1.65)
    start=center_y-(len(lines)-1)*step/2
    for i,line in enumerate(lines):
        d.text((W/2,start+i*step),line,font=font,fill=color,anchor='mm',direction='rtl',language='ar')
def frame(scene,i,n,out):
    bg,accent,fg,sub=PALETTES[i%len(PALETTES)]
    img=Image.new('RGB',(W,H),bg);d=ImageDraw.Draw(img)
    for x in range(-200,W+200,96):
        d.line((x,0,x+400,H),fill=sub,width=1)
    d.ellipse((-350,-350,690,690),outline=sub,width=35)
    d.ellipse((540,1150,1550,2160),outline=sub,width=35)
    d.rounded_rectangle((80,110,1000,1810),radius=55,outline=sub,width=4,fill=bg)
    d.rounded_rectangle((130,180,355,252),radius=36,fill=accent)
    d.text((242,216),'MODREK',font=ImageFont.truetype(FONT,31),fill=bg,anchor='mm')
    d.text((940,216),f'{i+1:02d} / {n:02d}',font=ImageFont.truetype(FONT,30),fill=accent,anchor='rm')
    # Large geometric motif alternates across scenes.
    cx,cy=540,575
    if i%3==0:
        for r in (215,162,105):d.ellipse((cx-r,cy-r,cx+r,cy+r),outline=accent,width=9)
        d.ellipse((cx-35,cy-35,cx+35,cy+35),fill=accent)
    elif i%3==1:
        for k,h in enumerate((90,165,245,340)):
            x=310+k*120;d.rounded_rectangle((x,cy+180-h,x+78,cy+180),radius=24,fill=accent)
    else:
        d.polygon([(cx,cy-215),(cx+215,cy),(cx,cy+215),(cx-215,cy)],outline=accent,width=14)
        d.ellipse((cx-60,cy-60,cx+60,cy+60),fill=accent)
    text_block(d,scene['headline'],1040,108,790,3,fg,True)
    d.rounded_rectangle((200,1240,880,1252),radius=6,fill=accent)
    text_block(d,scene['narration'],1450,50,800,5,fg)
    for j in range(n):
        x=145+j*790/n;d.rounded_rectangle((int(x),1700,int(x+790/n-14),1713),radius=6,fill=accent if j<=i else sub)
    img.save(out)
def main():
    if not features.check('raqm'):raise RuntimeError('Arabic text shaping unavailable')
    data=json.loads(sys.stdin.read())
    out=pathlib.Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True)
    scenes=data['scenes'];voice=PiperVoice.load(str(MODEL))
    clips=[];total=0.0
    for i,scene in enumerate(scenes):
        wav=out/f'voice{i}.wav';png=out/f'frame{i}.png';clip=out/f'clip{i}.mp4'
        with wave.open(str(wav),'wb') as f:voice.synthesize_wav(scene['narration'],f)
        with wave.open(str(wav),'rb') as f:seconds=f.getnframes()/f.getframerate()
        if seconds<=0 or seconds>30:raise ValueError('Invalid narration duration; shorten scene')
        frames=math.ceil((seconds+0.35)*FPS);dur=frames/FPS;total+=dur
        if total>(20 if FREE else 90):raise ValueError('Video duration exceeds plan limit')
        frame(scene,i,len(scenes),png)
        fadeout=max(0,dur-0.15)
        vf=f"zoompan=z='1+0.025*on/{frames}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d={frames}:s={OUT_W}x{OUT_H}:fps={FPS},fade=t=in:st=0:d=0.12,fade=t=out:st={fadeout:.4f}:d=0.15,format=yuv420p"
        run(['ffmpeg','-nostdin','-v','error','-y','-i',str(png),'-i',str(wav),'-filter_threads','1','-vf',vf,'-af','apad','-t',f'{dur:.6f}','-c:v','libx264','-preset','ultrafast' if FREE else 'veryfast','-crf','26' if FREE else '23','-threads','1' if FREE else '2','-c:a','aac','-ar','48000','-ac','1','-b:a','96k',str(clip)])
        clips.append(clip)
    playlist=out/'concat.txt';playlist.write_text(''.join("file '"+p.name+"'\n" for p in clips),encoding='utf8')
    run(['ffmpeg','-nostdin','-v','error','-y','-f','concat','-safe','1','-i',str(playlist),'-c','copy','-movflags','+faststart',str(out/'video.mp4')])
    for p in out.iterdir():
        if p.name!='video.mp4':p.unlink()
    print(json.dumps({'seconds':round(total,1),'scenes':len(scenes),'resolution':f'{OUT_W}x{OUT_H}'}))
if __name__=='__main__':main()
