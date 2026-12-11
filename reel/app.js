import { google, InvalidKeyError } from './google.js';
import { Player, icon, clock, readVideo } from './player.js';
import { createSample } from './sample.js';

const $ = (id) => document.getElementById(id);
for (const el of document.querySelectorAll('[data-icon]')) icon(el, el.dataset.icon);

const keyField = $('apiKeyInput'),
  topic = $('topicInput'),
  engine = $('visualEngine');
const dialect = $('dialectSelect'),
  keyDialog = $('keyDialog');
const legacyKey = 'modrek_gemini_key';
let key = '',
  catalog,
  controller,
  local = false,
  plan,
  planId = '',
  upload,
  photos = [];
let renderedAudio,
  visuals = new Map(),
  veo;
function message(el, text = '', error = false) {
  el.textContent = text;
  el.classList.toggle('error', error);
  el.hidden = !text;
}
function status(text, error) {
  message($('progressMsg'), text, error);
}
function refreshKey() {
  $('keyDot').classList.toggle('active', !!key);
  $('openKey').title = key ? 'مفتاح مُدخل' : 'أضف مفتاح Gemini';
}
function invalidate() {
  catalog = renderedAudio = veo = undefined;
  visuals.clear();
}
function setKey(value) {
  if (key !== value) invalidate();
  key = value;
  keyField.value = '';
  refreshKey();
}
function openSettings(error) {
  keyField.value = key;
  let old = false;
  try {
    old = !!localStorage.getItem(legacyKey);
  } catch {}
  const notice = old ? 'يوجد مفتاح قديم محفوظ في المتصفح. لن يُستخدم تلقائيًا.' : '';
  message($('keyStatus'), error ? [error.message, notice].join(' ') : notice, !!error);
  keyDialog.showModal();
}
function rejectKey(rejected, error) {
  if (rejected === key) setKey('');
  keyField.value = '';
  if (!keyDialog.open) openSettings(error);
  else message($('keyStatus'), error.message, true);
}
refreshKey();
$('openKey').onclick = () => openSettings();
$('useFiles').onclick = () => {
  keyDialog.close();
  switchMode(true);
  document.querySelector('.drop').focus();
};
$('help').onclick = () => $('guide').showModal();
for (const el of document.querySelectorAll('[data-close]')) el.onclick = () => el.closest('dialog').close();
$('setKey').onclick = () => {
  const text = keyField.value.trim();
  if (!text) return message($('keyStatus'), 'أدخل المفتاح أولًا.', true);
  setKey(text);
  keyDialog.close();
};
$('forget').onclick = () => {
  setKey('');
  try {
    localStorage.removeItem(legacyKey);
  } catch {
    return message(
      $('keyStatus'),
      'لم يُسمح بالوصول إلى التخزين المحلي. امسح بيانات الموقع من المتصفح.',
      true
    );
  }
  message($('keyStatus'), 'تم مسح المفتاح من المتصفح.');
};
let testController;
keyDialog.onclose = () => {
  keyField.value = '';
  testController?.abort();
};
$('testKey').onclick = async () => {
  const value = keyField.value.trim();
  if (!value) return message($('keyStatus'), 'أدخل المفتاح أولًا.', true);
  const check = (testController = new AbortController());
  $('setKey').disabled = $('forget').disabled = $('testKey').disabled = keyField.disabled = true;
  message($('keyStatus'), 'جارٍ قراءة النماذج المتاحة...');
  try {
    const found = await google(value, check.signal).discover();
    const list = [
      found.text && 'كتابة',
      found.tts && 'صوت',
      found.image && 'صور',
      found.veo && 'فيديو',
    ].filter(Boolean);
    message(
      $('keyStatus'),
      'نجح الاتصال. النماذج الظاهرة (' +
        (list.join('، ') || 'لا يوجد نموذج متوافق') +
        '). تبقى الحصص والصلاحيات حسب حسابك.'
    );
  } catch (e) {
    if (check.signal.aborted) return;
    if (e instanceof InvalidKeyError) rejectKey(value, e);
    else message($('keyStatus'), e.message, true);
  } finally {
    $('setKey').disabled = $('forget').disabled = keyField.disabled = $('testKey').disabled = false;
  }
};

