"""Offline cross-topic test of the deployed /motion worker's production function.

The writer response and audio provider are fixtures. Render, audio encoding,
decode, frame count, and release blocking run against the actual stack.
"""
from array import array
from fractions import Fraction
import io
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest import TestCase, main, mock, skipUnless
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"studio"))
from PIL import Image, ImageStat
import watad_v3 as v3
from scene_voice import RATE, SAMPLES_PER_FRAME, frame_lengths, narrate_scenes

FIXTURES = {
    "استخدام VLC لتشغيل الترجمة": (
        ("ترجمة الفيديو", "شغّل الترجمة بخطوات بسيطة", "إذا عندك ملف ترجمة خارجي خلّي اسمه مثل اسم الفيديو", "video"),
        ("افتح الفيديو", "شغّل الملف داخل البرنامج", "افتح الفيديو أول شي وبعدها روح لقائمة الترجمة", "monitor"),
        ("أضف الملف", "اختار ملف الترجمة المناسب", "من قائمة الترجمة اختار إضافة ملف وحدد الملف من جهازك", "file-text"),
        ("راجع التوقيت", "تأكد الكلام يطابق الترجمة", "شغّل لقطة قصيرة حتى تشوف الترجمة تظهر بالوقت المضبوط", "timer"),
        ("احفظ الملاحظة", "جرب ملفاً من مصدر موثوق", "إذا ظهرت الحروف غريبة جرّب ملف ترجمة بترميز صحيح", "lightbulb"),
    ),
    "تقليل وقت الموبايل قبل النوم": (
        ("آخر إشعار", "لا تخلي الشاشة تختار وقتك", "من تگول بس دقيقة تلاحظ الوقت راح وأنت بعدك تتصفح", "smartphone"),
        ("ابدأ بتنبيه", "حدد وقت توقف واضح", "اضبط تنبيه قبل موعد النوم حتى تذكر نفسك توقف", "alarm-clock"),
        ("بدّل العادة", "جهّز شي تسويه بدالها", "خلّي كتاب قريب أو اكتب شغلة تريد تسويها باچر", "book-open"),
        ("بعّد الموبايل", "خلي الشاحن بعيد عن السرير", "إذا خليت الشاحن بعيد تصير تحتاج تقوم حتى ترجع للموبايل", "moon"),
        ("جرّب اليوم", "ابدأ بخطوة وحدة الليلة", "اختار خطوة سهلة الليلة وشوف إذا تگدر تستمر عليها", "calendar"),
    ),
    "إعلان لعلامة قهوة خيالية اسمها فنجان": (
        ("هذا فنجان", "فكرة لعلامة قهوة خيالية", "مو كل صباح يحتاج كلام مرات أول رشفة تكفي", "coffee"),
        ("افتح الكيس", "بداية صباح بهدوء", "تخيل رائحة القهوة من تفتح الكيس والبيت بعده هادي", "package"),
        ("صب على مهلك", "لقطة قريبة لحركة المي", "صب المي على مهلك وخلي صوت التحضير ياخذ مكانه", "droplet"),
        ("لون الصباح", "الضوء يمر على الفنجان", "يدخل الضوء على الطاولة وهذا الوقت يصير إلك وحدك", "sun"),
        ("خذ لحظتك", "فنجان خيالي ولقطة أخيرة", "فنجان اسم خيالي لمشروع يصوّر لحظة قهوة بدون استعجال", "cup-soda"),
    ),
}


def fixture_plan(rows):
    return {"needs_verification":False,"scenes":[
        dict(headline=h,caption=c,narration=n,icon=i,layout=l,asset_id="graphic")
        for (h,c,n,i),l in zip(rows,v3.LAYOUTS)]}


def pcm_fixture(path, index, frames):
    samples=frames*SAMPLES_PER_FRAME-113
    a=array("h",(int(7600*math.sin(2*math.pi*(400+index*45)*i/RATE)) for i in range(samples)))
    if sys.byteorder!="little": a.byteswap()
    with wave.open(str(path),"wb") as out:
        out.setparams((1,2,RATE,0,"NONE","not compressed"))
        out.writeframes(a.tobytes())
    return a.tobytes()


