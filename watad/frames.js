// Sequential WebCodecs path for ordinary progressive AVC MP4, with bounded buffers.
// Other formats, edit offsets, rotation, fragmented MP4 and unusual sample tables
// fall back to the browser media pipeline.
function check(ok) {
  if (!ok) throw Error('unsupported track');
}
export function videoTrack(data, audio = false) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (pos) => view.getUint32(pos);
  const ascii = (p) => String.fromCharCode(...data.subarray(p, p + 4));
  function* children(parent, skip = 0) {
    let p = parent.start + skip;
    while (p + 8 <= parent.end) {
      const size = u32(p);
      check(size >= 8 && p + size <= parent.end);
      yield { type: ascii(p + 4), start: p + 8, end: p + size };
      p += size;
    }
  }
  const get = (parent, type, skip = 0) => {
    for (const part of children(parent, skip)) if (part.type === type) return part;
    throw Error('missing ' + type);
  };
  const root = { start: 0, end: data.length };
  const moov = get(root, 'moov');
  let mdia, track;
  for (const box of children(moov)) {
    if (box.type !== 'trak') continue;
    const media = get(box, 'mdia');
    if (ascii(get(media, 'hdlr').start + 8) === (audio ? 'soun' : 'vide')) {
      mdia = media;
      track = box;
      break;
    }
  }
  check(mdia);
  const mdhd = get(mdia, 'mdhd').start;
  const scale = u32(mdhd + (data[mdhd] === 1 ? 20 : 12));
  const table = get(get(mdia, 'minf'), 'stbl');
  const sample = get(get(table, 'stsd'), audio ? 'mp4a' : 'avc1', 8);
  let config,
    skip = 0;
  if (audio) {
    check(view.getUint16(sample.start + 8) === 0);
    const channels = view.getUint16(sample.start + 16);
    const rate = view.getUint16(sample.start + 24);
    check(rate === scale && [1, 2].includes(channels));
    const esds = get(sample, 'esds', 28);
    function descriptor(at, tag) {
      check(data[at++] === tag);
      let size = 0;
      for (let i = 0; i < 4; i++) {
        const n = data[at++];
        size = size * 128 + (n & 127);
        if (!(n & 128)) {
          check(size > 0 && at + size <= esds.end);
          return { at, size };
        }
      }
      throw Error('descriptor');
    }
    const es = descriptor(esds.start + 4, 3);
    check(data[es.at + 2] === 0);
    const dec = descriptor(es.at + 3, 4);
    check(data[dec.at] === 64);
    const info = descriptor(dec.at + 13, 5);
    const description = data.slice(info.at, info.at + info.size);
    check(description.length <= 32 && [2, 5].includes(description[0] >> 3));
    config = { codec: 'aac', sampleRate: rate, numberOfChannels: channels, description };
    if ([...children(track)].some((b) => b.type === 'edts')) {
      const edit = get(get(track, 'edts'), 'elst').start;
      check(data[edit] === 0 && u32(edit + 4) === 1);
      skip = u32(edit + 12);
      check(skip < scale * 0.25);
    }
  } else {
    const avcc = get(sample, 'avcC', 78);
    const description = data.subarray(avcc.start, avcc.end);
    const codec =
      'avc1.' + Array.from(description.subarray(1, 4), (b) => b.toString(16).padStart(2, '0')).join('');
    config = {
      codec,
      description,
      codedWidth: view.getUint16(sample.start + 24),
      codedHeight: view.getUint16(sample.start + 26),
    };
  }
  const stsz = get(table, 'stsz'),
    count = u32(stsz.start + 8),
    fixed = u32(stsz.start + 4);
  check(scale && count > 0 && count <= 18000 && (fixed > 0 || stsz.start + 12 + count * 4 <= stsz.end));
  const arr = Array.from({ length: count }, (_, idx) => ({
    size: fixed || u32(stsz.start + 12 + 4 * idx),
    time: 0,
    type: 'delta',
  }));
  function rows(name, length, each) {
    const { start, end } = get(table, name);
    const n = u32(start + 4);
    check(n <= count && start + 8 + n * length * 4 <= end);
    for (let i = 0; i < n; i++) each(start + 8 + i * length * 4, i, data[start]);
  }
  const runs = [];
  rows('stsc', 3, (p) => {
    check(u32(p + 8) === 1);
    runs.push({ from: u32(p) - 1, n: u32(p + 4) });
  });
  let sampleIndex = 0,
    run = 0;
  rows('stco', 1, (p, i) => {
    while (runs[run + 1]?.from <= i) run++;
    let offset = u32(p);
    check(runs[run].n + sampleIndex <= count);
    for (let j = 0; j < runs[run].n; j++) {
      const entry = arr[sampleIndex++];
      entry.offset = offset;
      offset += entry.size;
      check(offset <= data.length && entry.size > 0);
    }
  });
  check(sampleIndex === count);
  let dts = 0,
    origin = Infinity;
  for (const name of ['stts', 'ctts']) {
    if (name === 'ctts' && ![...children(table)].some((b) => b.type === 'ctts')) break;
    let i = 0;
    rows(name, 2, (p, _, version) => {
      const n = u32(p),
        value = version === 1 ? view.getInt32(p + 4) : u32(p + 4);
      check(n + i <= count);
      for (let j = 0; j < n; j++) {
        if (name === 'stts') {
          arr[i++].time = dts;
          dts += value;
        } else arr[i++].time += value;
      }
    });
    check(i === count);
  }
  if (!audio)
    rows('stss', 1, (p) => {
      const index = u32(p) - 1;
      check(index >= 0 && index < count);
      arr[index].type = 'key';
    });
  for (const s of arr) origin = Math.min(origin, s.time);
  for (const s of arr) s.time = Math.round(((s.time - origin) * 1e6) / scale);
  if (audio) {
    // Drop complete priming packets and keep AAC intact, including stereo layout.
    const end = Math.round((dts * 1e6) / scale);
    for (let i = 0; i < arr.length; i++) arr[i].duration = (arr[i + 1]?.time ?? end) - arr[i].time;
    while (arr.length > 1 && arr[0].time + arr[0].duration / 2 < (skip * 1e6) / scale) arr.shift();
    const zero = arr[0].time;
    for (const entry of arr) entry.time -= zero;
    return { arr, config, duration: (end - zero) / 1e6, data };
  }
  return { arr, config, duration: dts / scale };
}
export async function frames(file, v, signal) {
  if (!globalThis.VideoDecoder || !globalThis.VideoEncoder || file.size > 65000000) return;
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const { arr, config, duration } = videoTrack(data);
  if (
    config.codedWidth !== v.videoWidth ||
    config.codedHeight !== v.videoHeight ||
    Math.abs(duration - v.duration) > 0.13
  )
    return;
  if (!(await VideoDecoder.isConfigSupported(config)).supported) return;
  const queue = [];
  let current,
    index = 0,
    done = false,
    error;
  const decoder = new VideoDecoder({ output: (frame) => queue.push(frame), error: (e) => (error = e) });
  decoder.configure(config);
  async function next() {
    const started = performance.now();
    while (!queue.length) {
      signal.throwIfAborted();
      if (error || performance.now() - started > 6000) throw error || Error('decode');
      if (done) break;
      if (index === arr.length) {
        await decoder.flush();
        done = true;
        break;
      }
      while (decoder.decodeQueueSize < 5 && index < arr.length) {
        const s = arr[index++];
        decoder.decode(
          new EncodedVideoChunk({
            type: s.type,
            timestamp: s.time,
            data: data.subarray(s.offset, s.offset + s.size),
          }),
        );
      }
      if (!queue.length) await new Promise((r) => setTimeout(r, 2));
    }
  }
  return {
    audio() {
      try {
        const track = videoTrack(data, true);
        if (Math.abs(track.duration - duration) < 0.16) return track;
      } catch {}
    },
    async at(t) {
      await next();
      while (queue.length && (!current || queue[0].timestamp <= t * 1e6 + 1500)) {
        current?.close();
        current = queue.shift();
        await next();
      }
      if (!current) throw Error('no frames');
      return current;
    },
    close() {
      current?.close();
      if (decoder.state !== 'closed') decoder.close();
      for (const frame of queue) frame.close();
    },
  };
}
