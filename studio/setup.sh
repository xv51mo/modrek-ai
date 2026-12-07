#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null || ! test -f /usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf; then
  sudo apt-get update
  sudo apt-get install -y ffmpeg fonts-noto-core python3-venv
fi
mkdir -p .modrek-studio/models
python3 -m venv .modrek-studio/venv
.modrek-studio/venv/bin/python -m pip install --disable-pip-version-check 'piper-tts' 'Pillow'
base=https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium
for f in ar_JO-kareem-medium.onnx ar_JO-kareem-medium.onnx.json MODEL_CARD; do
  if [[ ! -s ".modrek-studio/models/$f" ]]; then
    curl --fail --location --retry 2 --max-time 300 "$base/$f" -o ".modrek-studio/models/$f.part"
    mv ".modrek-studio/models/$f.part" ".modrek-studio/models/$f"
  fi
done
.modrek-studio/venv/bin/python -c 'from PIL import features; assert features.check("raqm"), "Arabic shaping unavailable"'
.modrek-studio/venv/bin/python -c 'import importlib.util; assert importlib.util.find_spec("piper_tts") or importlib.util.find_spec("piper"); print("Piper import OK")'
echo "Motion studio dependencies installed. Review model card and dataset rights before publishing."