let locked = false;
function lock(on) {
  locked = on;
  for (const el of document.querySelectorAll(
    '.editor button, .editor input, .editor select, .editor textarea, #openKey'
  ))
    el.disabled = on;
  $('cancel').hidden = !on || !controller;
  $('cancel').disabled = false;
  if (on) player.controls(false);
  else player.controls(!!player.reel);
}
const player = new Player(lock);
Promise.all([createSample(), document.fonts.load('700 70px Plex', 'الأرض')])
  .then(([demo]) => {
    if (!player.reel) {
      player.load({ demo, seconds: 12 }, 'مثال توضيحي');
      if (locked) player.controls(false);
    }
  })
  .catch(() => {
    $('previewLabel').textContent = 'بانتظار فيديو';
  });

function audioInfo() {
  $('audioLabel').textContent = upload
    ? upload.name + ' · ' + clock(upload.audio.duration)
    : local
      ? 'اختياري · بدون صوت'
      : 'صوت Fenrir';
  $('clearAudio').hidden = !upload;
  $('chooseAudio').lastChild.textContent = upload ? 'تغيير' : 'رفع صوت';
}
function updateButtons() {
  $('btnGenerate').querySelector('span').textContent = local
    ? 'تجهيز المعاينة'
    : plan
      ? 'إنتاج المشاهد'
      : 'توليد الريل';
  $('review').hidden = local || !!plan;
  $('plan').hidden = local || !plan;
  $('note').textContent = local
    ? 'الملفات تبقى على جهازك. تُقصّ الحواف لتناسب الإطار العمودي.'
    : 'يستخدم التوليد مفتاح Gemini الخاص بك وقد تُحتسب رسوم من Google.';
  for (const field of document.querySelectorAll('[data-engine]'))
    field.hidden = field.dataset.engine !== engine.value;
}
function switchMode(value) {
  local = value;
  $('aiMode').ariaPressed = String(!local);
  $('localMode').ariaPressed = String(local);
  $('localFields').hidden = !local;
  $('aiFields').hidden = local;
  updateButtons();
  audioInfo();
  status();
}
$('aiMode').onclick = () => switchMode(false);
$('localMode').onclick = () => switchMode(true);
$('audioUpload').onchange = async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || locked) return;
  if (file.size > 25 * 1024 ** 2) return status('الحد الأقصى للصوت 25 ميغابايت.', true);
  lock(true);
  try {
    upload = { audio: await player.decode(file), name: file.name };
    audioInfo();
    status('سيُستخدم هذا الملف في الإنتاج القادم.');
  } catch (err) {
    status(err.message, true);
  } finally {
    lock(false);
  }
};
$('chooseAudio').onclick = () => $('audioUpload').click();
$('clearAudio').onclick = () => {
  upload = null;
  audioInfo();
  status();
};

