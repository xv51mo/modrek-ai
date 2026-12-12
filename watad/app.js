import { exactScript, fullText, makeIdea, chat, hasSecret } from './desk.js?v=3';
import { prepare, overlay } from './motion.js?v=3';
import { produce, timing, soundtrack, wave } from './export.js?v=3';
import { readClip, analyse, matchCuts, remix } from './reference.js?v=3';
const $ = (id) => document.getElementById(id);
const settings = { online: true, look: 'auto', voice: 'silent', logo: './watad/mark.svg' };
let active, plan, toastTimer, file, resetLogo;
try {
  const saved = JSON.parse(localStorage.getItem('watad-preferences') || '{}');
  if (saved.online === false) settings.online = false;
  if (['auto', 'night', 'print'].includes(saved.look)) settings.look = saved.look;
  if (saved.voice === 'kareem') settings.voice = 'kareem';
  if (/^data:image\/(?:jpeg|png|webp);base64,/.test(saved.logo)) settings.logo = saved.logo;
} catch {}
$('brandLogoImg').src = settings.logo;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3000);
}
function report(message = '') {
  $('error').textContent = message;
  $('error').hidden = !message;
  if (message) $('error').scrollIntoView({ block: 'nearest' });
}
function changeFile(id, blob) {
  const link = $(id);
  if (link.href) URL.revokeObjectURL(link.href);
  link.removeAttribute('href');
  link.hidden = !blob;
  if (blob) link.href = URL.createObjectURL(blob);
}
const cloud = document.documentElement.dataset.studio === 'private';
const buttons = [...document.querySelectorAll('[data-mode]')];
const input = $('promptInput'),
  player = $('videoPlayer'),
  canvas = $('renderCanvas');
let mode = 'idea',
  planMode,
  history = [],
  savedInputs = {},
  clip;
