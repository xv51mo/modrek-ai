// Portable project data only. Media bytes, chat history, credentials and runtime
// objects stay outside this format; opening a project never fetches anything.
export const PROJECT_FORMAT = 'watad-project';
export const PROJECT_VERSION = 1;
export const MAX_PROJECT_BYTES = 5 * 1024 * 1024;
export const DRAFT_KEY = 'watad-project-draft-v1';

const MAX_TEXT = 1000000;
const MAX_SCENES = 1000;
const MAX_SAMPLES = 1000;
const MAX_DURATION = 86400;
const MODES = ['idea', 'script', 'clip'];
const SHOT_KINDS = [
  'burst', 'capsule', 'phone', 'mosaic', 'zoom', 'globe', 'meet', 'mark',
  'field', 'type', 'fly', 'menu', 'switch', 'day', 'night', 'list', 'grid',
  'generate', 'gallery', 'desk', 'lockup', 'chart', 'end',
];
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
const hasSecret = (text) => /(?:AIza[\w-]{20,}|AQ\.[\w-]{25,}|sk-[\w-]{20,})/.test(text);

class ProjectError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProjectError';
    this.code = code;
  }
}

function invalid(message = 'بيانات ملف المشروع غير صالحة.') {
  throw new ProjectError('INVALID_PROJECT', message);
}

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid();
  return value;
}

function optionalRecord(value) {
  return value == null ? {} : record(value);
}

function text(value, fallback = '', maximum = MAX_TEXT) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum) invalid('نص المشروع غير صالح أو طويل جداً.');
  if (hasSecret(value))
    throw new ProjectError('SECRET', 'احذف أي مفتاح خاص من النص قبل حفظ المشروع.');
  return value;
}

function boolean(value, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') invalid();
  return value;
}

function number(value, minimum, maximum, integer = false) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum ||
    (integer && !Number.isSafeInteger(value))
  )
    invalid('قيمة رقمية في المشروع غير صالحة.');
  return value;
}

function choice(value, choices, fallback) {
  if (value === undefined) return fallback;
  if (!choices.includes(value)) invalid('أحد خيارات المشروع غير مدعوم.');
  return value;
}

function list(value, maximum, fallback = []) {
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length > maximum) invalid('عدد عناصر المشروع غير صالح.');
  return value;
}

function color(value, fallback = '#21d8bc') {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) invalid('لون المشهد غير صالح.');
  return value;
}

function safeUrl(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\u0000-\u001f\u007f\\]/u.test(value))
    return null;
  text(value, '', 8192);
  let url, fragment, path;
  try {
    url = new URL(value);
    fragment = decodeURIComponent(url.hash.slice(1));
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
  for (const parameters of [url.searchParams, new URLSearchParams(fragment)])
    for (const [key, value] of parameters) {
      if (/^(?:api[_-]?key|key|token|access[_-]?token|auth(?:orization)?|secret|signature|sig|password|passwd|credential|x-amz-credential|x-amz-signature|x-goog-signature)$/i.test(key))
        return null;
      text(key, '', 8192);
      text(value, '', 8192);
    }
  text(fragment, '', 8192);
  text(path, '', 8192);
  return url.href;
}

function sources(value) {
  const result = [];
  for (const row of list(value, 100)) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const url = safeUrl(row[1]);
    if (!url || typeof row[0] !== 'string') continue;
    const source = [text(row[0], '', 10000), url];
    if (typeof row[2] === 'string') source.push(text(row[2], '', 200000));
    result.push(source);
  }
  return result;
}

function page(value) {
  if (value == null) return null;
  const source = record(value);
  const result = {
    title: text(own(source, 'title'), '', 10000),
    facts: list(own(source, 'facts'), 200).map((fact) => text(fact, '', 200000)),
  };
  for (const key of ['answer', 'file'])
    if (own(source, key) !== undefined) result[key] = text(own(source, key), '', 200000);
  if (own(source, 'missingAngle') !== undefined)
    result.missingAngle = boolean(own(source, 'missingAngle'));
  const url = safeUrl(own(source, 'url'));
  if (url) result.url = url;
  // In particular, never copy image, photo, imageData or a local object URL.
  return result;
}