function clearPlan() {
  plan = null;
  planId = '';
  $('scenesList').replaceChildren();
  updateButtons();
}
function changed() {
  $('count').textContent = topic.value.length + ' / 1500';
  const id = JSON.stringify([topic.value.trim(), dialect.value]);
  if (plan && id !== planId) clearPlan();
  status();
}
topic.oninput = changed;
dialect.onchange = changed;
engine.onchange = () => {
  updateButtons();
  status();
};
$('discardPlan').onclick = clearPlan;
const samples = [
  'ليش نشوف الأرض زرقاء من الفضاء؟',
  'اشرح كيف يتكوّن قوس قزح بعد المطر',
  'رحلة حبة البن من الشجرة إلى فنجان القهوة',
  'كيف تتحوّل أشعة الشمس إلى كهرباء؟',
];
let sample = 0;
$('example').onclick = () => {
  topic.value = samples[sample++ % samples.length];
  changed();
  topic.focus();
};
function field(container, label, value, update, rows = 2) {
  const wrap = document.createElement('label'),
    input = document.createElement('textarea');
  wrap.textContent = label;
  input.value = value;
  input.rows = rows;
  input.maxLength = 1600;
  input.dir = 'auto';
  input.oninput = () => update(input.value);
  wrap.append(input);
  container.append(wrap);
  return wrap;
}
function showPlan(data, expanded) {
  $('plan').open = expanded;
  plan = data;
  planId = JSON.stringify([topic.value.trim(), dialect.value]);
  const list = $('scenesList');
  list.replaceChildren();
  $('reasoningBox').textContent = data.reasoning || '';
  const common = document.createElement('div');
  common.className = 'scene';
  common.dataset.engine = 'veo';
  field(common, 'وصف الفيديو الكامل', data.veo_prompt, (v) => (data.veo_prompt = v), 3);
  list.append(common);
  data.scenes.forEach((scene, i) => {
    const div = document.createElement('div');
    div.className = 'scene';
    field(div, 'نص المشهد ' + (i + 1), scene.narration, (v) => (scene.narration = v));
    field(div, 'وصف الصورة', scene.image_prompt, (v) => (scene.image_prompt = v)).dataset.engine = 'images';
    list.append(div);
  });
  updateButtons();
}
function displayPhotos() {
  const list = $('localScenes');
  list.replaceChildren();
  photos.forEach((photo, i) => {
    const el = document.createElement('div');
    el.className = 'scene';
    const row = document.createElement('div');
    row.className = 'row';
    const img = document.createElement('img');
    img.src = photo.src;
    img.alt = '';
    const fields = document.createElement('div');
    field(fields, 'المشهد ' + (i + 1) + ' · نص اختياري', photo.text, (v) => (photo.text = v));
    const remove = document.createElement('button');
    remove.ariaLabel = 'حذف المشهد ' + (i + 1);
    remove.className = 'icon';
    icon(remove, 'trash-2');
    remove.onclick = () => {
      URL.revokeObjectURL(photo.src);
      photos.splice(i, 1);
      displayPhotos();
    };
    row.append(img, fields, remove);
    el.append(row);
    list.append(el);
  });
}
async function decodeImage(blob) {
  const src = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = src;
    await image.decode();
    if (!image.naturalHeight || image.naturalHeight * image.naturalWidth > 25000000) throw Error();
    return image;
  } catch {
    throw Error('اختر صورة صالحة لا تتجاوز 25 ميغابكسل.');
  } finally {
    URL.revokeObjectURL(src);
  }
}
const drop = document.querySelector('.drop');
drop.onkeydown = (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    $('pictures').click();
  }
};
$('pictures').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (locked || !files.length) return;
  if (photos.length + files.length > 6) return status('يمكن استخدام ست صور كحد أقصى.', true);
  lock(true);
  try {
    for (const f of files) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 10 * 1024 ** 2)
        throw Error('اختر ملفات JPG أو PNG أو WebP حتى 10 ميغابايت.');
      photos.push({ image: await decodeImage(f), src: URL.createObjectURL(f), text: '' });
    }
    status();
  } catch (err) {
    status(err.message, true);
  } finally {
    displayPhotos();
    lock(false);
  }
};

