import os, pathlib, urllib.request, wave, tempfile, subprocess
from PIL import ImageFont, features
import imageio_ffmpeg
try:
    from piper_tts import PiperVoice
except ImportError:
    from piper import PiperVoice
root=pathlib.Path(__file__).resolve().parent.parent
base=root/'.modrek-studio'
models=base/'models'
models.mkdir(parents=True,exist_ok=True)
url='https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium/'
for name in ['ar_JO-kareem-medium.onnx','ar_JO-kareem-medium.onnx.json','MODEL_CARD']:
    target=models/name
    if target.exists() and target.stat().st_size:continue
    tmp=target.with_suffix(target.suffix+'.part')
    print('Downloading',name,flush=True)
    with urllib.request.urlopen(url+name,timeout=120) as response, tmp.open('wb') as f:
        while chunk:=response.read(1024*1024):f.write(chunk)
    tmp.replace(target)
assert features.check('raqm'), 'Arabic shaping unavailable'
font=pathlib.Path(os.environ.get('WINDIR',r'C:\Windows'))/'Fonts/tahoma.ttf'
ImageFont.truetype(str(font),32)
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-version'],check=True,stdout=subprocess.DEVNULL)
voice=PiperVoice.load(str(models/'ar_JO-kareem-medium.onnx'))
with tempfile.TemporaryDirectory() as tmp:
    path=pathlib.Path(tmp)/'test.wav'
    with wave.open(str(path),'wb') as f:voice.synthesize_wav('مرحبا بكم في مدرك.',f)
    with wave.open(str(path),'rb') as f:assert f.getnframes()>0
(base/'windows-ready').write_text('Voice, font and FFmpeg smoke checks passed.\n',encoding='utf8')
print('Local motion engine is ready. Review the downloaded MODEL_CARD before publishing.')
