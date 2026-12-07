FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 MODREK_LOW_RESOURCE=1 PYTHONUTF8=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg fonts-noto-core curl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY . .
RUN mkdir -p .modrek-studio/models && python3 -m venv .modrek-studio/venv && .modrek-studio/venv/bin/python -m pip install --no-cache-dir piper-tts Pillow
RUN set -eux; base=https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium; for f in ar_JO-kareem-medium.onnx ar_JO-kareem-medium.onnx.json MODEL_CARD; do curl -fL --retry 2 --max-time 300 "$base/$f" -o ".modrek-studio/models/$f"; done
RUN .modrek-studio/venv/bin/python -c 'from PIL import features; assert features.check("raqm")' && npm test
RUN chown -R node:node /app
USER node
EXPOSE 10000
CMD ["node","server.mjs"]
