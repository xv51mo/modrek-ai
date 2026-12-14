import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactScript, fullText } from '../watad/desk.js';
import { fitLaunch } from '../watad/cut.js';
import {
  PROJECT_FORMAT,
  PROJECT_VERSION,
  MAX_PROJECT_BYTES,
  DRAFT_KEY,
  createProject,
  serializeProject,
  parseProject,
  loadDraft,
  saveDraft,
  removeDraft,
} from '../watad/projects.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function documentWith(patch = {}) {
  return { ...createProject({}), ...patch };
}

function scriptState(plan, extra = {}) {
  return { mode: 'script', planMode: 'script', plan, ...extra };
}

function clipState(plan, extra = {}) {
  return {
    mode: 'clip', planMode: 'clip', plan,
    media: { clip: { name: 'original.mp4', size: 1000, type: 'video/mp4', lastModified: 1234 } },
    ...extra,
  };
}

test('portable project round-trip preserves literal Arabic text and every mode draft', () => {
  const script = '  مرحباً!  وتد تك\n\n  نصّك حرفياً.\r\nWatad ١٤.٥٪  ';
  const state = {
    mode: 'script',
    inputs: { idea: 'فكرة  ', script, clip: '\nاللقطة الأولى\n' },
    planMode: 'script',
    plan: exactScript(script),
    scriptEdit: { headline: '  عنوان  ', script: '\nتعديل غير مُرسل  ', caption: '' },
    options: { look: 'print', voice: 'file', online: false, deviceDraft: true },
    media: {
      audio: { name: 'صوتي.wav', size: 123456, type: 'audio/wav', lastModified: 1735000000000 },
      referenceImages: 2,
      customLogo: true,
    },
  };
  const snapshot = structuredClone(state);
  const project = parseProject(serializeProject(state));
  assert.equal(project.format, PROJECT_FORMAT);
  assert.equal(project.version, PROJECT_VERSION);
  assert.equal(fullText(project.plan), script);
  assert.deepEqual(project.inputs, state.inputs);
  assert.deepEqual(project.scriptEdit, state.scriptEdit);
  assert.deepEqual(project.media.audio, state.media.audio);
  assert.equal(project.media.referenceImages, 2);
  assert.equal(project.media.customLogo, true);
  assert.equal(project.options.voice, 'file');
  assert.equal(project.options.deviceDraft, true);
  assert.equal(project.options.online, false);
  assert.deepEqual(state, snapshot);
  project.plan.scenes[0].line = 'changed';
  assert.deepEqual(state, snapshot, 'restored data must not alias live state');
});

test('a review is recoverable before the first completed plan, including an emptied review body', () => {
  const value = { ...exactScript('مسودة قبل القبول'), review: true, basis: 'brief', original: 'فكرتي' };
  const state = {
    inputs: { idea: 'فكرتي' },
    review: { prompt: 'فكرتي', body: '', value },
  };
  const project = parseProject(serializeProject(state));
  assert.equal(project.plan, null);
  assert.equal(project.planMode, null);
  assert.equal(project.review.body, '');
  assert.equal(project.review.prompt, 'فكرتي');
  assert.equal(project.review.value.original, 'فكرتي');
  assert.equal(fullText(project.review.value), fullText(value));
  assert.equal(project.scriptEdit, null);
  const emptyEdit = { headline: '', script: '', caption: '' };
  assert.deepEqual(createProject(scriptState(exactScript('نص'), { scriptEdit: emptyEdit })).scriptEdit, emptyEdit);
});

test('clip restoration preserves launch cuts, blank shots and editor choices', () => {
  const scenes = fitLaunch(' بداية الإعلان.\n  قصة قصيرة عن وتد تك.  ');
  const duration = 1339 / 30;
  scenes[1].position = 'middle';
  scenes[1].effect = 'wipe';
  scenes[1].layout = { slot: 1, light: true, dx: -14.5, color: '#ab20ef' };
  const anchors = [...scenes.map((s) => s.time), duration];
  anchors[2] += 0.02;
  const state = {
    mode: 'clip',
    planMode: 'clip',
    plan: {
      ...exactScript('initial'),
      scenes,
      anchors,
      reference: { profile: 'launch', duration, samples: [] },
    },
    options: { clipMode: 'style', muteClip: true, musicClip: true, clipLogo: true },
    media: { clip: { name: 'المشهد.mp4', size: 1000, type: 'video/mp4', lastModified: 1000 } },
  };
  const restored = parseProject(serializeProject(state));
  assert.deepEqual(restored.plan.scenes, scenes.map((scene) => ({ ...scene, title: '' })));
  assert.deepEqual(restored.plan.anchors, anchors);
  assert.deepEqual(restored.plan.reference, state.plan.reference);
  assert.ok(restored.plan.scenes.some((s) => s.line === ''));
  assert.deepEqual(restored.media.clip, state.media.clip);
});