function layout(value) {
  if (typeof value === 'number') return number(value, 0, 3, true);
  const source = record(value);
  const result = {
    slot: number(own(source, 'slot') ?? 2, 0, 2, true),
    light: boolean(own(source, 'light')),
  };
  if (own(source, 'dx') !== undefined) result.dx = number(own(source, 'dx'), -96, 96);
  if (own(source, 'color') !== undefined) result.color = color(own(source, 'color'));
  return result;
}

function scene(value) {
  const source = record(value);
  if (typeof own(source, 'line') !== 'string') invalid('نص أحد المشاهد غير صالح.');
  const result = {
    line: text(own(source, 'line')),
    title: text(own(source, 'title'), '', 10000),
  };
  const art = own(source, 'art');
  if (art !== undefined) {
    if (typeof art !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(art)) invalid();
    result.art = text(art, '', 64);
  }
  if (own(source, 'kind') !== undefined) result.kind = choice(own(source, 'kind'), SHOT_KINDS);
  if (own(source, 'time') !== undefined) result.time = number(own(source, 'time'), 0, MAX_DURATION);
  if (own(source, 'page') !== undefined) result.page = number(own(source, 'page'), 0, 99, true);
  if (own(source, 'position') !== undefined)
    result.position = choice(own(source, 'position'), ['auto', 'top', 'middle', 'bottom']);
  if (own(source, 'effect') !== undefined)
    result.effect = choice(own(source, 'effect'), ['auto', 'push', 'slide', 'wipe', 'type', 'lift']);
  if (own(source, 'layout') !== undefined) result.layout = layout(own(source, 'layout'));
  return result;
}

function reference(value) {
  const source = record(value);
  const duration = number(own(source, 'duration'), 0.001, MAX_DURATION);
  let previous = -1;
  const samples = list(own(source, 'samples'), MAX_SAMPLES).map((value) => {
    const sample = record(value);
    const time = number(own(sample, 'time'), 0, duration);
    if (time <= previous) invalid('ترتيب لقطات المرجع غير صالح.');
    previous = time;
    const bands = list(own(sample, 'bands'), 3, Array.from({ length: 3 }, () => ({})));
    if (bands.length !== 3) invalid();
    return {
      time,
      light: boolean(own(sample, 'light')),
      color: color(own(sample, 'color')),
      change: number(own(sample, 'change') ?? 0, 0, 1),
      center: number(own(sample, 'center') ?? 0, 0, 96),
      bands: bands.map((value) => {
        const band = record(value);
        return {
          light: number(own(band, 'light') ?? 0, 0, 255),
          edge: number(own(band, 'edge') ?? 0, 0, 510),
        };
      }),
    };
  });
  const result = { duration, samples };
  if (own(source, 'profile') !== undefined)
    result.profile = choice(own(source, 'profile'), ['launch']);
  return result;
}

