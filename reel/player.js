const $ = (id) => document.getElementById(id);
export function icon(el, name) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(node.namespaceURI, 'use');
  node.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', './reel/assets/icons.svg#' + name);
  node.append(use);
  el.replaceChildren(node);
}
export function clock(seconds) {
  const n = Math.floor(seconds);
  return [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, '0')).join(':');
}

export function timeline(lines, audio, seconds) {
  if (!lines.length) return [0, seconds];
  const weights = lines.map((l) => (audio ? Math.max(1, l.trim().split(/\s+/).length) : 1));
  const sum = weights.reduce((a, b) => a + b),
    cuts = [0];
  let done = 0;
  const wave = audio?.getChannelData(0);
  for (let i = 0; i < weights.length - 1; i++) {
    done += weights[i];
    const target = (done * seconds) / sum;
    let cut = target,
      cost = Infinity;
    if (wave) {
      const radius = Math.min(0.7, ((Math.min(weights[i], weights[i + 1]) * seconds) / sum) * 0.36);
      // Prefer a pause close to the expected boundary between two spoken lines.
      for (let t = target - radius; t <= target + radius; t += 0.015) {
        let energy = 0;
        const mid = Math.round(t * audio.sampleRate);
        for (let j = -16; j <= 16; j++)
          energy += Math.abs(wave[mid + Math.round(audio.sampleRate * j * 0.002)] || 0);
        const value = energy + Math.abs(t - target) * 0.2;
        if (value < cost) {
          cut = t;
          cost = value;
        }
      }
    }
    cuts.push(cut);
  }
  return [...cuts, seconds];
}

function drawVisual(g, image) {
  const w = image.videoWidth || image.width,
    h = image.videoHeight || image.height;
  const scale = Math.max(1080 / w, 1920 / h);
  g.drawImage(image, (1080 - w * scale) / 2, (1920 - h * scale) / 2, w * scale, h * scale);
}

