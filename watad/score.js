// Original instrumental written for the edit. Synthesize in an AudioBuffer so both
// WebCodecs and real-time exports get the same cue-accurate mix, without network assets.
const sr = 44100,
  tau = Math.PI * 2;
const pitch = (n) => 440 * 2 ** ((n - 69) / 12);
export function score(ctx, cuts) {
  const duration = cuts.at(-1);
  if (duration > 180) throw Error('الموسيقى متاحة للمقاطع لحدّ ٣ دقائق.');
  const buffer = ctx.createBuffer(1, Math.ceil(sr * duration), sr);
  const data = buffer.getChannelData(0);
  let seed = 115;
  const noise = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 2147483648 - 1;
  function paint(start, length, fn) {
    const offset = Math.round(start * sr),
      n = Math.min(data.length - offset, Math.ceil(length * sr));
    for (let i = Math.max(0, -offset); i < n; i++) {
      const t = i / sr;
      data[offset + i] += fn(t, t / length) * Math.min(1, (n - i) / 320);
    }
  }
  function keys(start, note, volume, length = 1.8) {
    const f = pitch(note) * tau;
    paint(start, length, (t) => {
      const env = (1 - Math.exp(-t * 190)) * Math.exp(-t * 3.15);
      return (
        volume *
        env *
        (Math.sin(f * t + 0.83 * Math.exp(-t * 6) * Math.sin(2 * f * t)) +
          0.24 * Math.sin(2.003 * f * t) +
          0.12 * Math.sin(0.5 * f * t))
      );
    });
  }
  const chords = [
    [62, 66, 69, 73],
    [59, 62, 66, 69],
    [55, 59, 62, 66],
    [57, 61, 64, 71],
  ];
  const beat = 0.5;
  const start = duration > 30 ? 10.5 : Math.min(2, duration * 0.1);
  for (let i = 0; i < duration / beat; i++) {
    const t = i * beat,
      chord = chords[Math.floor(i / 4) % 4];
    if (i % 4 === 0) chord.forEach((n, k) => keys(t + 0.032 * k, n, 0.075));
    if (t < start || t > duration - 3) continue;
    if (i % 4 === 0 || i % 4 === 2 || i % 8 === 7) {
      const f = pitch(chord[0] - 24) * tau;
      paint(t, 0.45, (x) => 0.17 * Math.sin(f * x) * (1 - Math.exp(-x * 95)) * Math.exp(-x * 6));
      paint(
        t,
        0.29,
        (x) => 0.32 * Math.sin(tau * (52 * x + 1.45 * (1 - Math.exp(-41 * x)))) * Math.exp(-x * 17),
      );
    }
    if (i % 2)
      paint(
        t,
        0.14,
        (x) => 0.1 * noise() * Math.exp(-x * 27) + 0.09 * Math.sin(1194 * x) * Math.exp(-x * 34),
      );
    paint(t + 0.263, 0.065, (x) => 0.055 * noise() * Math.exp(-x * 64));
    if (i % 4 === 1 || i % 4 === 3) keys(t + 0.25, chord[(i + 1) % 3] + 12, 0.056, 0.53);
  }
  for (let i = 1; i < cuts.length - 1; i++) {
    const t = cuts[i];
    if (i % 3 === 0 || i === 1) {
      let low = 0;
      paint(t - 0.33, 0.6, (x, p) => {
        low += 0.18 * (noise() - low);
        return 0.24 * low * Math.sin(Math.PI * p) ** 3;
      });
    }
    keys(t, [81, 78, 76, 73, 74][i % 5], 0.064, 0.24);
    paint(t, 0.038, (x) => 0.09 * Math.sin(5100 * x) * Math.exp(-x * 114));
  }
  keys(duration - 2.4, 78, 0.11);
  keys(duration - 2.19, 81, 0.105);
  keys(duration - 1.96, 86, 0.09);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.tanh(data[i] * 1.35) * Math.min(1, (data.length - i) / sr / 0.76);
  return { buffer };
}