class PipelineTest(TestCase):
    def test_exact_scene_audio_keeps_last_sample_and_stops_on_bad_audio(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)/"voice.wav"
            scenes=[{"narration":f"سطر {i}"} for i in range(5)]
            slices=[]
            def synthesize(text, path):
                i=len(slices)
                self.assertEqual(text,scenes[i]["narration"])
                slices.append(pcm_fixture(path,i,17+i*3))
            duration,lengths=narrate_scenes(scenes,out,synthesize)
            self.assertEqual(lengths,[25,28,31,34,37])
            self.assertEqual(frame_lengths(scenes,duration,lengths),lengths)
            with wave.open(str(out),"rb") as audio:
                self.assertEqual(audio.getnframes(),sum(lengths)*SAMPLES_PER_FRAME)
                for frames, raw in zip(lengths,slices):
                    segment=audio.readframes(frames*SAMPLES_PER_FRAME)
                    self.assertEqual(segment[:3200],b"\0"*3200)
                    self.assertEqual(segment[3200:3200+len(raw)],raw)
                    self.assertFalse(any(segment[3200+len(raw):]))
            broken=Path(d)/"broken.wav"
            with self.assertRaisesRegex(RuntimeError,"المشهد"):
                narrate_scenes(scenes,broken,lambda _,p:p.write_bytes(b"bad"))
            self.assertFalse(broken.exists())

    def test_rejects_news_and_missing_or_bad_timing(self):
        with mock.patch.object(v3,"available_icons",return_value=["cpu","file-text","circle","phone","film"]), \
             mock.patch.object(v3,"request_storyboard",return_value={"needs_verification":True,"scenes":[]}):
            with self.assertRaisesRegex(RuntimeError,"تحقق"):
                v3.plan("أخبار التقنية اليوم")
        with self.assertRaises(ValueError):
            frame_lengths([{"narration":"اختبار"}],4,[True])
        with self.assertRaises(ValueError):
            frame_lengths([{"narration":"اختبار"}],4,[60])

    def test_one_editorial_retry_and_no_unsourced_measured_claims(self):
        rows=next(iter(FIXTURES.values()))
        original=fixture_plan(rows)
        invented=fixture_plan(rows)
        invented["scenes"][0]["caption"]="يوفر ٥٠٪ من الوقت"
        icon_list=["circle", "video", "monitor", "file-text", "timer", "lightbulb"]
        with mock.patch.object(v3,"available_icons",return_value=icon_list), \
             mock.patch.object(v3,"request_storyboard",side_effect=[invented,original]) as writer:
            rendered,_=v3.plan("تشغيل الترجمة بالبرنامج")
        self.assertEqual(writer.call_count,2)
        self.assertEqual(rendered[0]["caption"],rows[0][1])
        self.assertEqual(v3.observed_claims("تقريباً ٥٠٪ أو 20 دينار"),{"50%","20دينار"})
        repeated=[dict(scene) for scene in original["scenes"]]
        repeated[1]["narration"]=repeated[0]["narration"]
        with self.assertRaises(v3.InvalidStoryboard):
            v3.check_editorial(repeated,"تشغيل الترجمة")

    def test_detects_browser_matte_without_flagging_gold_wipe(self):
        def jpeg(rgb):
            buf=io.BytesIO()
            Image.new("RGB",(108,192),rgb).save(buf,format="JPEG")
            return buf.getvalue()
        self.assertTrue(v3.is_browser_matte(jpeg((22,26,28))))
        self.assertFalse(v3.is_browser_matte(jpeg((231,188,120))))

    def test_secret_shaped_topic_and_missing_review_key_do_not_send(self):
        shaped="AQ."+("v"*40)  # fabricated test pattern, not a credential
        with mock.patch.object(v3,"request_storyboard") as writer:
            with self.assertRaisesRegex(RuntimeError,"مفتاح"):
                v3.plan(shaped)
            writer.assert_not_called()
        with mock.patch.dict(os.environ,{},clear=True), mock.patch.object(v3,"audit",return_value={"errors":[]}), mock.patch.object(v3.requests,"post") as send:
            result=v3.review(Path("ignored.mp4"),"عنوان",[])
        self.assertFalse(result["pass"])
        self.assertEqual(result["review_status"],"unavailable")
        send.assert_not_called()

    @skipUnless(os.environ.get("WATAD_RUN_RENDER_TESTS")=="1","set WATAD_RUN_RENDER_TESTS=1 for native Chromium and FFmpeg")
    def test_real_renders_with_three_distinct_offline_topics(self):
        location=os.environ.get("WATAD_TEST_ARTIFACTS")
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(location or tmp)
            root.mkdir(parents=True,exist_ok=True)
            for i,(topic,rows) in enumerate(FIXTURES.items(),1):
                with self.subTest(topic=topic):
                    job=root/f"topic-{i}"
                    count=0
                    def synthesize(text,path):
                        nonlocal count
                        self.assertEqual(text,rows[count][2])
                        pcm_fixture(path,count,15+count+i)
                        count+=1
                    def unsupplied_review(video, actual_topic, scenes):
                        self.assertEqual(actual_topic,topic)
                        return {"pass":False,"review_status":"unavailable","technical":v3.audit(video)}
                    with mock.patch.object(v3,"request_storyboard",return_value=fixture_plan(rows)) as writer, \
                         mock.patch.object(v3,"generate_narration",side_effect=synthesize), \
                         mock.patch.object(v3,"review",side_effect=unsupplied_review):
                        evidence=v3.produce(topic,job,lambda *_:None)
                    self.assertEqual(writer.call_args.args[1],topic)
                    self.assertEqual(count,5)
                    self.assertEqual(evidence["technical"]["errors"],[])
                    self.assertLessEqual(evidence["technical"]["audio_levels"]["true_peak_dbtp"],-1)
                    self.assertGreater(evidence["technical"]["audio_levels"]["integrated_lufs"],-65)
                    self.assertFalse((job/"final.mp4").exists())
                    plan=json.loads((job/"plan.json").read_text())
                    self.assertEqual([s["narration"] for s in plan["scenes"]],[r[2] for r in rows])
                    self.assertEqual(set(s["layout"] for s in plan["scenes"]),set(v3.LAYOUTS))
                    streams=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",str(job/"draft.mp4")]))["streams"]
                    video=next(s for s in streams if s["codec_type"]=="video")
                    audio=next(s for s in streams if s["codec_type"]=="audio")
                    frames=sum(plan["timing"]["scene_frames"])
                    self.assertEqual(int(video["nb_frames"]),frames)
                    cursor=0
                    for segment in plan["timing"]["scene_frames"]:
                        capture=subprocess.check_output(["ffmpeg","-v","error","-ss",str((cursor+int(segment*.63))/30),
                            "-i",str(job/"draft.mp4"),"-an","-vf","scale=120:214","-frames:v","1","-f","image2pipe","-vcodec","png","-"])
                        with Image.open(io.BytesIO(capture)) as picture:
                            self.assertGreater(max(ImageStat.Stat(picture.convert("RGB")).stddev),12,
                                               f"flat or missing composition at frame {cursor}")
                        cursor+=segment
                    self.assertEqual(Fraction(video["avg_frame_rate"]),30)
                    self.assertLessEqual(abs(float(audio["duration"])-frames/30),.05)
                    # Decode actual AAC; prove signal from the final scene is still present.
                    end_pcm=subprocess.check_output(["ffmpeg","-v","error","-ss",str((frames-plan["timing"]["scene_frames"][-1])/30+.16),
                        "-i",str(job/"draft.mp4"),"-map","0:a:0","-t","0.15","-f","s16le","-"])
                    # ffmpeg accepts decimal durations with a leading zero.
                    self.assertTrue(any(end_pcm), "final scene audio got cut")
                    print(f"RENDER fixture {i}: {frames} frames; {evidence['technical']['sha256']}; not a live provider",flush=True)


if __name__=="__main__":
    main()
