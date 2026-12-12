import { intent, research, draft, revise, polish } from './writer.js?v=2';
import { prepare } from './motion.js';
import { produce, timing, soundtrack, wave } from './export.js?v=2';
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
function stage(n, pct, message) {
  [...document.querySelectorAll('.steps span')].forEach((el, i) => el.classList.toggle('active', i === n));
  $('pctLabel').textContent = Math.round(pct) + '%';
  $('progressBar').value = pct;
  if ($('stageDetail').textContent !== message) $('stageDetail').textContent = message;
}
function report(message = '') {
  $('error').textContent = message;
  $('error').hidden = !message;
  if (message) $('error').scrollIntoView({ block: 'nearest' });
}
function working(flag) {
  for (const id of [
    'generateBtn',
    'openSettingsBtn',
    'reproduceBtn',
    'extras',
    'retry',
    'toggleEditScriptBtn',
  ])
    $(id).disabled = flag;
  $('promptInput').readOnly = flag;
  $('pipelineWrap').hidden = !flag;
}
function changeFile(id, blob) {
  const link = $(id);
  if (link.href) URL.revokeObjectURL(link.href);
  link.removeAttribute('href');
  link.hidden = !blob;
  if (blob) link.href = URL.createObjectURL(blob);
}
function showDraft(next, total, sound, notice) {
  const player = $('videoPlayer');
  player.pause();
  player.removeAttribute('src');
  player.load();
  player.hidden = true;
  $('renderCanvas').hidden = false;
  changeFile('downloadVideoBtn');
  changeFile('downloadAudioBtn', sound ? wave(sound.buffer) : null);
  $('retry').hidden = true;
  $('resultTitle').textContent = next.headline;
  $('badge').textContent = 'مسودة · ' + next.category;
  $('voiceScriptPreview').textContent = next.scenes.map((s) => s.line).join('\n');
  $('durationBadge').textContent = Math.round(total) + ' ثانية';
  $('audioNotice').textContent =
    (next.category === 'أخبار' ? 'البحث موسوعي، راجع تاريخ الخبر. ' : '') + notice;
  $('research').open = false;
  $('research').querySelector('summary').textContent = next.found
    ? 'البحث والمصادر · ' + next.sources.length
    : next.sources.length
      ? 'المراجع · مكتبة وتد'
      : 'اعتمدنا على نصّك';
  $('sources').replaceChildren();
  const p = document.createElement('p');
  p.textContent = next.report;
  $('sources').append(p);
  for (const [name, url, quote] of next.sources) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noreferrer noopener';
    a.textContent = name + ' ↗';
    $('sources').append(a);
    if (quote) {
      const q = document.createElement('p');
      q.textContent = quote;
      $('sources').append(q);
    }
  }
  if (next.found) {
    const a = document.createElement('a');
    a.href = 'https://creativecommons.org/licenses/by-sa/4.0/';
    a.textContent = 'مقتطفات بتصرّف من مساهمي ويكيبيديا · CC BY-SA 4.0';
    a.target = '_blank';
    a.rel = 'noreferrer';
    $('sources').append(a);
  }
  $('resultSection').hidden = false;
  $('pipelineWrap').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function panel(open) {
  $('editScriptPanel').hidden = !open;
  $('toggleEditScriptBtn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  $('editHookInput').value = plan.headline;
  $('editVoiceInput').value = plan.scenes.map((s) => s.line).join('\n');
  $('caption').value = plan.caption;
  $('editScriptPanel').scrollIntoView({ block: 'nearest' });
}
async function run(existing) {
  if (active) return;
  const text = $('promptInput').value.trim();
  if (!existing && (!text || !/[\p{L}\p{N}]/u.test(text))) {
    $('promptInput').focus();
    return toast('اكتب فكرة الفيديو أولاً');
  }
  if (!existing && /(?:AIza[\w-]{20,}|AQ\.[\w-]{25,}|sk-[\w-]{20,})/.test(text))
    return report('احذف المفتاح الخاص من نص الفيديو قبل البحث.');
  active = new AbortController();
  const signal = active.signal;
  let ctx;
  report();
  working(true);
  panel(false);
  ideas(false);
  $('videoPlayer').pause();
  let exporting = false;
  try {
    if (settings.voice !== 'silent' && window.AudioContext) {
      ctx = new AudioContext();
      ctx.resume().catch(() => {});
    }
    let next = existing;
    if (!next) {
      stage(0, 9, settings.online ? 'نبحث عن معلومات تخصّ فكرتك…' : 'نراجع نصّك ومكتبة وتد…');
      $('promptInput').blur();
      $('pipelineWrap').scrollIntoView({ block: 'nearest' });
      const request = intent(text);
      const info = await research(request, settings.online, signal);
      stage(1, 28, 'نرتّب المعلومات ونكتب السكربت…');
      next = await polish(draft(request, info), window.LanguageModel, signal);
    }
    const renderer = await prepare(next, $('brandLogoImg'), settings.look);
    signal.throwIfAborted();
    let sound,
      notice = 'الفيديو بدون صوت. تقدر تضيف تعليق من الإعدادات وتعيد الإنتاج.';
    if (settings.voice !== 'silent') {
      if (!ctx) throw Error('الصوت غير مدعوم، اختار نص متحرك من الإعدادات.');
      stage(1, 32, 'نجهّز الصوت على جهازك…');
      try {
        sound = await soundtrack(
          ctx,
          next.scenes,
          settings.voice === 'file' ? file : null,
          signal,
          (msg, fraction) => stage(1, 32 + fraction * 24, msg),
        );
        notice =
          settings.voice === 'file'
            ? 'تسجيلك الشخصي · التوقيت تقديري حسب الفواصل.'
            : 'تعليق كريم · صوت عربي مولّد على جهازك';
      } catch (e) {
        signal.throwIfAborted();
        if (settings.voice === 'file') throw Error('تعذّرت قراءة التسجيل. اختار ملف صالح أقصر من ٣ دقائق.');
        notice = 'تعذّر توليد صوت كريم. الفيديو صامت، تقدر تعيد المحاولة أو تضيف تسجيلك.';
      }
    }
    signal.throwIfAborted();
    const cuts = timing(next.scenes, sound),
      duration = cuts.at(-1);
    const g = $('renderCanvas').getContext('2d', { alpha: false });
    const draw = (t) => renderer(g, t, cuts);
    draw(0);
    if (plan?.pages !== next.pages) plan?.pages.forEach((p) => p?.image?.close());
    plan = next;
    showDraft(plan, duration, sound, notice);
    exporting = true;
    const percent = (fraction, realtime) =>
      stage(
        2,
        58 + 41 * fraction,
        realtime ? 'نسجّل الموشن. خلّي الصفحة مفتوحة…' : 'نرسم المشاهد ونصدّر الفيديو…',
      );
    percent(0);
    const video = await produce($('renderCanvas'), duration, draw, ctx, sound, signal, percent);
    signal.throwIfAborted();
    const ext = video.type.includes('mp4') ? 'mp4' : 'webm';
    const link = $('downloadVideoBtn');
    changeFile(link.id, video);
    link.textContent = 'تحميل الفيديو · ' + ext.toUpperCase();
    link.download = 'watad.' + ext;
    const player = $('videoPlayer');
    draw(Math.min(0.9, cuts[1] * 0.5));
    player.poster = document.getElementById('renderCanvas').toDataURL('image/jpeg', 0.85);
    player.src = link.href;
    player.hidden = false;
    $('renderCanvas').hidden = true;
    player.load();
    $('badge').textContent = 'مسودة · ' + plan.category;
    toast('الفيديو جاهز للمعاينة');
  } catch (e) {
    if (exporting) $('retry').hidden = false;
    if (signal.aborted) toast('توقف الإنتاج');
    else
      report(
        e.message && /[\u0600-\u06ff]/.test(e.message)
          ? e.message
          : 'تعذّر إنتاج الفيديو. أعد المحاولة أو اختار نص متحرك بالإعدادات.',
      );
  } finally {
    active = null;
    working(false);
    ctx?.close().catch(() => {});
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
    ideas(false);
    $('promptInput').focus();
  };
$('composer').onsubmit = (e) => {
  e.preventDefault();
  run();
};
$('promptInput').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    run();
  }
};
$('retry').onclick = () => run(plan);
$('cancel').onclick = () => active?.abort();
$('toggleEditScriptBtn').onclick = () => panel($('editScriptPanel').hidden);
$('editScriptPanel').onsubmit = (e) => {
  e.preventDefault();
  try {
    run(revise(plan, $('editHookInput').value.trim(), $('editVoiceInput').value, $('caption').value.trim()));
  } catch (err) {
    report(err.message);
  }
};
$('copyCaptionBtn').onclick = async () => {
  const text = [
    plan.scenes.map((s) => s.line).join('\n'),
    plan.caption,
    ...plan.sources.map(([name, url]) => name + ' ' + url),
    plan.found ? 'مساهمو ويكيبيديا، بتصرّف · https://creativecommons.org/licenses/by-sa/4.0/' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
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
};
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
