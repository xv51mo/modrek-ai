import { score } from './score.js?v=4';
import { prepareEdit, editTiming, clipSize, renderEdit, bindEditor } from './editor.js?v=4';
import { montage } from './cut.js?v=4';
import { loadModel, ready, unload } from './local-chat.js?v=6';
import { exactScript, fullText, makeIdea, chat, hasSecret } from './desk.js?v=6';
import { prepare, overlay } from './motion.js?v=4';
import { produce, timing, soundtrack, wave } from './export.js?v=4';
import { readClip, matchCuts } from './reference.js?v=4';
const $ = (id) => document.getElementById(id);
const settings = {
  deviceDraft: false,
  online: true,
  look: 'auto',
  voice: 'silent',
  logo: './watad/mark.svg',
};
let active, plan, toastTimer, file, resetLogo, pendingIdea;
try {
  const saved = JSON.parse(localStorage.getItem('watad-preferences') || '{}');
  settings.deviceDraft = saved.deviceDraft === true;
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
let useCloud = cloud;
const buttons = [...document.querySelectorAll('[data-mode]')];
const input = $('promptInput'),
  player = $('videoPlayer'),
  canvas = $('renderCanvas');
let mode = 'idea',
  planMode,
  history = [],
  savedInputs = {},
  clip;
const closeEditor = bindEditor(() => plan, run);
const config = {
  idea: ['شنو نصنع اليوم', 'اكتب موضوع، سؤال، قصة أو إعلان حتى لو بكلمتين…', 'إنشاء فيديو من فكرة', ''],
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
  refreshIdea();
  if (!cloud) $('privateLink').hash = mode;
  report();
  closeEditor();
  panel(false);
  ideas(false);
  clipChoice();
}
function refreshIdea() {
  const idea = mode === 'idea';
  $('privateIdea').hidden = cloud || !idea || !input.value.trim();
  $('ideaReview').hidden = !idea || !pendingIdea || pendingIdea.prompt !== input.value.trim();
  if (!$('ideaReview').hidden) $('resultSection').hidden = true;
}
function closeReview() {
  pendingIdea?.value.pages?.forEach((p) => p?.image?.close());
  pendingIdea = undefined;
  $('ideaReview').hidden = true;
  $('reviewBody').value = '';
  $('reviewLinks').replaceChildren();
}
function offerReview(next, prompt) {
  pendingIdea = { value: next, prompt };
  const original = next.basis === 'brief';
  $('reviewHeading').textContent = original ? 'نصّك الأصلي' : 'راجع السكربت';
  $('reviewLabel').textContent = original ? 'عدّل النص اللي تريد يظهر بالفيديو' : 'السكربت';
  $('reviewBody').value = original ? prompt : fullText(next);
  $('reviewNote').textContent =
    next.warning +
    (original && !cloud
      ? ' للكتابة بالذكاء الاصطناعي، اختار «انقل فكرتي لـ Gemini الخاص» بحساب المالك.'
      : '');
  $('acceptReview').textContent = original ? 'حرّك هذا النص فقط' : 'إنتاج الفيديو';
  $('reviewEvidence').hidden = !next.sources.length;
  $('reviewEvidence').open = false;
  references($('reviewLinks'), next.sources, next.report, !!next.found);
  refreshIdea();
  $('ideaReview').scrollIntoView({ block: 'nearest' });
}
$('hideReview').onclick = () => {
  closeReview();
  input.focus();
};
$('rewriteIdea').onclick = () => run();
$('ideaReview').onsubmit = (e) => {
  e.preventDefault();
  if (active || !pendingIdea || pendingIdea.prompt !== input.value.trim()) return;
  const body = $('reviewBody').value;
  if (!body.trim() || hasSecret(body))
    return report(!body.trim() ? 'اكتب النص أولاً' : 'احذف أي مفتاح خاص من النص.');
  const next = pendingIdea.value;
  const revised = body !== fullText(next) || next.basis === 'brief';
  pendingIdea = undefined;
  closeReview();
  if (revised) {
    next.pages.forEach((p) => p?.image?.close());
    run({ ...exactScript(body), caption: '' });
  } else run({ ...next, review: false });
};
input.addEventListener('input', refreshIdea);
// Explicit transfer only. A URL fragment is not sent with the initial HTTP
// request. The owner reviews the imported text before making any model call.
$('privateIdea').onclick = () => {
  const value = input.value.trim();
  if (!value || active || cloud || mode !== 'idea') return;
  if (hasSecret(value)) return report('احذف أي مفتاح خاص من النص.');
  const link = new URL($('privateLink').href);
  link.hash = 'idea=' + encodeURIComponent(value);
  location.assign(link.href);
};
function working(flag) {
  for (const b of [
    ...buttons,
    ...document.querySelectorAll('#clipTools input,#clipTools select,#discussion button,#discussion input'),
    ...[
      'generateBtn',
      'openSettingsBtn',
      'reproduceBtn',
      'acceptReview',
      'rewriteIdea',
      'privateIdea',
      'editCuts',
      'cutSave',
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
  $('musicLabel').hidden = !style || settings.voice !== 'silent';
  $('muteClip').parentElement.hidden = style && (settings.voice !== 'silent' || $('musicClip').checked);
  input.placeholder = style ? 'الصق سكربتك حتى نركّبه على نفس اللقطات…' : config.clip[1];
  $('modeNote').textContent = style
    ? settings.voice !== 'silent'
      ? 'صوت الإعدادات يحلّ محلّ الصوت الأصلي.'
      : 'نحتفظ باللقطات والتوقيت. قد تبقى كتابة الأصل.'
    : 'النص ينضاف فوق اللقطات، بدون قصّ الصورة';
}
$('musicClip').onchange = clipChoice;
$('clipMode').onchange = () => {
  closeEditor();
  clipChoice();
  if (planMode === 'clip') {
    planMode = null;
    $('resultSection').hidden = true;
  }
};
$('clipFile').onchange = () => {
  closeEditor();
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
  if (open) closeEditor();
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
  $('editCuts').hidden = !next.anchors;
  $('resultSection').classList.toggle('clipResult', mode === 'clip');
  $('resultSection').classList.toggle('wide', canvas.width >= canvas.height);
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
  body.dir = 'auto';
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
  $('chatSearch').checked = false;
  $('messages').replaceChildren();
  input.value = '';
  report();
};
function refreshChat() {
  $('cloudChat').hidden = cloud;
  $('deviceIntro').hidden = useCloud || ready();
  $('switchBrain').hidden = !cloud;
  $('switchBrain').textContent = useCloud ? 'نموذج الجهاز' : 'العودة إلى Gemini';
  $('chatStatus').textContent = useCloud ? 'Gemini · محادثة خاصة' : 'Qwen3 · على جهازك';
  $('searchLabel').hidden = !useCloud;
}
$('switchBrain').onclick = () => {
  if (active) return;
  // Never include private on-device conversations in a request to a provider.
  if (!useCloud && history.length) {
    const draft = input.value;
    $('newChat').click();
    input.value = draft;
    toast('بدأنا محادثة جديدة للحفاظ على خصوصية رسائلك المحلية');
  }
  useCloud = !useCloud;
  $('chatSearch').checked = false;
  refreshChat();
  report();
};
$('loadBrain').onclick = async () => {
  if (active) return;
  active = new AbortController();
  working(true);
  report();
  try {
    await loadModel(active.signal, stage);
    refreshChat();
    input.focus();
  } catch (e) {
    if (!active.signal.aborted) report(e.message);
  } finally {
    active = null;
    working(false);
  }
};
async function converse(text, signal) {
  if (!useCloud && !ready()) {
    $('loadBrain').focus();
    throw Error('اضغط «تحميل وتشغيل» حتى يجاوبك نموذج الجهاز، أو افتح محادثة Gemini الخاصة.');
  }
  const past = history.slice();
  const pending = message('user', text);
  input.value = '';
  const response = document.createElement('div');
  response.className = 'message pending';
  response.textContent = '…';
  $('messages').append(response);
  $('messages').scrollTop = $('messages').scrollHeight;
  stage(useCloud && $('chatSearch').checked ? 'أجهّز الرد مع البحث…' : 'أكتب الرد…');
  $('pipelineWrap').scrollIntoView({ block: 'nearest' });
  try {
    const result = await chat(text, past, $('chatSearch').checked, useCloud, signal, (part) => {
      const panel = $('messages');
      const atEnd = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 36;
      response.textContent = part || '…';
      if (atEnd) panel.scrollTop = panel.scrollHeight;
    });
    signal.throwIfAborted();
    response.remove();
    message('assistant', result.answer, result.sources);
  } catch (e) {
    pending.remove();
    history.pop();
    input.value = text;
    if (useCloud && !signal.aborted)
      throw Error(
        (/[؀-ۿ]/.test(e.message) ? e.message : 'تعذّر الاتصال بـ Gemini.') +
          ' رسالتك محفوظة، تگدر تعيد الإرسال أو تختار «نموذج الجهاز».',
      );
    throw e;
  } finally {
    response.remove();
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
  if (mode === 'idea' && !existing) closeReview();
  active = new AbortController();
  const { signal } = active;
  const onClip = mode === 'clip' && $('clipMode').value === 'overlay';
  const edit = mode === 'clip' && !onClip;
  const mute = $('muteClip').checked;
  const music = edit && settings.voice === 'silent' && $('musicClip').checked;
  const originalAudio = edit && settings.voice === 'silent' && !mute && !music;
  let ctx,
    source,
    exporting = false;
  report();
  working(true);
  closeEditor();
  panel(false);
  ideas(false);
  player.pause();
  $('original').pause();
  input.blur();
  try {
    if (mode === 'chat') return await converse(text.trim(), signal);
    if (ready() && (mode !== 'idea' || existing)) {
      await unload();
      refreshChat();
    }
    if ((onClip ? !mute : music || originalAudio || settings.voice !== 'silent') && window.AudioContext) {
      ctx = new AudioContext();
      ctx.resume().catch(() => {});
    }
    stage('أجهّز المشاهد…');
    $('pipelineWrap').scrollIntoView({ block: 'nearest' });
    let next = existing;
    if (!next) {
      if (mode === 'idea') {
        stage(settings.online ? 'أبحث وأراجع المعلومات…' : 'أراجع مكتبة وتد…');
        try {
          next = await makeIdea(text.trim(), settings.online, cloud, signal, stage, settings.deviceDraft);
        } finally {
          if (ready()) {
            await unload();
            refreshChat();
          }
        }
      } else next = exactScript(text);
    }
    signal.throwIfAborted();
    if (mode === 'idea' && !existing && next.review) return offerReview(next, text.trim());
    if (mode === 'clip') {
      source = await readClip(clip, signal);
      if (edit) {
        stage('أحدّد القصّات ومكان النص…');
        await prepareEdit(next, fullText(next), source.video, signal, stage, clip);
      }
    }
    let sound,
      notice = '';
    if (!onClip && settings.voice !== 'silent') {
      if (!ctx) throw Error('الصوت غير مدعوم على هالجهاز.');
      stage('أجهّز الصوت على جهازك…');
      try {
        sound = await soundtrack(
          ctx,
          next.scenes.filter((s) => s.line.trim()),
          settings.voice === 'file' ? file : null,
          signal,
          (msg) => stage(msg),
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
      : edit
        ? editTiming(next, sound)
        : timing(next.scenes, sound);
    const duration = cuts.at(-1);
    if (music) {
      if (!ctx) throw Error('الصوت غير متاح بهالمتصفح.');
      sound = score(ctx, cuts);
    }
    if (edit)
      notice = [
        notice,
        next.reference.profile === 'launch'
          ? 'مونتاج الإعلان · العناوين مركّبة على اللقطات الأصلية.'
          : 'توزيع تلقائي للنص فوق اللقطات. الكتابة المدمجة تبقى ظاهرة.',
        music ? 'موسيقى ومؤثرات بدون كلام.' : sound ? 'التوقيت يتبع الصوت الجديد.' : '',
      ]
        .filter(Boolean)
        .join(' ');
    if (duration < next.scenes.length * 0.35)
      throw Error('الفيديو أو التسجيل قصير جداً لهذا النص. اختار ملف أطول.');
    const logo = $('brandLogoImg');
    const renderer = onClip
      ? await overlay(next, logo, $('clipLogo').checked)
      : edit
        ? await montage(next, logo, $('clipLogo').checked)
        : await prepare(next, logo, settings.look);
    signal.throwIfAborted();
    canvas.width = 1080;
    canvas.height = 1920;
    if (source) clipSize(canvas, source.video);
    const g = canvas.getContext('2d', { alpha: false });
    const draw = (t) => renderer(g, t, cuts);
    if (!source) draw(0);
    if (plan?.pages !== next.pages) plan?.pages.forEach((p) => p?.image?.close());
    plan = next;
    planMode = mode;
    showDraft(plan, sound, notice);
    exporting = true;
    stage('أصدّر الموشن…');
    const video = source
      ? await renderEdit({
          video: source.video,
          clip,
          canvas,
          plan: onClip ? { anchors: cuts } : next,
          cuts,
          ctx,
          sound,
          originalAudio: onClip ? !mute : originalAudio,
          signal,
          render: renderer,
        })
      : await produce(canvas, duration, draw, ctx, sound, signal, () => {});
    signal.throwIfAborted();
    const ext = video.type.includes('mp4') ? 'mp4' : 'webm';
    const link = $('downloadVideoBtn');
    changeFile(link.id, video);
    link.textContent = 'تحميل الفيديو · ' + ext.toUpperCase();
    link.download = 'watad.' + ext;
    if (!source) {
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
  run({
    ...plan,
    anchors: undefined,
    scenes: revised.scenes,
    headline,
    edited: true,
    caption: $('caption').value.trim(),
  });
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
    'المحادثة والأفكار عند تفعيل البحث تستخدم Gemini من حصّتك. إذا ما توفّرت مراجع، نجرّب ويكيبيديا للمواضيع المعلوماتية. محادثة الجهاز تبقى محلية.';
  document.querySelector('#settings a').href = 'https://xv51mo.github.io/modrek-ai/modrek.html';
}
refreshChat();
setMode(buttons.some((b) => b.dataset.mode === location.hash.slice(1)) ? location.hash.slice(1) : 'idea');
if (cloud && location.hash.startsWith('#idea=')) {
  const raw = location.hash.slice(6);
  window.history.replaceState(null, '', location.pathname + '#idea');
  try {
    const text = decodeURIComponent(raw);
    if (text && !hasSecret(text)) {
      input.value = text;
      refreshIdea();
      toast('وصلت فكرتك. راجعها واضغط إنشاء.');
    }
  } catch {
    report('تعذّر نقل النص. الصق فكرتك هنا.');
  }
}
function ideas(show) {
  $('ideas').hidden = !show;
  $('extras').setAttribute('aria-expanded', String(show));
}
$('extras').onclick = () => ideas($('ideas').hidden);
for (const el of document.querySelectorAll('#ideas button'))
  el.onclick = () => {
    $('promptInput').value = el.textContent;
    refreshIdea();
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
  $('deviceDraft').checked = settings.deviceDraft;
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
  Object.assign(settings, {
    deviceDraft: $('deviceDraft').checked,
    online: $('online').checked,
    voice,
    look: $('look').value,
    logo,
  });
  $('brandLogoImg').src = logo;
  $('settingsModal').close();
  clipChoice();
  try {
    localStorage.setItem('watad-preferences', JSON.stringify(settings));
    toast(plan ? 'تم الحفظ، أعد إنتاج الفيديو لتطبيق التغييرات' : 'تم الحفظ');
  } catch {
    toast('الإعدادات لهذه الجلسة فقط');
  }
};