const config = {
  idea: ['شنو نصنع اليوم', 'اكتب فكرة حتى أبحث عنها وأكتب السكربت…', 'إنشاء فيديو من فكرة', ''],
  script: [
    'شنو السكربت',
    'الصق السكربت كامل، بكل تفاصيله…',
    'تحريك السكربت',
    'نصّك حرفياً، بدون بحث أو إضافات',
  ],
  clip: [
    'شلون نصمّمه',
    'اكتب النص اللي تريده يظهر فوق الفيديو…',
    'صمّم على الفيديو',
    'النسخة المصمّمة ملف جديد',
  ],
  chat: ['شنو ببالك', 'اكتب رسالتك…', 'إرسال', ''],
};
function stage(message) {
  $('stageDetail').textContent = message;
}
function setMode(next) {
  if (active) return;
  savedInputs[mode] = input.value;
  mode = next;
  player.pause();
  $('original').pause();
  document.body.dataset.view = mode;
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const [title, placeholder, label, note] = config[mode];
  document.querySelector('h1').firstChild.nodeValue = title;
  input.value = savedInputs[mode] || '';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  $('generateBtn').title = label;
  $('generateBtn').setAttribute('aria-label', label);
  $('modeNote').hidden = !note;
  $('modeNote').textContent = note;
  $('extras').hidden = mode !== 'idea';
  $('discussion').hidden = mode !== 'chat';
  $('clipTools').hidden = mode !== 'clip';
  $('resultSection').hidden = !plan || planMode !== mode;
  if (!cloud) $('privateLink').hash = mode;
  report();
  panel(false);
  ideas(false);
  clipChoice();
}
function working(flag) {
  for (const b of [
    ...buttons,
    ...document.querySelectorAll('#clipTools input,#clipTools select,#discussion button'),
    ...[
      'generateBtn',
      'openSettingsBtn',
      'reproduceBtn',
      'extras',
      'retry',
      'toggleEditScriptBtn',
      'newChat',
    ].map($),
  ])
    b.disabled = flag;
  input.readOnly = flag;
  $('pipelineWrap').hidden = !flag;
  $('composer').setAttribute('aria-busy', String(flag));
}
function clipChoice() {
  if (mode !== 'clip') return;
  const style = $('clipMode').value === 'style';
  $('overlayOptions').hidden = style;
  input.placeholder = style ? 'اكتب سكربت جديد نحرّكه على إيقاع الفيديو…' : config.clip[1];
  $('modeNote').textContent = style
    ? 'تقريب للألوان والقصّات، بدون اللقطات الأصلية'
    : 'النص ينضاف فوق اللقطات، بدون قصّ الصورة';
}
$('clipMode').onchange = clipChoice;
$('clipFile').onchange = () => {
  clip = $('clipFile').files[0];
  const video = $('original');
  video.pause();
  video.removeAttribute('src');
  changeFile('duplicate', clip);
  video.hidden = !clip;
  if (clip) {
    video.src = $('duplicate').href;
    $('duplicate').download = clip.name;
  }
  video.load();
  if (planMode === 'clip') {
    planMode = null;
    $('resultSection').hidden = true;
  }
  report();
};
function references(node, list, report = '', wiki = false) {
  node.replaceChildren();
  if (report) {
    const p = document.createElement('p');
    p.textContent = report;
    node.append(p);
  }
  const rows = wiki
    ? [...list, ['مساهمو ويكيبيديا · CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/']]
    : list;
  for (const [title, url] of rows) {
    if (!/^https:\/\//i.test(url)) continue;
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noreferrer noopener';
    a.target = '_blank';
    a.textContent = title;
    node.append(a);
  }
}
function panel(open) {
  $('editScriptPanel').hidden = !open;
  $('toggleEditScriptBtn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  $('editHookInput').parentElement.hidden = !!plan.literal;
  $('editHookInput').value = plan.headline;
  $('editVoiceInput').value = fullText(plan);
  $('caption').value = plan.caption;
  $('editScriptPanel').scrollIntoView({ block: 'nearest' });
}
function showDraft(next, sound, notice) {
  player.removeAttribute('src');
  player.load();
  player.hidden = true;
  canvas.hidden = false;
  changeFile('downloadVideoBtn');
  changeFile('downloadAudioBtn', sound ? wave(sound.buffer) : null);
  $('retry').hidden = true;
  $('sourceBtn').hidden = !next.sources.length;
  $('audioNotice').textContent = [next.warning, notice].filter(Boolean).join(' ');
  references($('sources'), next.sources, next.report, !!next.found);
  $('resultSection').hidden = false;
  $('pipelineWrap').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function message(role, text, sources = [], topic = '', warning = '') {
  const bubble = document.createElement('div');
  bubble.className = 'message ' + role;
  const body = document.createElement('p');
  body.textContent = text;
  bubble.append(body);
  if (warning) {
    const p = document.createElement('p');
    p.className = 'warning';
    p.textContent = warning;
    bubble.append(p);
  }
  if (sources.length) {
    const d = document.createElement('details'),
      summary = document.createElement('summary'),
      list = document.createElement('div');
    summary.textContent = 'المصادر';
    references(
      list,
      sources,
      '',
      sources.some((r) => r[1].includes('wikipedia.org')),
    );
    d.append(summary, list);
    bubble.append(d);
  }
  if (role === 'assistant') {
    const actions = document.createElement('div');
    actions.className = 'actions';
    const use = document.createElement('button');
    use.textContent = 'حوّله لفيديو';
    use.onclick = () => {
      savedInputs.script = text;
      setMode('script');
      input.focus();
    };
    const copy = document.createElement('button');
    copy.textContent = 'نسخ';
    copy.onclick = () => copyText(text);
    actions.append(use, copy);
    bubble.append(actions);
  }
  $('messages').append(bubble);
  history.push({ role, text, sources, topic });
  $('messages').scrollTop = $('messages').scrollHeight;
  return bubble;
}
$('newChat').onclick = () => {
  history = [];
  $('messages').replaceChildren();
  input.value = '';
  report();
};
async function converse(text, signal) {
  const past = history.slice();
  const pending = message('user', text);
  input.value = '';
  stage('أجهّز الجواب…');
  try {
    const result = await chat(text, past, settings.online, cloud, signal);
    signal.throwIfAborted();
    message('assistant', result.answer, result.sources, result.topic, result.warning);
  } catch (e) {
    pending.remove();
    history.pop();
    input.value = text;
    throw e;
  }
}
async function run(existing) {
  if (active) return;
  const text = input.value;
  if (!existing && !text.trim()) {
    input.focus();
    return toast('اكتب النص أولاً');
  }
  if (hasSecret(existing ? fullText(existing) : text)) return report('احذف أي مفتاح خاص من النص.');
  if (mode === 'clip' && !clip) return report('اختار فيديو من جهازك أولاً.');
  active = new AbortController();
  const { signal } = active;
  const onClip = mode === 'clip' && $('clipMode').value === 'overlay';
  const mute = $('muteClip').checked;
  let ctx,
    source,
    exporting = false;
  report();
  working(true);
  panel(false);
  ideas(false);
  player.pause();
  $('original').pause();
  input.blur();
  try {
    if (mode === 'chat') return await converse(text.trim(), signal);
    if ((onClip ? !mute : settings.voice !== 'silent') && window.AudioContext) {
      ctx = new AudioContext();
      ctx.resume().catch(() => {});
    }
    stage('أجهّز المشاهد…');
    $('pipelineWrap').scrollIntoView({ block: 'nearest' });
    let next = existing;
    if (!next) {
      if (mode === 'idea') {
        stage(settings.online ? 'أبحث وأراجع المعلومات…' : 'أراجع مكتبة وتد…');
        next = await makeIdea(text.trim(), settings.online, cloud, signal, () => stage('أرتّب السكربت…'));
      } else next = exactScript(text);
    }
    if (mode === 'clip') {
      source = await readClip(clip, signal);
      if (!onClip && !next.reference) {
        stage('أحلّل الألوان وإيقاع القصّات…');
        next.reference = await analyse(source.video, signal, () => {});
      }
    }
    let sound,
      notice = '';
    if (!onClip && settings.voice !== 'silent') {
      if (!ctx) throw Error('الصوت غير مدعوم على هالجهاز.');
      stage('أجهّز الصوت على جهازك…');
      try {
        sound = await soundtrack(ctx, next.scenes, settings.voice === 'file' ? file : null, signal, (msg) =>
          stage(msg),
        );
      } catch (e) {
        signal.throwIfAborted();
        if (settings.voice === 'file') throw Error('تعذّرت قراءة التسجيل. اختار ملف صالح أقصر من ٣ دقائق.');
        notice = 'تعذّر توليد صوت كريم. الفيديو صامت، تقدر تعيد المحاولة أو تضيف تسجيلك.';
      }
    }
    signal.throwIfAborted();
    const cuts = onClip
      ? matchCuts(next.scenes, { duration: source.video.duration, samples: [] })
      : next.reference && !sound
        ? matchCuts(next.scenes, next.reference)
        : timing(next.scenes, sound);
    const duration = cuts.at(-1);
    if (next.reference && sound) notice = 'وقت المشاهد يتبع الصوت، والألوان مأخوذة من الفيديو المرجعي.';
    if (duration < next.scenes.length * 0.35)
      throw Error('الفيديو أو التسجيل قصير جداً لهذا النص. اختار ملف أطول.');
    const logo = $('brandLogoImg');
    const renderer = onClip
      ? await overlay(next, logo, $('clipLogo').checked)
      : await prepare(next, logo, settings.look);
    signal.throwIfAborted();
    canvas.width = 1080;
    canvas.height = 1920;
    const g = canvas.getContext('2d', { alpha: false });
    const draw = (t) => renderer(g, t, cuts);
    if (!onClip) draw(0);
    if (plan?.pages !== next.pages) plan?.pages.forEach((p) => p?.image?.close());
    plan = next;
    planMode = mode;
    showDraft(plan, sound, notice);
    exporting = true;
    stage('أصدّر الموشن…');
    const video = onClip
      ? await remix(
          source.video,
          canvas,
          (_, t) => draw(t),
          ctx,
          mute,
          signal,
          () => {},
        )
      : await produce(canvas, duration, draw, ctx, sound, signal, () => {});
    signal.throwIfAborted();
    const ext = video.type.includes('mp4') ? 'mp4' : 'webm';
    const link = $('downloadVideoBtn');
    changeFile(link.id, video);
    link.textContent = 'تحميل الفيديو · ' + ext.toUpperCase();
    link.download = 'watad.' + ext;
    if (!onClip) {
      draw(Math.min(0.95, cuts[1] * 0.5));
      player.poster = canvas.toDataURL('image/jpeg', 0.85);
    } else player.removeAttribute('poster');
    player.src = link.href;
    player.hidden = false;
    canvas.hidden = true;
    player.load();
    toast('الفيديو جاهز للمعاينة');
  } catch (e) {
    if (exporting) $('retry').hidden = false;
    if (signal.aborted) toast('توقّف الطلب');
    else report(/[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر تنفيذ الطلب. جرّب مرة ثانية.');
  } finally {
    active = null;
    working(false);
    source?.close();
    ctx?.close().catch(() => {});
  }
}
$('editScriptPanel').onsubmit = (e) => {
  e.preventDefault();
  if (!$('editVoiceInput').value.trim()) return toast('اكتب السكربت أولاً');
  const revised = exactScript($('editVoiceInput').value);
  const headline = plan.literal ? revised.headline : $('editHookInput').value.trim() || revised.headline;
  if (!plan.literal) revised.scenes[0].title = headline;
  run({ ...plan, scenes: revised.scenes, headline, edited: true, caption: $('caption').value.trim() });
};
$('sourceBtn').onclick = () => $('citations').showModal();
$('copyCaptionBtn').onclick = () =>
  copyText(
    [
      fullText(plan),
      plan.caption,
      ...plan.sources.map(([title, url]) => title + ' ' + url),
      plan.found ? 'مساهمو ويكيبيديا، بتصرّف · https://creativecommons.org/licenses/by-sa/4.0/' : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
buttons.forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
if (cloud) {
  $('privateLink').removeAttribute('target');
  $('privateLink').removeAttribute('href');
  $('privateLink').lastChild.nodeValue = ' مساحة خاصة';
  $('privacy').textContent =
    'الأسئلة والأفكار تُرسل إلى Gemini للبحث والكتابة وقد تُحتسب من حصّتك. في حال تعذّره نستخدم ويكيبيديا ومكتبة وتد.';
  document.querySelector('#settings a').href = 'https://xv51mo.github.io/modrek-ai/modrek.html';
}
$('chatStatus').textContent = cloud ? 'مساعد Gemini الخاص' : 'مساعد وتد للبحث والتلخيص';
setMode(
  cloud && buttons.some((b) => b.dataset.mode === location.hash.slice(1)) ? location.hash.slice(1) : 'idea',
);
function ideas(show) {
  $('ideas').hidden = !show;
  $('extras').setAttribute('aria-expanded', String(show));
}
$('extras').onclick = () => ideas($('ideas').hidden);
for (const el of document.querySelectorAll('#ideas button'))
  el.onclick = () => {
    $('promptInput').value = el.textContent;
    ideas(false);
    $('promptInput').focus();
  };
$('composer').onsubmit = (e) => {
  e.preventDefault();
  run();
};
$('promptInput').onkeydown = (e) => {
  if (
    mode !== 'script' &&
    mode !== 'clip' &&
    e.key === 'Enter' &&
    !matchMedia('(pointer:coarse)').matches &&
    !e.shiftKey &&
    !e.isComposing
  ) {
    e.preventDefault();
    run();
  }
};
$('retry').onclick = () => run(plan);
$('cancel').onclick = () => active?.abort();
$('toggleEditScriptBtn').onclick = () => panel($('editScriptPanel').hidden);
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('تم النسخ');
  } catch {
    const el = document.createElement('textarea');
    el.value = text;
    document.body.append(el);
    el.select();
    try {
      if (!document.execCommand('copy')) throw Error();
      toast('تم النسخ');
    } catch {
      prompt('انسخ النص', text);
    }
    el.remove();
  }
}
function voiceMode() {
  $('modelNote').hidden = $('voice').value !== 'kareem';
  $('recording').hidden = $('voice').value !== 'file';
}
$('openSettingsBtn').onclick = () => {
  resetLogo = false;
  $('settingError').textContent = '';
  $('logoFile').value = '';
  $('audioFile').value = '';
  $('online').checked = settings.online;
  $('look').value = settings.look;
  $('voice').value = settings.voice;
  voiceMode();
  $('settingsModal').showModal();
};
$('voice').onchange = voiceMode;
$('restore').onclick = () => {
  resetLogo = true;
  $('logoFile').value = '';
  $('settingError').textContent = 'راح يرجع شعار وتد بعد الحفظ.';
};
$('cancelSettingsBtn').onclick = $('closeSettingsBtn').onclick = () => $('settingsModal').close();
$('settings').onsubmit = async (e) => {
  e.preventDefault();
  const input = $('logoFile').files[0],
    voice = $('voice').value;
  const audio = voice === 'file' ? $('audioFile').files[0] || file : null;
  if (voice === 'file' && !audio) {
    $('settingError').textContent = 'اختار تسجيل أولاً.';
    return;
  }
  let logo = resetLogo ? './watad/mark.svg' : settings.logo;
  if (input) {
    try {
      if (input.size > 3000000 || !/^image\/(jpeg|png|webp)$/.test(input.type)) throw Error();
      logo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(input);
      });
      const image = new Image();
      image.src = logo;
      await image.decode();
    } catch {
      $('settingError').textContent = 'اختار صورة JPG أو PNG أو WebP بحجم أقل من ٣ ميغابايت.';
      return;
    }
  }
  file = audio;
  Object.assign(settings, { online: $('online').checked, voice, look: $('look').value, logo });
  $('brandLogoImg').src = logo;
  $('settingsModal').close();
  try {
    localStorage.setItem('watad-preferences', JSON.stringify(settings));
    toast(plan ? 'تم الحفظ، أعد إنتاج الفيديو لتطبيق التغييرات' : 'تم الحفظ');
  } catch {
    toast('الإعدادات لهذه الجلسة فقط');
  }
};
