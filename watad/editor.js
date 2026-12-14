import { frames } from './frames.js?v=4';
import { fitLaunch, phrases, montage, sceneIndex, sourceTime } from './cut.js?v=4';
import { analyse, matchCuts, shotLayout, remix } from './reference.js?v=4';
import { produce, timing } from './export.js?v=4';

export async function prepareEdit(next, text, video, signal, stage, clip) {
  const ref = next.reference || (await analyse(video, signal, () => {}, clip));
  next.reference = ref;
  if (!next.anchors) {
    if (ref.profile === 'launch') {
      next.scenes = fitLaunch(text);
      next.anchors = [...next.scenes.map((s) => s.time), ref.duration];
    } else {
      next.scenes = phrases(text, ref.duration);
      next.anchors = matchCuts(next.scenes, ref);
      next.scenes.forEach(
        (s, i) => (s.layout = shotLayout(ref.samples, next.anchors[i], next.anchors[i + 1])),
      );
    }
  }
  stage(ref.profile === 'launch' ? 'أركّب العناوين على لقطات الإعلان…' : 'أضبط الحركة والنص على كل لقطة…');
}
export function editTiming(plan, sound) {
  if (!sound) return plan.anchors;
  // When the voice track is replaced, retime the picture, including text-free B-roll.
  const narration = plan.scenes.map((s, i) => ({ ...s, i })).filter((s) => s.line.trim());
  const cuts = timing(narration, sound);
  const grid = plan.anchors;
  const output = [...grid];
  const points = [0, ...narration.slice(1).map((s) => s.i), plan.scenes.length];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    for (let j = a; j < b; j++)
      output[j] = cuts[i] + ((cuts[i + 1] - cuts[i]) * (grid[j] - grid[a])) / (grid[b] - grid[a]);
  }
  output[grid.length - 1] = cuts.at(-1);
  return output;
}
export function clipSize(canvas, v) {
  const k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  canvas.width = Math.max(2, Math.round((v.videoWidth * k) / 2) * 2);
  canvas.height = Math.max(2, Math.round((v.videoHeight * k) / 2) * 2);
}
export async function renderEdit({
  video,
  clip,
  canvas,
  plan,
  cuts,
  ctx,
  sound,
  originalAudio,
  signal,
  render,
}) {
  const duration = cuts.at(-1);
  const g = canvas.getContext('2d', { alpha: false });
  let decoder;
  const draw = async (t) => {
    const at = sourceTime(cuts, plan.anchors, t);
    const frame = await decoder.at(at);
    signal.throwIfAborted();
    g.drawImage(frame, 0, 0, canvas.width, canvas.height);
    render(g, t, cuts);
  };
  const fallback = () => {
    if (sound)
      return remix(video, canvas, render, ctx, true, signal, () => {}, {
        sound,
        cuts,
        anchors: plan.anchors,
      });
    return remix(
      video,
      canvas,
      (g, t) => render(g, t, cuts),
      ctx,
      !originalAudio,
      signal,
      () => {},
    );
  };
  decoder = await frames(clip, video, signal).catch(() => null);
  if (!decoder) {
    signal.throwIfAborted();
    return fallback();
  }
  try {
    signal.throwIfAborted();
    let audio = sound;
    if (originalAudio) {
      const aac = decoder.audio();
      if (aac) audio = { aac };
      else {
        if (!ctx || !window.AudioEncoder) return await fallback();
        try {
          audio = { buffer: await ctx.decodeAudioData(await clip.arrayBuffer()) };
        } catch {
          signal.throwIfAborted();
          return await fallback();
        }
      }
    }
    return await produce(canvas, duration, draw, ctx, audio, signal, () => {}, fallback);
  } finally {
    decoder.close();
  }
}

const $ = (id) => document.getElementById(id);
export function bindEditor(getPlan, rerun, onChange = () => {}) {
  const form = $('cutPanel'),
    view = $('cutFrame'),
    cursor = $('cutCursor'),
    video = $('original');
  let list = [],
    index = -1,
    plan,
    paint,
    rev = 0;
  function preview() {
    if (!paint || form.hidden || video.readyState < 2) return;
    const g = view.getContext('2d', { alpha: false });
    g.drawImage(video, 0, 0, view.width, view.height);
    paint(g, +cursor.value, plan.anchors);
  }
  function select(i, move = true) {
    index = i;
    const scene = list[i];
    $('cutList').value = i;
    $('cutLine').value = scene.line;
    $('cutPlace').value = scene.position || 'auto';
    $('cutEffect').value = scene.effect || 'auto';
    $('cutStart').value = plan.anchors[i].toFixed(3);
    $('cutStart').disabled = !i;
    $('cutStart').min = i ? plan.anchors[i - 1] + 0.12 : 0;
    $('cutStart').max = plan.anchors[i + 1] - 0.12;
    if (move) cursor.value = (plan.anchors[i] + plan.anchors[i + 1]) / 2;
    seekFrame();
  }
  function seekFrame() {
    $('cutTime').textContent = (+cursor.value).toFixed(2) + ' ث';
    video.currentTime = +cursor.value;
  }
  async function refresh() {
    const token = ++rev;
    const value = await montage(plan, $('brandLogoImg'), $('clipLogo').checked);
    if (token !== rev) return;
    paint = value;
    preview();
  }
  video.addEventListener('seeked', preview);
  function close() {
    form.hidden = true;
    paint = null;
    rev++;
    $('editCuts').setAttribute('aria-expanded', 'false');
  }
  $('editCuts').onclick = async () => {
    if (!form.hidden) return close();
    const saved = getPlan();
    if (!saved?.anchors || video.readyState < 2) return;
    $('videoPlayer').pause();
    video.pause();
    $('editScriptPanel').hidden = true;
    $('toggleEditScriptBtn').setAttribute('aria-expanded', 'false');
    list = saved.scenes.map((s) => ({ ...s }));
    plan = { ...saved, scenes: list, anchors: [...saved.anchors] };
    clipSize(view, video);
    $('cutList').replaceChildren(
      ...list.map((s, i) => new Option(i + 1 + ' · ' + (s.line.trim().slice(0, 40) || 'لقطة بلا نص'), i)),
    );
    cursor.max = plan.anchors.at(-1) - 0.004;
    form.hidden = false;
    $('editCuts').setAttribute('aria-expanded', 'true');
    select(0);
    await refresh();
    form.scrollIntoView({ block: 'nearest' });
  };
  $('cutList').onchange = () => select(+$('cutList').value);
  cursor.oninput = () => {
    const i = sceneIndex(plan.anchors, +cursor.value);
    if (i !== index) select(i, false);
    else seekFrame();
  };
  $('cutStart').onchange = () => {
    if (!$('cutStart').checkValidity() || !index) return;
    plan.anchors[index] = +$('cutStart').value;
    onChange(plan);
    select(index);
  };
  for (const id of ['cutLine', 'cutPlace', 'cutEffect'])
    $(id).oninput = () => {
      Object.assign(list[index], {
        line: $('cutLine').value,
        position: $('cutPlace').value,
        effect: $('cutEffect').value,
      });
      onChange(plan);
      refresh();
    };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!list.some((s) => s.line.trim())) {
      $('cutLine').focus();
      return;
    }
    for (let i = 1; i < list.length; i++)
      if (list[i - 1].line && list[i].line && !/\s$/u.test(list[i - 1].line) && !/^\s/u.test(list[i].line))
        list[i - 1].line += ' ';
    close();
    rerun(plan);
  };
  return close;
}
