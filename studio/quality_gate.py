"""Technical audit + evidence-based release gate. Never invent aesthetic scores."""
import argparse, hashlib, json, math, subprocess, sys
from fractions import Fraction
from pathlib import Path

CRITERIA = ("concept","image_relevance","arabic_typography","composition",
            "lighting_color","motion","transitions","pacing_hook","narration",
            "av_sync","identity","technical_export")

def audit(video):
    info=json.loads(subprocess.check_output([
        "ffprobe","-v","error","-show_streams","-show_format","-of","json",str(video)
    ]))
    v=next((s for s in info["streams"] if s["codec_type"]=="video"),{})
    a=next((s for s in info["streams"] if s["codec_type"]=="audio"),{})
    try: fps=float(Fraction(v.get("avg_frame_rate","0/1")))
    except (ValueError,ZeroDivisionError): fps=0
    errors=[]
    if (v.get("width"),v.get("height"))!=(1080,1920): errors.append("Expected 1080x1920; native resolution must additionally be checked.")
    if abs(fps-30)>.05: errors.append("Expected 30 fps")
    if v.get("codec_name")!="h264": errors.append("Expected H.264")
    if a.get("codec_name")!="aac": errors.append("Expected AAC audio")
    duration=float(info["format"].get("duration",0))
    if not 1<=duration<=180: errors.append("Unexpected duration")
    if v.get("duration") and a.get("duration") and abs(float(v["duration"])-float(a["duration"]))>.15:
        errors.append("Audio/video duration differs by more than 150ms")
    result=subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(video),"-map","0:v:0","-map","0:a:0","-f","null","-"],capture_output=True)
    if result.returncode: errors.append("Full decode failed")
    with video.open("rb") as f:
        sha=hashlib.file_digest(f,"sha256").hexdigest() if hasattr(hashlib,"file_digest") else hashlib.sha256(f.read()).hexdigest()
    return {"sha256":sha,"width":v.get("width"),"height":v.get("height"),"fps":fps,
            "duration":duration,"audio_codec":a.get("codec_name"),"errors":errors}

def check_review(review, report):
    failures=[]
    if not isinstance(review,dict) or review.get("sha256")!=report["sha256"]:
        return ["Missing review for this exact video"]
    if not review.get("reviewer"): failures.append("Reviewer not identified")
    if review.get("watched_full_video") is not True: failures.append("Full motion not reviewed")
    if review.get("listened_full_audio") is not True: failures.append("Full audio not reviewed")
    if review.get("compared_references") is not True: failures.append("Reference comparison missing")
    scores=review.get("criteria",{})
    for name in CRITERIA:
        item=scores.get(name,{})
        score=item.get("score")
        if isinstance(score,bool) or not isinstance(score,(int,float)) or not math.isfinite(score) or not 9<=score<=10:
            failures.append(name+": below 9 or not assessed")
        if not isinstance(item.get("evidence"),str) or not item["evidence"].strip() or not item.get("timestamps"):
            failures.append(name+": no timestamped evidence")
    return failures

def main():
    p=argparse.ArgumentParser()
    p.add_argument("video",type=Path)
    p.add_argument("--review",type=Path,help="Independent review JSON with exact file SHA and evidence")
    args=p.parse_args()
    report=audit(args.video)
    review=json.loads(args.review.read_text()) if args.review else None
    report["review_failures"]=check_review(review,report)
    report["release_status"]="PASS" if not report["errors"] and not report["review_failures"] else "DRAFT_REJECTED"
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return 0 if report["release_status"]=="PASS" else 1
if __name__=="__main__":
    sys.exit(main())
