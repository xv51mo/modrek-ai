// All media stays on the device. Read frames via the local object URL only.
export function waitFor(video, event, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(bad, 16000);
    function bad() {
      finish(Error('ما قدرنا نقرأ هالفيديو. جرّب ملف MP4 بترميز H.264.'));
    }
    function stop() {
      finish(signal.reason);
    }
    function done() {
      finish();
    }
    function finish(err) {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', bad);
      signal.removeEventListener('abort', stop);
      if (err) reject(err);
      else resolve();
    }
    video.addEventListener(event, done);
    video.addEventListener('error', bad);
    signal.addEventListener('abort', stop, { once: true });
  });
}
async function seek(v, t, signal) {
  if (v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.001) return;
  const p = waitFor(v, 'seeked', signal);
  v.currentTime = t;
  await p;
}
export async function readClip(file, signal) {
  const v = document.createElement('video');
  v.playsInline = true;
  v.preload = 'auto';
  v.muted = true;
  const src = URL.createObjectURL(file);
  function close() {
    v.pause();
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(src);
  }
  try {
    const ready = waitFor(v, 'loadeddata', signal);
    v.src = src;
    await ready;
    if (!Number.isFinite(v.duration) || !v.videoWidth || v.duration < 0.2)
      throw Error('مدة الفيديو غير معروفة. جرّب ملف MP4.');
    return { video: v, close };
  } catch (e) {
    close();
    throw e;
  }
}
export function signature(pixels) {
  const bins = new Float32Array(64);
  let brightness = 0,
    r = 0,
    g = 0,
    b = 0,
    weight = 0;
  for (let j = 0; j < pixels.length; j += 4) {
    const x = pixels[j],
      y = pixels[j + 1],
      z = pixels[j + 2];
    bins[(x >> 6) * 16 + (y >> 6) * 4 + (z >> 6)] += 4 / pixels.length;
    const max = Math.max(x, y, z),
      sat = max - Math.min(x, y, z);
    brightness += ((x * 0.21 + y * 0.72 + z * 0.07) * 4) / pixels.length;
    if (sat > 36 && max > 90) {
      const k = sat ** 3;
      r += x * k;
      g += y * k;
      b += z * k;
      weight += k;
    }
  }
  const color = weight
    ? '#' +
      [r, g, b]
        .map((c) =>
          Math.round(c / weight)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : '#21d8bc';
  return { bins, color, light: brightness > 148 };
}
export function distance(a, b) {
  return a.bins.reduce((n, x, i) => n + Math.abs(x - b.bins[i]), 0) / 2;
}
export async function analyse(v, signal, progress) {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  const step = Math.max(0.2, v.duration / 300),
    samples = [];
  let last;
  for (let t = 0; t < v.duration - 0.01; t += step) {
    signal.throwIfAborted();
    await seek(v, t, signal);
    g.drawImage(v, 0, 0, 48, 32);
    const s = signature(g.getImageData(0, 0, 48, 32).data);
    const change = last ? distance(last, s) : 0;
    samples.push({ time: t, light: s.light, color: s.color, change });
    last = s;
    progress(t / v.duration);
  }
  return { samples, duration: v.duration };
}
// Align readable phrases to strong source cuts and interpolate where a clip has few edits.
export function matchCuts(scenes, reference) {
  const { duration, samples } = reference;
  const weights = scenes.map((s) => Math.max(1, s.line.trim().split(/\s+/).length));
  const sum = weights.reduce((a, b) => a + b, 0);
  const cuts = [0];
  let done = 0;
  for (let i = 1; i < scenes.length; i++) {
    done += weights[i - 1];
    const aim = (duration * done) / sum;
    const window = Math.min(2, ((Math.min(weights[i - 1], weights[i]) * duration) / sum) * 0.42);
    let time = aim,
      score = 0;
    for (const s of samples) {
      const d = Math.abs(aim - s.time);
      if (s.change < 0.24 || d > window) continue;
      const fit = s.change - (0.15 * d) / window;
      if (fit > score) {
        score = fit;
        time = s.time;
      }
    }
    cuts.push(time);
  }
  cuts.push(duration);
  return cuts;
}
export async function remix(v, canvas, draw, ctx, muted, signal, progress) {
  if (!canvas.captureStream || !globalThis.MediaRecorder)
    throw Error('تعديل الفيديو يتطلب إصدار حديث من Safari أو Chrome.');
  await seek(v, 0, signal);
  const scale = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  canvas.width = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2);
  canvas.height = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2);
  const g = canvas.getContext('2d', { alpha: false });
  const stream = canvas.captureStream(30);
  let node, rec, raf, timer;
  const chunks = [];
  const render = () => {
    g.drawImage(v, 0, 0, canvas.width, canvas.height);
    draw(g, v.currentTime, v.duration);
  };
  try {
    if (!muted) {
      if (!ctx || ctx.state !== 'running')
        throw Error('المتصفح حظر صوت الفيديو، جرّب مرّة ثانية أو اختار كتم الصوت.');
      node = ctx.createMediaElementSource(v);
      const output = ctx.createMediaStreamDestination();
      node.connect(output);
      stream.addTrack(output.stream.getAudioTracks()[0]);
      v.muted = false;
    }
    for (const type of ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm', '']) {
      if (type && !MediaRecorder.isTypeSupported(type)) continue;
      try {
        rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8000000 });
        break;
      } catch {}
    }
    if (!rec) throw Error('التسجيل غير مدعوم بهالمتصفح.');
    render();
    return await new Promise((resolve, reject) => {
      const clean = () => {
        signal.removeEventListener('abort', cancel);
        document.removeEventListener('visibilitychange', hidden);
        v.onended = v.onerror = null;
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      };
      const fail = () => {
        clean();
        reject(Error('تعذّر تسجيل الفيديو، خلّي الصفحة مفتوحة أثناء التصميم.'));
      };
      const cancel = () => {
        clean();
        reject(signal.reason);
      };
      const hidden = () => {
        if (document.hidden) fail();
      };
      const tick = () => {
        try {
          render();
          progress(v.currentTime / v.duration);
          raf = requestAnimationFrame(tick);
        } catch {
          fail();
        }
      };
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        clean();
        if (!chunks.length) return fail();
        resolve(new Blob(chunks, { type: rec.mimeType || chunks[0].type }));
      };
      rec.onerror = v.onerror = fail;
      v.onended = () => {
        if (rec.state === 'recording') rec.stop();
      };
      signal.addEventListener('abort', cancel, { once: true });
      document.addEventListener('visibilitychange', hidden);
      timer = setTimeout(fail, (v.duration * 1.3 + 22) * 1000);
      try {
        rec.start();
        v.play().then(tick, fail);
      } catch {
        fail();
      }
    });
  } finally {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    v.pause();
    v.muted = true;
    if (rec?.state === 'recording') rec.stop();
    node?.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  }
}