test('generic clip reference samples keep usable shot-analysis metadata', () => {
  const sample = {
    time: 0,
    light: true,
    color: '#20aaff',
    change: 0.4,
    center: 48.2,
    bands: [{ light: 140, edge: 10 }, { light: 180, edge: 40 }, { light: 130, edge: 5 }],
    luma: new Float32Array([1, 2, 3]),
    bins: new Float32Array([1, 2]),
  };
  const plan = {
    scenes: [{ line: 'لقطة ', art: 'type', layout: { slot: 2, light: false } }, { line: 'ثانية' }],
    reference: { duration: 10, samples: [sample, { ...sample, time: 4.5 }] },
    anchors: [0, 4.5, 10],
  };
  const restored = parseProject(serializeProject(clipState(plan)));
  assert.equal(restored.plan.reference.samples.length, 2);
  const { luma, bins, ...expected } = sample;
  assert.deepEqual(restored.plan.reference.samples[0], expected);
});

test('source links are HTTPS without userinfo or credentials and page slots are retained', () => {
  const plan = {
    ...exactScript('مصادر الفكرة'),
    google: true,
    usedExcerpts: true,
    found: 1,
    report: 'المصادر المراجعة',
    warning: 'راجع النص',
    pages: [null, { title: 'المقال', facts: ['المعلومة'], answer: 'جواب', missingAngle: false, url: 'https://example.org/article', image: { close() {} }, photo: 'data:image/png;base64,abc' }],
    sources: [
      ['مرجع', 'https://example.org/article?q=topic', 'مقتطف'],
      ['script', 'javascript:alert(1)'],
      ['plain', 'http://example.org/'],
      ['blob', 'blob:https://example.org/123'],
      ['password', 'https://user:password@example.org/'],
      ['token', 'https://example.org/?access_token=private'],
      ['auth', 'https://example.org/?API_KEY=private'],
      ['fragment', 'https://example.org/#access_token=private'],
      ['slashes', 'https:\\example.org'],
    ],
  };
  plan.scenes[0].page = 1;
  const project = parseProject(serializeProject(scriptState(plan)));
  assert.deepEqual(project.plan.sources, [['مرجع', 'https://example.org/article?q=topic', 'مقتطف']]);
  assert.equal(project.plan.pages[0], null);
  assert.equal(project.plan.scenes[0].page, 1);
  assert.equal(project.plan.pages[1].answer, 'جواب');
  assert.ok(!Object.hasOwn(project.plan.pages[1], 'image'));
  assert.ok(!Object.hasOwn(project.plan.pages[1], 'photo'));
  assert.equal(project.plan.usedExcerpts, true);
  assert.equal(project.plan.warning, plan.warning);
});

test('serializer never copies chat, arbitrary keys, credentials or runtime media', () => {
  const runtime = { pixels: new Uint8Array([1, 2]), src: 'blob:https://example.org/private' };
  runtime.self = runtime;
  const state = {
    mode: 'script',
    planMode: 'script',
    inputs: { idea: 'فكرة', chat: 'private chat' },
    history: [{ role: 'user', text: 'private chat' }],
    apiKey: 'private credential',
    options: { logo: 'data:image/png;base64,private-logo', token: 'private token' },
    plan: { ...exactScript('نص'), image: runtime, video: runtime, sources: [] },
    media: { clip: { name: 'sample.mp4', size: 123, type: 'video/mp4', lastModified: 42, blob: runtime, url: runtime.src } },
    runtime,
  };
  state.plan.scenes[0].image = runtime;
  const json = serializeProject(state);
  assert.ok(!/private|base64|blob:|pixels|apiKey|history|runtime|token/.test(json));
  assert.equal(parseProject(json).inputs.idea, 'فكرة');
});

