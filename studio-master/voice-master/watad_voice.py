#!/usr/bin/env python3
"""WATAD narration post-production: Gemini TTS, length guard, ducked mix and QC.
No API keys stored. stdlib + ffmpeg/ffprobe; Python 3.10+."""
import argparse, base64, json, os, subprocess, sys, urllib.error, urllib.request, wave
from pathlib import Path

DEFAULT_MODEL = 'gemini-3.8-flash-tts'

def run(args, stdin=None):
    return subprocess.run(args, input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)

def duration(path):
    obj=json.loads(run(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(path)]).stdout)
    return float(obj['format']['duration'])

def google_voice(text, destination, model=DEFAULT_MODEL, voice='Kore', endpoint=None):
    key=os.environ.get('GEMINI_API_KEY')
    if not key: raise RuntimeError('Set GEMINI_API_KEY; do not place secrets in source or CLI arguments')
    if not text.strip(): raise ValueError('Narration text is empty')
    endpoint=endpoint or f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
    if not endpoint.startswith('https://generativelanguage.googleapis.com/'):
        raise ValueError('Only official Gemini endpoint is accepted')
    payload={'contents':[{'parts':[{'text':text}]}], 'generationConfig':{'responseModalities':['AUDIO'],'speechConfig':{'voiceConfig':{'prebuiltVoiceConfig':{'voiceName':voice}}}}}
    req=urllib.request.Request(endpoint, data=json.dumps(payload, ensure_ascii=False).encode(),headers={'Content-Type':'application/json','x-goog-api-key':key},method='POST')
    try:
        with urllib.request.urlopen(req,timeout=120) as resp: data=json.load(resp)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'Google TTS HTTP {e.code}. Check model/account/quota; key not logged') from None
    except urllib.error.URLError:
        raise RuntimeError('Google TTS network unavailable; key not logged') from None
    try:
        parts=data['candidates'][0]['content']['parts']
        audio=next(p['inlineData'] for p in parts if p.get('inlineData'))
        raw=base64.b64decode(audio['data'],validate=True)
        mime=audio.get('mimeType','')
    except (KeyError,IndexError,StopIteration,ValueError,TypeError):
        raise RuntimeError('Google TTS response has no decodable audio') from None
    if len(raw)<1000: raise RuntimeError('Google TTS audio too short to be valid')
    destination=Path(destination)
    if raw[:4]==b'RIFF' and raw[8:12]==b'WAVE':
        destination.write_bytes(raw)
    elif 'audio/pcm' in mime or 'audio/l16' in mime or mime.startswith('audio/L16'):
        run(['ffmpeg','-v','error','-y','-f','s16le','-ar','24000','-ac','1','-i','pipe:0',str(destination)],stdin=raw)
    else: raise RuntimeError(f'Unsupported TTS audio format: {mime[:80]}')
    return destination

def master(video, narration, output, max_rate=1.16):
    video,narration,output=map(Path,(video,narration,output))
    vd,nd=duration(video),duration(narration)
    if vd<1 or nd<0.5: raise ValueError('Invalid input durations')
    available=vd-0.35
    ratio=nd/available
    if ratio>max_rate: raise ValueError(f'Voice {nd:.2f}s exceeds {available:.2f}s slot; shorten script or extend video (needed speed {ratio:.2f}x)')
    speed=max(1.0,ratio)
    # Sidechain compression ducks existing soundtrack beneath the narration.
    # Music bed is attenuated a further 6 dB, voice has low cut and presence EQ.
    filters=(f'[0:a]volume=0.50,aresample=48000[bed];'
             f'[1:a]aresample=48000,highpass=f=90,lowpass=f=12000,atempo={speed:.5f},'
             f'apad=pad_dur=0.25,atrim=duration={vd:.5f}[voice];'
             f'[bed][voice]sidechaincompress=threshold=0.018:ratio=8:attack=12:release=230[ducked];'
             f'[ducked][voice]amix=inputs=2:duration=first:normalize=0,'
             f'alimiter=limit=0.89[mix]')
    run(['ffmpeg','-v','error','-y','-i',str(video),'-i',str(narration),'-filter_complex',filters,
         '-map','0:v:0','-map','[mix]','-c:v','copy','-c:a','aac','-b:a','192k','-t',str(vd),'-movflags','+faststart',str(output)])
    outd=duration(output)
    if abs(outd-vd)>0.12: raise RuntimeError(f'Output duration mismatch: {outd} vs {vd}')
    loud=run(['ffmpeg','-hide_banner','-i',str(output),'-filter_complex','ebur128=peak=true','-f','null','-']).stderr.decode(errors='replace')
    return {'video_seconds':round(vd,3),'narration_seconds':round(nd,3),'playback_rate':round(speed,3),
            'rendered_seconds':round(outd,3),'audio_audit_tail':loud[-1200:],'google_audio_verified':False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--video',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    group=p.add_mutually_exclusive_group(required=True)
    group.add_argument('--voice-file',type=Path);group.add_argument('--script',type=Path)
    p.add_argument('--voice',default='Kore');p.add_argument('--model',default=DEFAULT_MODEL)
    p.add_argument('--max-rate',type=float,default=1.16);p.add_argument('--report',type=Path)
    args=p.parse_args()
    narration=args.voice_file
    if args.script:
        narration=args.output.with_suffix('.narration.wav')
        google_voice(args.script.read_text(encoding='utf-8'),narration,args.model,args.voice)
    report=master(args.video,narration,args.output,args.max_rate)
    report.update({'model':args.model if args.script else None,'source':'google' if args.script else 'provided-file','output':str(args.output)})
    if args.report:args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='audio_audit_tail'},ensure_ascii=False))
if __name__=='__main__':
    try:main()
    except (ValueError,RuntimeError,subprocess.CalledProcessError) as e:
        print(f'WATAD voice failed: {e}',file=sys.stderr);sys.exit(2)