function plan(value) {
  if (value == null) return null;
  const source = record(value);
  const scenes = list(own(source, 'scenes'), MAX_SCENES).map(scene);
  if (!scenes.length) invalid('ملف المشروع لا يحتوي على مشاهد.');
  const result = {
    headline: text(own(source, 'headline'), '', 10000),
    category: text(own(source, 'category'), '', 1000),
    scenes,
    caption: text(own(source, 'caption')),
    pages: list(own(source, 'pages'), 100).map(page),
    sources: sources(own(source, 'sources')),
    found: number(own(source, 'found') ?? 0, 0, 100, true),
    warning: text(own(source, 'warning')),
    report: text(own(source, 'report')),
  };
  for (const key of ['literal', 'review', 'edited', 'google', 'usedExcerpts'])
    if (own(source, key) !== undefined) result[key] = boolean(own(source, key));
  for (const key of ['basis', 'original'])
    if (own(source, key) !== undefined) result[key] = text(own(source, key));
  if (own(source, 'reference') != null) result.reference = reference(own(source, 'reference'));
  if (own(source, 'anchors') != null) {
    const anchors = list(own(source, 'anchors'), MAX_SCENES + 1);
    if (!result.reference || anchors.length !== scenes.length + 1 || anchors[0] !== 0)
      invalid('توقيت مشاهد المشروع غير صالح.');
    const duration = result.reference.duration;
    result.anchors = anchors.map((time, index) => {
      number(time, 0, duration);
      if (index && time <= anchors[index - 1]) invalid('توقيت مشاهد المشروع غير صالح.');
      return time;
    });
  }
  for (const item of scenes) {
    if (item.page !== undefined && item.page >= result.pages.length) invalid();
    if (item.kind && result.reference?.profile !== 'launch') invalid('نمط لقطة المشروع غير متوافق مع المرجع.');
    if (result.reference && item.time !== undefined && item.time > result.reference.duration)
      invalid('توقيت مشاهد المشروع غير صالح.');
  }
  return result;
}

function review(value) {
  if (value == null) return null;
  const source = record(value);
  const result = {
    prompt: text(own(source, 'prompt')),
    body: text(own(source, 'body')),
    value: plan(own(source, 'value')),
  };
  if (!result.value) invalid('مسودة المراجعة غير مكتملة.');
  return result;
}

function scriptEdit(value) {
  if (value == null) return null;
  const source = record(value);
  return {
    headline: text(own(source, 'headline'), '', 10000),
    script: text(own(source, 'script')),
    caption: text(own(source, 'caption')),
  };
}

function mediaFile(value) {
  if (value == null) return null;
  const source = record(value);
  return {
    name: text(own(source, 'name'), '', 1024),
    size: number(own(source, 'size'), 0, Number.MAX_SAFE_INTEGER, true),
    type: text(own(source, 'type'), '', 256),
    lastModified: number(own(source, 'lastModified') ?? 0, 0, Number.MAX_SAFE_INTEGER, true),
  };
}

function normalize(state, savedAt) {
  const source = record(state);
  const inputs = optionalRecord(own(source, 'inputs'));
  const options = optionalRecord(own(source, 'options'));
  const media = optionalRecord(own(source, 'media'));
  const result = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    savedAt,
    mode: choice(own(source, 'mode'), MODES, 'idea'),
    inputs: {
      idea: text(own(inputs, 'idea')),
      script: text(own(inputs, 'script')),
      clip: text(own(inputs, 'clip')),
    },
    planMode: own(source, 'planMode') == null ? null : choice(own(source, 'planMode'), MODES),
    plan: plan(own(source, 'plan')),
    review: review(own(source, 'review')),
    scriptEdit: scriptEdit(own(source, 'scriptEdit')),
    options: {
      look: choice(own(options, 'look'), ['auto', 'night', 'print'], 'auto'),
      voice: choice(own(options, 'voice'), ['silent', 'kareem', 'file'], 'silent'),
      online: boolean(own(options, 'online'), true),
      deviceDraft: boolean(own(options, 'deviceDraft')),
      clipMode: choice(own(options, 'clipMode'), ['style', 'overlay'], 'style'),
      muteClip: boolean(own(options, 'muteClip')),
      musicClip: boolean(own(options, 'musicClip')),
      clipLogo: boolean(own(options, 'clipLogo')),
    },
    media: {
      clip: mediaFile(own(media, 'clip')),
      audio: mediaFile(own(media, 'audio')),
      referenceImages: number(own(media, 'referenceImages') ?? 0, 0, 1000, true),
      customLogo: boolean(own(media, 'customLogo')),
    },
  };
  // These relationships also matter at restore time: a plan without its mode
  // is unreachable, and style/overlay clips use different renderers.
  if (!!result.planMode !== !!result.plan) invalid('وضع المشروع لا يطابق المشاهد المحفوظة.');
  if (result.scriptEdit && !result.plan) invalid('تعديل السكربت لا يحتوي على مشروع أصلي.');
  if (result.planMode === 'clip') {
    if (!result.media.clip?.name.trim() || !result.media.clip.size)
      invalid('بيانات ملف الفيديو الأصلي غير مكتملة.');
    if (result.options.clipMode === 'style') {
      if (!result.plan.anchors || !result.plan.reference) invalid('توقيت مشروع المونتاج غير مكتمل.');
    } else if (result.plan.anchors || result.plan.reference)
      invalid('توقيت المشروع لا يطابق طريقة التصميم المحددة.');
  } else if (result.plan?.anchors || result.plan?.reference)
    invalid('مرجع الفيديو لا يطابق وضع المشروع.');
  if (result.review?.value.anchors || result.review?.value.reference)
    invalid('مسودة الفكرة تحتوي على مرجع فيديو غير متوافق.');
  return result;
}