test('recognized API keys are rejected in every persisted text location', () => {
  for (const key of ['AIza' + 'a'.repeat(30), 'AQ.' + 'z'.repeat(30), 'sk-' + 's'.repeat(24)]) {
    for (const state of [
      { inputs: { idea: key } },
      scriptState(exactScript(key)),
      { review: { prompt: 'فكرة', body: key, value: exactScript('نص') } },
      scriptState(exactScript('نص'), { scriptEdit: { script: key } }),
      scriptState({ ...exactScript('نص'), sources: [['مرجع', 'https://example.org/?q=' + key]] }),
      scriptState({ ...exactScript('نص'), sources: [['مرجع', 'https://example.org/?q=' + encodeURIComponent(key).replaceAll('a', '%61').replaceAll('z', '%7A').replaceAll('s', '%73')]] }),
    ]) assert.throws(() => serializeProject(state), { code: 'SECRET' });
  }
  assert.throws(() => serializeProject(scriptState({ scenes: [{ line: 'نص', art: 'sk-' + 's'.repeat(24) }] })), { code: 'SECRET' });
  assert.doesNotThrow(() => serializeProject({ inputs: { chat: 'sk-' + 'x'.repeat(30) } }));
});

test('bad format, future versions, invalid timestamps and malformed JSON are rejected', () => {
  for (const json of ['', '{', 'null', '[]', '42']) assert.throws(() => parseProject(json));
  assert.throws(() => parseProject(JSON.stringify(documentWith({ format: 'other' }))), { code: 'FORMAT' });
  for (const version of [0, 2, '1', null])
    assert.throws(() => parseProject(JSON.stringify(documentWith({ version }))), { code: 'VERSION' });
  for (const savedAt of [null, 'now', '2026-02-31T10:00:00.000Z'])
    assert.throws(() => parseProject(JSON.stringify(documentWith({ savedAt }))));
  assert.throws(() => parseProject(JSON.stringify(documentWith({ mode: 'chat' }))));
  assert.throws(() => parseProject(JSON.stringify(documentWith({ options: { online: 'yes' } }))));
});

test('limits reject oversized UTF-8 data and unreasonable counts before storage', () => {
  assert.throws(() => parseProject(' '.repeat(MAX_PROJECT_BYTES + 1)), { code: 'TOO_LARGE' });
  assert.throws(() => parseProject('ع'.repeat(Math.floor(MAX_PROJECT_BYTES / 2) + 1)), { code: 'TOO_LARGE' });
  assert.throws(() => createProject({ plan: { scenes: Array.from({ length: 1001 }, () => ({ line: 'نص' })) } }));
  assert.throws(() => createProject({ plan: { scenes: [{ line: 'نص' }], reference: { duration: 10, samples: Array(1001).fill({ time: 0 }) } } }));
  assert.throws(() => serializeProject({ inputs: { idea: 'x'.repeat(1000001) } }));
  assert.throws(() => createProject({ media: { referenceImages: 1001 } }));
  assert.throws(() => createProject({ media: { referenceImages: -1 } }));
});

test('invalid scene anchors cannot enter restored playback', () => {
  const original = { scenes: [{ line: 'أول ' }, { line: 'ثان' }], reference: { duration: 10, samples: [] }, anchors: [0, 4, 10] };
  for (const anchors of [[1, 4, 10], [0, 4], [0, 4, 4], [0, -1, 10], [0, 11, 12], [0, NaN, 10], [0, Infinity, 10]])
    assert.throws(() => createProject(clipState({ ...original, anchors })));
  assert.throws(() => createProject(clipState({ ...original, reference: undefined })));
  assert.throws(() => createProject(clipState({ ...original, reference: { duration: -1, samples: [] } })));
  assert.throws(() => createProject(clipState({ ...original, reference: { duration: 10, samples: [{ time: 3 }, { time: 2 }] } })));
  assert.throws(() => createProject(clipState({ ...original, reference: { duration: 10, samples: [{ time: 11 }] } })));
  assert.throws(() => parseProject(JSON.stringify(documentWith(clipState({ ...original, anchors: [0, 4, 20] })))));
  assert.deepEqual(createProject(clipState(original)).plan.anchors, original.anchors);
});

test('imported plans must remain reachable and use the matching clip renderer', () => {
  const text = exactScript('المشروع');
  const style = { ...text, anchors: [0, 5], reference: { duration: 5, samples: [] } };
  const invalid = [
    { plan: text },
    { plan: text, planMode: null },
    { plan: null, planMode: 'script' },
    { scriptEdit: { script: 'تعديل ضائع' } },
    clipState(style, { media: { clip: null } }),
    clipState(style, { media: { clip: { name: '', size: 1 } } }),
    clipState(text),
    clipState(style, { options: { clipMode: 'overlay' } }),
    scriptState(style),
    { review: { prompt: 'فكرة', value: style } },
  ];
  for (const state of invalid) {
    assert.throws(() => createProject(state), { code: 'INVALID_PROJECT' });
    assert.throws(() => parseProject(JSON.stringify(documentWith(state))), { code: 'INVALID_PROJECT' });
  }
  assert.doesNotThrow(() => createProject(clipState(text, { options: { clipMode: 'overlay' } })));
  assert.doesNotThrow(() => createProject(clipState(style)));
});