export async function readVideo(blob, signal) {
  const el = document.createElement('video');
  el.muted = true;
  el.loop = true;
  el.playsInline = true;
  el.preload = 'auto';
  const url = URL.createObjectURL(blob);
  try {
    await new Promise((resolve, reject) => {
      const done = (fn) => () => {
        clearTimeout(timer);
        el.onloadeddata = el.onerror = null;
        signal.removeEventListener('abort', fail);
        fn();
      };
      const fail = done(() => reject(Error('تعذّرت قراءة فيديو Veo على هذا الجهاز.')));
      const timer = setTimeout(fail, 30000);
      el.onloadeddata = done(resolve);
      el.onerror = fail;
      signal.addEventListener('abort', fail, { once: true });
      el.src = url;
    });
    if (!(el.duration > 0 && Number.isFinite(el.duration))) throw Error('مدة الفيديو غير صالحة.');
    return el;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class Player {
  canvas = $('reelCanvas');
  g = this.canvas.getContext('2d', { alpha: false });
  pos = 0;
  playing = false;
  muted = false;
  constructor(busy) {
    this.busy = busy;
    $('btnPlay').onclick = () => this.toggle();
    this.canvas.onclick = () => {
      if (!$('screen').classList.contains('large')) this.toggle();
    };
    $('seek').oninput = (e) => this.jump(Number(e.target.value));
    $('mute').onclick = () => {
      this.muted = !this.muted;
      if (this.gain) this.gain.gain.value = this.muted ? 0 : 1;
      icon($('mute'), this.muted ? 'volume-x' : 'volume-2');
      $('mute').ariaLabel = this.muted ? 'تشغيل الصوت' : 'كتم الصوت';
    };
    $('full').onclick = async () => {
      const screen = $('screen');
      if (screen.requestFullscreen && document.fullscreenEnabled) {
        try {
          await screen.requestFullscreen();
          return;
        } catch {}
      }
      screen.classList.add('large');
      screen.onclick = () => {
        screen.classList.remove('large');
        screen.onclick = null;
      };
    };
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') $('screen').classList.remove('large');
    });
    $('btnExport').onclick = () => this.export();
    $('resetExport').onclick = () => this.clearFile();
    $('cancelExport').onclick = () => this.abort('أُلغِي التصدير.');
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.recording)
        this.abort('توقف التصدير عند مغادرة الصفحة. أعد المحاولة وأبقِها ظاهرة.');
    });
    this.controls(false);
  }
  controls(enabled) {
    for (const name of ['btnPlay', 'btnExport', 'seek', 'mute', 'full']) $(name).disabled = !enabled;
  }
  clearFile() {
    const link = $('downloadLink');
    if (link.href) URL.revokeObjectURL(link.href);
    link.removeAttribute('href');
    link.hidden = $('resetExport').hidden = true;
    $('btnExport').hidden = false;
    $('exportStatus').textContent = '';
  }
  async decode(blob) {
    this.ctx ||= new AudioContext();
    let audio;
    try {
      audio = await this.ctx.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw Error('تعذّرت قراءة الصوت. جرّب ملف WAV أو MP3 صالحًا.');
    }
    if (audio.duration < 1 || audio.duration > 180) throw Error('اختر تسجيلًا مدته بين ثانية و3 دقائق.');
    return audio;
  }
  load(reel, label) {
    this.stop();
    this.clearFile();
    this.reel = reel;
    this.duration = reel.audio?.duration || reel.seconds;
    this.pos = 0;
    this.cuts = timeline(reel.lines || [], reel.audio, this.duration);
    if (reel.video) reel.video.currentTime = 0;
    if (reel.video)
      reel.video.onseeked = () => {
        if (this.reel === reel && !this.playing) this.draw();
      };
    $('seek').max = this.duration;
    $('previewLabel').textContent = label;
    $('mute').hidden = !reel.audio;
    this.controls(true);
    this.draw();
  }
  draw() {
    const { g, pos: t, reel } = this;
    if (!reel) return;
    g.save();
    if (reel.demo) reel.demo(g, t);
    else {
      const i = this.cuts.findIndex((cut, j) => j > 0 && (cut > t || j === this.cuts.length - 1)) - 1;
      const elapsed = (t - this.cuts[i]) / (this.cuts[i + 1] - this.cuts[i]);
      drawVisual(g, reel.video || reel.images[i]);
      if (reel.lines[i]) {
        const shade = g.createLinearGradient(0, 1180, 0, 1920);
        shade.addColorStop(0, '#02070e00');
        shade.addColorStop(0.7, '#02070ed9');
        g.fillStyle = shade;
        g.fillRect(0, 1180, 1080, 740);
        const words = reel.lines[i].trim().split(/\s+/);
        const k = Math.min(words.length - 1, Math.floor(elapsed * words.length));
        const offset = k - (k % 4);
        const line = words.slice(offset, offset + 4).join(' ');
        g.direction = 'rtl';
        g.textAlign = 'center';
        g.font = '700 69px Plex, sans-serif';
        g.fillStyle = 'white';
        g.fillText(line, 540, 1550, 930);
      }
    }
    g.textAlign = 'center';
    g.direction = 'ltr';
    g.fillStyle = '#05111ca6';
    g.beginPath();
    g.roundRect(363, 74, 354, 77, 39);
    g.fill();
    g.fillStyle = '#e4faff';
    g.font = 'bold 39px Arial';
    g.fillText('@modrek.ai', 540, 126);
    g.restore();
    $('seek').value = t;
    $('timeText').textContent = clock(t) + ' / ' + clock(this.duration);
  }
  jump(t) {
    const resume = this.playing;
    this.stop();
    this.pos = t;
    if (this.reel.video) this.reel.video.currentTime = t % this.reel.video.duration;
    this.draw();
    if (resume && t < this.duration) this.toggle();
  }
  stop() {
    this.playing = false;
    this.epoch = (this.epoch || 0) + 1;
    cancelAnimationFrame(this.raf);
    this.reel?.video?.pause();
    if (this.source) {
      this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    this.gain?.disconnect();
    icon($('btnPlay'), 'play');
    $('btnPlay').ariaLabel = 'تشغيل';
  }
  async toggle() {
    if (!this.reel || this.recording) return;
    if (this.playing) {
      this.stop();
      return;
    }
    try {
      await this.start();
    } catch {
      this.stop();
      $('exportStatus').textContent = 'تعذّر بدء التشغيل. اضغط تشغيل للمحاولة مجددًا.';
    }
  }
  async start(rec) {
    if (this.pos >= this.duration) this.pos = 0;
    const { audio, video } = this.reel,
      epoch = this.epoch;
    this.playing = true;
    if (audio) await this.ctx.resume();
    if (this.epoch !== epoch) return;
    if (video) {
      video.currentTime = this.pos % video.duration;
      await video.play();
    }
    if (this.epoch !== epoch) return;
    const now = () => (audio ? this.ctx.currentTime : performance.now() / 1000);
    if (audio) {
      this.source = this.ctx.createBufferSource();
      this.source.buffer = audio;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.muted ? 0 : 1;
      this.source.connect(this.gain).connect(this.ctx.destination);
      if (rec) this.source.connect(rec.dest);
    }
    this.draw();
    if (rec) rec.writer.start(1000);
    if (audio) this.source.start(0, this.pos);
    const zero = now() - this.pos;
    icon($('btnPlay'), 'pause');
    $('btnPlay').ariaLabel = 'إيقاف مؤقت';
    const tick = () => {
      if (!this.playing || this.epoch !== epoch) return;
      this.pos = Math.min(this.duration, now() - zero);
      this.draw();
      if (this.pos >= this.duration) {
        this.stop();
        if (rec && rec.writer.state === 'recording') rec.writer.stop();
      } else this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  abort(message) {
    const rec = this.recording;
    if (!rec) return;
    rec.error = message;
    if (rec.writer?.state === 'recording') rec.writer.stop();
    this.finish(rec);
  }
  finish(rec) {
    if (rec !== this.recording) return;
    this.recording = null;
    clearTimeout(rec.timer);
    this.stop();
    rec.canvasStream?.getTracks().forEach((track) => track.stop());
    rec.dest?.stream.getTracks().forEach((track) => track.stop());
    $('btnExport').hidden = false;
    $('cancelExport').hidden = true;
    this.controls(true);
    this.busy(false);
    if (rec.error || !rec.chunks.length) {
      $('exportStatus').textContent = rec.error || 'التسجيل فارغ. جرّب متصفحًا آخر.';
      return;
    }
    const type = rec.writer.mimeType || rec.chunks[0].type;
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const link = $('downloadLink');
    link.href = URL.createObjectURL(new Blob(rec.chunks, { type }));
    link.download = 'modrek.' + ext;
    link.querySelector('span').textContent = 'تنزيل الفيديو · ' + ext.toUpperCase();
    link.hidden = $('resetExport').hidden = false;
    $('btnExport').hidden = true;
    $('exportStatus').textContent = 'الفيديو جاهز للتنزيل.';
  }
  async export() {
    if (!this.reel || this.recording) return;
    if (!this.canvas.captureStream || !window.MediaRecorder) {
      $('exportStatus').textContent = 'تصدير الفيديو غير متاح في هذا المتصفح. جرّب Chrome أو Safari حديثًا.';
      return;
    }
    this.stop();
    this.pos = 0;
    this.controls(false);
    this.busy(true);
    $('btnExport').hidden = true;
    $('cancelExport').hidden = false;
    const rec = (this.recording = { chunks: [] });
    try {
      rec.canvasStream = this.canvas.captureStream(30);
      if (this.reel.audio) rec.dest = this.ctx.createMediaStreamDestination();
      const stream = new MediaStream([
        ...rec.canvasStream.getVideoTracks(),
        ...(rec.dest?.stream.getAudioTracks() || []),
      ]);
      const mimeType = [
        rec.dest ? 'video/mp4;codecs=avc1.420034,mp4a.40.2' : 'video/mp4;codecs=avc1.420034',
        'video/mp4',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ].find((t) => MediaRecorder.isTypeSupported(t));
      rec.writer = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 6000000 } : {});
      rec.writer.ondataavailable = (e) => {
        if (e.data.size) rec.chunks.push(e.data);
      };
      rec.writer.onerror = () => {
        rec.error = 'تعذّر تسجيل الفيديو.';
        this.finish(rec);
      };
      rec.writer.onstop = () => this.finish(rec);
      $('exportStatus').textContent = 'جارٍ التصدير. أبقِ الصفحة مفتوحة حتى النهاية.';
      rec.timer = setTimeout(
        () => this.abort('انتهت مهلة التسجيل. حاول مجددًا.'),
        (this.duration + 30) * 1000
      );
      await this.start(rec);
    } catch {
      this.abort('تعذّر التصدير على هذا الجهاز. جرّب متصفحًا آخر.');
    }
  }
}
