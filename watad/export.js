import { timeline } from '../reel/player.js';
const SR = 22050,
  FPS = 30;
export function timing(scenes, sound) {
  if (sound?.cuts) return sound.cuts;
  const lines = scenes.map((s) => s.line);
  if (sound) return timeline(lines, sound.buffer, sound.buffer.duration);
  const cuts = [0];
  for (const line of lines) cuts.push(cuts.at(-1) + Math.max(3, 1 + line.trim().split(/\s+/).length * 0.36));
  return cuts;
}
function neural(lines, signal, progress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./voice.js', import.meta.url));
    const audio = [];
    const timer = setTimeout(() => finish(Error('انتهت مهلة الصوت.')), 150000);
    const cancel = () => finish(signal.reason);
    function finish(error) {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(audio);
    }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) return finish(Error('ما قدرنا نشغّل الصوت على هالجهاز.'));
      if (data.done) return finish();
      if (data.loaded) progress('تحميل محرك الصوت على جهازك', data.loaded / 12);
      if (data.pcm) {
        audio[data.index] = data.pcm;
        progress('تعليق صوتي للمشهد ' + (data.index + 1), 0.5 + (0.5 * audio.length) / lines.length);
      }
    };
    worker.onerror = () => finish(Error('تعذّر تشغيل محرك الصوت.'));
    worker.postMessage(lines);
  });
}
export async function soundtrack(ctx, scenes, file, signal, progress) {
  if (file) {
    if (file.size > 35 * 1024 * 1024) throw Error('حجم ملف الصوت يتجاوز ٣٥ ميغابايت.');
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    if (buffer.duration < 1 || buffer.duration > 180) throw Error('اختار تسجيل من ثانية إلى ٣ دقائق.');
    return { buffer };
  }
  const parts = await neural(
    scenes.map((s) => s.line),
    signal,
    progress,
  );
  const gap = Math.round(0.22 * SR);
  const buffer = ctx.createBuffer(
    1,
    parts.reduce((n, p) => n + p.length + gap, 0),
    SR,
  );
  const cuts = [0];
  let cursor = 0;
  for (const pcm of parts) {
    buffer.copyToChannel(pcm, 0, cursor);
    cursor += pcm.length + gap;
    cuts.push(cursor / SR);
  }
  return { buffer, cuts };
}
export function wave(buffer) {
  const n = buffer.length,
    channels = buffer.numberOfChannels;
  const data = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (offset, s) => Array.from(s).forEach((v, i) => data.setUint8(offset + i, v.charCodeAt(0)));
  const u32 = (offset, v) => data.setUint32(offset, v, true);
  str(0, 'RIFF');
  u32(4, 36 + n * 2);
  str(8, 'WAVEfmt ');
  u32(16, 16);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  u32(24, buffer.sampleRate);
  u32(28, buffer.sampleRate * 2);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  str(36, 'data');
  u32(40, n * 2);
  const arrays = Array.from({ length: channels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < n; i++) {
    let x = 0;
    for (const channel of arrays) x += channel[i] / channels;
    data.setInt16(44 + i * 2, Math.round(32767 * Math.max(-1, Math.min(1, x))), true);
  }
  return new Blob([data], { type: 'audio/wav' });
}
const config = ({ width, height }) => ({
  codec: 'avc1.420033',
  width,
  height,
  bitrate: 5400000,
  framerate: FPS,
  avc: { format: 'avc' },
});
async function encodeAudio(buffer, settings, muxer, signal) {
  const offline = new OfflineAudioContext(
    1,
    Math.ceil(buffer.duration * settings.sampleRate),
    settings.sampleRate,
  );
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  let error;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      try {
        muxer.addAudioChunk(chunk, metadata);
      } catch (e) {
        error = e;
      }
    },
    error: (e) => (error = e),
  });
  try {
    encoder.configure(settings);
    for (let offset = 0; offset < samples.length; offset += 48000) {
      signal.throwIfAborted();
      const data = samples.subarray(offset, offset + 48000);
      const sample = new AudioData({
        format: 'f32',
        sampleRate: 48000,
        numberOfChannels: 1,
        numberOfFrames: data.length,
        timestamp: Math.round((offset * 1e6) / 48000),
        data,
      });
      try {
        encoder.encode(sample);
      } finally {
        sample.close();
      }
      // A mid-stream flush adds padding at each boundary, duplicating the next Opus timestamp.
      const start = performance.now();
      while (encoder.encodeQueueSize > 4) {
        signal.throwIfAborted();
        if (error || performance.now() - start > 8000) throw error || Error('audio encoder timeout');
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
      if (error) throw error;
    }
    await encoder.flush();
    if (error) throw error;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}
async function encodeMP4(canvas, duration, draw, progress, signal, sound) {
  const { Muxer, ArrayBufferTarget } = await import('./vendor/mp4-muxer.js');
  const target = new ArrayBufferTarget();
  let audio, settings;
  if (sound?.aac) {
    const { sampleRate, numberOfChannels } = sound.aac.config;
    audio = { codec: 'aac', sampleRate, numberOfChannels };
  } else if (sound) {
    settings = { sampleRate: 48000, numberOfChannels: 1, bitrate: 128000, codec: 'mp4a.40.2' };
    if (!(await AudioEncoder.isConfigSupported(settings)).supported) settings.codec = 'opus';
    audio = { sampleRate: 48000, numberOfChannels: 1, codec: settings.codec === 'opus' ? 'opus' : 'aac' };
  }
  const muxer = new Muxer({
    target,
    audio,
    firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: canvas.width, height: canvas.height },
    fastStart: 'in-memory',
  });
  let fault;
  if (sound?.aac) {
    const { arr, config, data } = sound.aac;
    for (const [i, s] of arr.entries()) {
      if (s.time >= duration * 1e6) break;
      muxer.addAudioChunkRaw(
        data.subarray(s.offset, s.offset + s.size),
        'key',
        s.time,
        s.duration,
        i === 0
          ? { decoderConfig: { ...config, codec: 'mp4a.40.' + (config.description[0] >> 3) } }
          : undefined,
      );
    }
  } else if (sound) await encodeAudio(sound.buffer, settings, muxer, signal);
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (err) {
        fault = err;
      }
    },
    error: (err) => (fault = err),
  });
  try {
    encoder.configure(config(canvas));
    const total = Math.ceil(duration * FPS);
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      if (fault) throw fault;
      await draw(i / FPS);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1000000) / FPS),
        duration: Math.round(1000000 / FPS),
      });
      try {
        encoder.encode(frame, { keyFrame: i % 60 === 0 });
      } finally {
        frame.close();
      }
      if (i % 5 === 0) progress(i / total);
      if (i % 6 === 0) await new Promise((r) => setTimeout(r, 0));
      const start = performance.now();
      while (encoder.encodeQueueSize > 5) {
        if (performance.now() - start > 8000) throw Error('encoder');
        signal.throwIfAborted();
        await new Promise((r) => setTimeout(r, 8));
      }
    }
    await encoder.flush();
    if (fault) throw fault;
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}
export async function produce(canvas, duration, draw, ctx, sound, signal, progress, fallback) {
  if ((!sound || sound.aac || window.AudioEncoder) && window.VideoEncoder && window.VideoFrame) {
    try {
      if ((await VideoEncoder.isConfigSupported(config(canvas))).supported)
        return await encodeMP4(canvas, duration, draw, progress, signal, sound);
    } catch {
      signal.throwIfAborted();
    }
  }
  if (fallback) return fallback();
  if (!canvas.captureStream || !window.MediaRecorder)
    throw Error('التصدير يتطلّب إصدار حديث من Safari أو Chrome.');
  if (sound && ctx.state !== 'running') throw Error('اضغط إعادة التصدير للسماح بتشغيل الصوت.');
  const stream = canvas.captureStream(FPS);
  let source, dest, rec, raf, timer;
  try {
    if (sound) {
      dest = ctx.createMediaStreamDestination();
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      source = ctx.createBufferSource();
      source.buffer = sound.buffer;
      source.connect(dest);
    }
    const modes = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm', ''];
    const chunks = [];
    for (const mode of modes) {
      if (mode && !MediaRecorder.isTypeSupported(mode)) continue;
      try {
        rec = new MediaRecorder(stream, { ...(mode ? { mimeType: mode } : {}), videoBitsPerSecond: 5400000 });
        break;
      } catch {}
    }
    if (!rec) throw Error('ما لقينا صيغة فيديو مدعومة بالمتصفح.');
    return await new Promise((resolve, reject) => {
      const fail = () => reject(Error('تعذّر إكمال التسجيل. خلّي الصفحة مفتوحة وجرّب مرة ثانية.'));
      const abort = () => reject(signal.reason);
      const hidden = () => {
        if (document.hidden) fail();
      };
      const clean = () => {
        document.removeEventListener('visibilitychange', hidden);
        signal.removeEventListener('abort', abort);
      };
      timer = setTimeout(
        () => {
          clean();
          fail();
        },
        (duration + 18) * 1000,
      );
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onerror = () => {
        clean();
        fail();
      };
      rec.onstop = () => {
        clean();
        if (!chunks.length) return fail();
        resolve(new Blob(chunks, { type: rec.mimeType || chunks[0].type }));
      };
      draw(0);
      rec.start(1000);
      document.addEventListener('visibilitychange', hidden);
      signal.addEventListener('abort', abort, { once: true });
      const clock = () => (sound ? ctx.currentTime : performance.now() / 1000);
      const start = clock();
      source?.start();
      let last = 0;
      function tick() {
        try {
          const t = clock() - start;
          if (t >= duration) {
            rec.stop();
            return;
          }
          if (t - last >= 1 / 31) {
            draw(t);
            progress(t / duration, true);
            last = t;
          }
          raf = requestAnimationFrame(tick);
        } catch {
          clean();
          fail();
        }
      }
      tick();
    });
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (rec?.state === 'recording') rec.stop();
    stream.getTracks().forEach((track) => track.stop());
    source?.disconnect();
  }
}