test('blank montage edits stay recoverable while unsupported shot kinds are rejected', () => {
  const plan = { scenes: [{ line: '' }], anchors: [0, 5], reference: { duration: 5, samples: [] } };
  assert.equal(createProject(clipState(plan)).plan.scenes[0].line, '');
  assert.equal(createProject(scriptState({ scenes: [{ line: 'نص' }] })).plan.scenes[0].title, '');
  assert.throws(() => createProject(clipState({ ...plan, scenes: [{ line: 'نص', kind: 'unknown-shot' }] })));
  assert.throws(() => createProject(clipState({ ...plan, scenes: [{ line: 'نص', kind: 'burst' }] })));
});

test('prototype-shaped unknown keys are ignored without copying inherited data', () => {
  const raw = JSON.stringify(documentWith({ inputs: { idea: 'آمن' } }));
  const source = JSON.parse(raw);
  source.inputs = JSON.parse('{"idea":"آمن","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
  source.__proto__ = { inputs: { idea: 'inherited' } };
  assert.throws(() => createProject(source), 'custom prototypes are not accepted as project records');
  const restored = parseProject(raw.replace('"inputs":', '"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"inputs":'));
  assert.equal(restored.inputs.idea, 'آمن');
  assert.equal({}.polluted, undefined);
  assert.ok(!Object.hasOwn(restored, '__proto__'));
  assert.ok(!Object.hasOwn(restored, 'constructor'));
});

test('load/save/remove draft round-trip and save dates stay meaningful', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadDraft(storage), { project: null, error: null });
  const saved = saveDraft(storage, { inputs: { script: '  مسودة\n' }, savedAt: '2000-01-01T00:00:00.000Z' });
  assert.equal(saved.error, null);
  assert.notEqual(saved.project.savedAt, '2000-01-01T00:00:00.000Z');
  assert.deepEqual(loadDraft(storage).project, saved.project);
  assert.equal(loadDraft(storage).project.savedAt, saved.project.savedAt);
  assert.equal(removeDraft(storage).error, null);
  assert.deepEqual(loadDraft(storage), { project: null, error: null });
});

test('corrupt and future drafts return errors without removing recoverable stored bytes', () => {
  const storage = memoryStorage();
  for (const raw of ['{partial', JSON.stringify(documentWith({ version: 99 }))]) {
    storage.setItem(DRAFT_KEY, raw);
    const result = loadDraft(storage);
    assert.equal(result.project, null);
    assert.ok(result.error instanceof Error);
    assert.equal(storage.getItem(DRAFT_KEY), raw);
  }
});

test('quota/security errors are reported without replacing a previous draft', () => {
  const storage = memoryStorage();
  saveDraft(storage, { inputs: { idea: 'محفوظة' } });
  const previous = storage.getItem(DRAFT_KEY);
  storage.setItem = () => { throw Object.assign(Error('sensitive browser detail'), { name: 'QuotaExceededError' }); };
  const failed = saveDraft(storage, { inputs: { idea: 'جديدة' } });
  assert.equal(failed.project, null);
  assert.equal(failed.error.code, 'QUOTA');
  assert.equal(storage.getItem(DRAFT_KEY), previous);
  const denied = { getItem() { throw Object.assign(Error('blocked'), { name: 'SecurityError' }); }, removeItem() { throw Error('blocked'); } };
  assert.equal(loadDraft(denied).error.code, 'STORAGE');
  assert.equal(removeDraft(denied).error.code, 'STORAGE');
  assert.equal(loadDraft(undefined).error.code, 'STORAGE');
  assert.equal(saveDraft(undefined, {}).error.code, 'STORAGE');
  assert.equal(removeDraft(undefined).error.code, 'STORAGE');
  assert.ok(!loadDraft(denied).error.message.includes('blocked'));
});

test('a secret or invalid project never touches storage', () => {
  const storage = { setItem() { assert.fail('invalid state must not reach localStorage'); } };
  assert.equal(saveDraft(storage, { inputs: { script: 'sk-' + 'x'.repeat(30) } }).error.code, 'SECRET');
  assert.equal(saveDraft(storage, { plan: { scenes: [] } }).error.code, 'INVALID_PROJECT');
});