async function produce(reviewOnly) {
  if (locked) return;
  if (!local && !topic.value.trim()) {
    topic.focus();
    return status('اكتب فكرة الفيديو أو جرّب مثالًا.', true);
  }
  if (!local && !key) {
    openSettings();
    return;
  }
  if (local && !photos.length) return status('اختر صورة واحدة على الأقل.', true);
  controller = new AbortController();
  const signal = controller.signal;
  player.stop();
  lock(true);
  try {
    if (local) {
      player.load(
        {
          lines: photos.map((p) => p.text),
          images: photos.map((p) => p.image),
          audio: upload?.audio,
          seconds: 4 * photos.length,
        },
        'من ملفاتي'
      );
    } else {
      const api = google(key, signal);
      status('جارٍ التحقق من النماذج...');
      catalog ||= await api.discover();
      if (!plan) {
        if (!catalog.text) throw Error('لا يظهر نموذج Gemini Flash للكتابة ضمن حسابك.');
        status('كتابة السيناريو ووصف المشاهد...');
        showPlan(await api.plan(catalog.text, topic.value.trim(), dialect.value), reviewOnly);
        lock(true);
      }
      if (reviewOnly) {
        status('راجع النصوص والأوصاف قبل إنتاج المشاهد.');
        $('plan').scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      }
      const video = engine.value === 'veo';
      if (video && !catalog.veo)
        throw Error('لا يظهر نموذج Veo. يمكنك اختيار الصور المتتابعة ثم إعادة المحاولة.');
      if (!video && !catalog.image) throw Error('لا يظهر نموذج لتوليد الصور ضمن حسابك.');
      const lines = plan.scenes.map((s) => s.narration.trim());
      const prompts = plan.scenes.map((s) => s.image_prompt.trim());
      if (lines.some((l) => !l) || (video ? !plan.veo_prompt.trim() : prompts.some((p) => !p)))
        throw Error('أكمل نصوص المشاهد والأوصاف قبل الإنتاج.');
      const result = { lines, audio: upload?.audio };
      $('plan').open = false;
      if (!result.audio) {
        if (!catalog.tts) throw Error('لا يظهر نموذج الصوت. ارفع تعليقًا جاهزًا للمتابعة.');
        const id = JSON.stringify([dialect.value, lines]);
        if (renderedAudio?.id !== id) {
          status('توليد التعليق الصوتي باستخدام Fenrir...');
          const file = await api.voice(catalog.tts, lines.join(' '), dialect.value);
          renderedAudio = { id, audio: await player.decode(file) };
        }
        result.audio = renderedAudio.audio;
      }
      signal.throwIfAborted();
      if (video) {
        const prompt = plan.veo_prompt.trim();
        if (veo?.prompt !== prompt) veo = { prompt };
        if (!veo.el) {
          status('إرسال وصف الفيديو إلى Veo...');
          veo.el = await readVideo(await api.movie(catalog.veo, prompt, veo, status), signal);
        }
        result.video = veo.el;
      } else {
        result.images = [];
        for (const [i, prompt] of prompts.entries()) {
          signal.throwIfAborted();
          status('توليد الصورة ' + (i + 1) + ' من ' + prompts.length);
          if (!visuals.has(prompt)) {
            const blob = await api.picture(catalog.image, prompt);
            if (visuals.size >= 10) visuals.delete(visuals.keys().next().value);
            visuals.set(prompt, await decodeImage(blob));
          }
          result.images.push(visuals.get(prompt));
        }
      }
      signal.throwIfAborted();
      player.load(result, video ? 'فيديو Veo' : 'مشاهد مصوّرة');
    }
    status('المعاينة جاهزة. شغّل الريل أو صدّره لتنزيله.');
    if (matchMedia('(max-width:900px)').matches) $('player').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    if (!signal.aborted && e instanceof InvalidKeyError) rejectKey(key, e);
    const reason = signal.aborted
      ? 'توقفت المتابعة. قد يكتمل الطلب الذي وصل إلى Google وتُحتسب تكلفته.'
      : e.message;
    status(reason + ' لم تتغيّر المعاينة السابقة.', true);
  } finally {
    controller = null;
    lock(false);
  }
}
$('cancel').onclick = () => controller?.abort();
$('review').onclick = () => produce(true);
$('btnGenerate').onclick = () => produce(false);
