FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates chromium ffmpeg espeak-ng fonts-noto-core fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package*.json ./
USER node
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
ENV NEXT_TELEMETRY_DISABLED=1 WATAD_CHROMIUM_PATH=/usr/bin/chromium ESPEAK_PATH=/usr/bin/espeak-ng WATAD_JOB_ROOT=/app/data/jobs WATAD_ACCOUNT_ROOT=/app/data/accounts
RUN mkdir -p /app/data/jobs /app/data/accounts && npm run build
EXPOSE 3000
CMD ["npm","start","--","--hostname","0.0.0.0"]
