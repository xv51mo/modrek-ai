FROM python:3.12-slim
ARG KIND
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ANONYMIZED_TELEMETRY=false PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
RUN if [ "$KIND" = "openhands" ]; then pip install --no-cache-dir openhands-sdk openhands-tools; elif [ "$KIND" = "browser" ]; then pip install --no-cache-dir browser-use==1.0.3 playwright && python -m playwright install --with-deps chromium; elif [ "$KIND" = "computer" ]; then pip install --no-cache-dir playwright && python -m playwright install --with-deps chromium; else exit 1; fi
RUN useradd -m -u 10001 worker && mkdir -p /work && chown worker:worker /work
COPY runner.py /opt/runner.py
USER worker
WORKDIR /work
ENTRYPOINT ["python", "/opt/runner.py"]