function assertSize(json) {
  // Check the cheap UTF-16 length first so very large strings never need a
  // second full-size allocation. The actual limit is measured in UTF-8 bytes.
  if (json.length > MAX_PROJECT_BYTES || new TextEncoder().encode(json).byteLength > MAX_PROJECT_BYTES)
    throw new ProjectError('TOO_LARGE', 'ملف المشروع أكبر من الحد المسموح: ٥ ميغابايت.');
}

function encode(project) {
  let characters = 0;
  const json = JSON.stringify(
    project,
    (key, value) => {
      characters += key.length + (typeof value === 'string' ? value.length : 0);
      if (characters > MAX_PROJECT_BYTES)
        throw new ProjectError('TOO_LARGE', 'ملف المشروع أكبر من الحد المسموح: ٥ ميغابايت.');
      return value;
    },
    2,
  );
  assertSize(json);
  return json;
}

export function createProject(state) {
  const project = normalize(state, new Date().toISOString());
  encode(project);
  return project;
}

export function serializeProject(state) {
  return encode(createProject(state));
}

export function parseProject(json) {
  if (typeof json !== 'string') invalid('اختار ملف مشروع وتد بصيغة JSON.');
  assertSize(json);
  let source;
  try {
    source = JSON.parse(json);
  } catch {
    invalid('تعذّرت قراءة ملف المشروع. قد يكون تالفاً أو غير مكتمل.');
  }
  record(source);
  if (own(source, 'format') !== PROJECT_FORMAT)
    throw new ProjectError('FORMAT', 'هذا الملف مو مشروع وتد.');
  if (own(source, 'version') !== PROJECT_VERSION)
    throw new ProjectError('VERSION', 'إصدار ملف المشروع غير مدعوم. حدّث وتد قبل فتحه.');
  const date = own(source, 'savedAt');
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(date)) invalid();
  const instant = new Date(date);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString() !== date) invalid();
  const project = normalize(source, date);
  encode(project);
  return project;
}

function storageError(error, action) {
  if (error instanceof ProjectError) return error;
  let name;
  try {
    name = error?.name;
  } catch {}
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED')
    return new ProjectError('QUOTA', 'مساحة حفظ المسودات ممتلئة. احفظ ملف المشروع على جهازك.');
  return new ProjectError('STORAGE', `تعذّر ${action} المسودة بهذا المتصفح. تگدر تستخدم ملف المشروع على جهازك.`);
}

export function loadDraft(storage) {
  try {
    const json = storage.getItem(DRAFT_KEY);
    return { project: json === null ? null : parseProject(json), error: null };
  } catch (error) {
    return { project: null, error: storageError(error, 'قراءة') };
  }
}

export function saveDraft(storage, state) {
  try {
    const project = createProject(state);
    storage.setItem(DRAFT_KEY, encode(project));
    return { project, error: null };
  } catch (error) {
    return { project: null, error: storageError(error, 'حفظ') };
  }
}

export function removeDraft(storage) {
  try {
    storage.removeItem(DRAFT_KEY);
    return { error: null };
  } catch (error) {
    return { error: storageError(error, 'حذف') };
  }
}
