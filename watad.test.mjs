import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intent, goodMatch, rank, draft, research, polish, revise } from './watad/writer.js';
import { timing, wave } from './watad/export.js';

async function offline(text) {
  const req = intent(text);
  return draft(req, await research(req, false, new AbortController().signal));
}
test('أرقام عربية وعدد الأدوات والمجال', async () => {
  const plan = await offline('سويلي فيديو عن أفضل ٣ أدوات ذكاء اصطناعي للبرمجة');
  assert.deepEqual(
    plan.scenes.slice(1, -1).map((x) => x.title),
    ['Cursor', 'Claude Code', 'GitHub Copilot'],
  );
  assert.equal(plan.sources.length, 3);
  assert.equal(plan.found, 0);
});
test('السؤال والبحث لاختيار موضوع محدد', () => {
  assert.equal(intent('شلون يشتغل الإنترنت؟').queries[0], 'إنترنت');
  assert.equal(intent('ليش نشوف وجه واحد للقمر؟').queries[0], 'تقييد مدي');
  assert.equal(intent('أريد فديو عن الطاقة الشمسية').queries[0], 'طاقة شمسية');
  assert.equal(intent('الشمس أكبر من الأرض بمليون مرة').queries[0], 'الشمس');
  assert.equal(goodMatch('الطاقة', 'الطاقة الشمسية'), 0);
  assert.equal(goodMatch('قائمة الثقوب السوداء', 'الثقوب السوداء'), 0);
  assert.ok(goodMatch('طاقة شمسية', 'الطاقة الشمسية') > 0);
  assert.deepEqual(intent('شنو الفرق بين آيفون وسامسونج؟').pair, ['آيفون', 'سامسونج']);
});
test('تكرار الحقائق لا يملأ مشاهد إضافية والعدد العشري لا يقسم جملة', () => {
  const lines = rank(
    'بلغ عدد سكان المدينة 8.5 مليون نسمة عام 2016. بلغ عدد سكان المدينة 8.5 مليون نسمة عام 2016. تقع المدينة على ضفتي نهر دجلة.',
    'المدينة',
  );
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('8.5'));
});
test('الموضوع المجهول لا يدعي البحث وإعادة الإنتاج تغيّر المشهد', async () => {
  const p = await offline('منتج خاص، نفّذ الفكرة، اطلع على النتائج');
  assert.equal(p.sources.length, 0);
  assert.ok(p.scenes.some((s) => s.line.includes('نفّذ الفكرة')));
  const edited = revise(p, 'عرض جديد', 'مقدّمة سريعة\nهذا هو كوكب المريخ', 'تعليق');
  assert.equal(edited.scenes[1].art, 'mars');
  assert.equal(edited.scenes.length, 2);
  assert.notEqual(p.headline, edited.headline);
  assert.throws(() => revise(p, '', 'جملة', ''));
});
test('التوقيت يحترم حدود التسجيل وملف الصوت يتضمن ترويسة WAV', async () => {
  const scenes = (await offline('شلون يشتغل الذكاء الاصطناعي؟')).scenes;
  const cuts = timing(scenes);
  assert.equal(cuts.length, scenes.length + 1);
  assert.ok(cuts.slice(1).every((n, i) => n > cuts[i]));
  const exact = [0, 3, 7];
  assert.deepEqual(timing(scenes, { cuts: exact }), exact);
  const wav = wave({ length: 2, numberOfChannels: 1, sampleRate: 22050, getChannelData: () => [0, 0.4] });
  assert.equal(wav.size, 48);
  assert.equal(await wav.slice(0, 4).text(), 'RIFF');
});
test('لا يُحمّل نموذج الجهاز تلقائياً ولا يقبل أرقاماً مخترعة', async () => {
  const plan = await offline('الذكاء الاصطناعي');
  plan.found = 1;
  const signal = new AbortController().signal;
  const model = { availability: async () => 'downloadable', create: () => assert.fail('download') };
  assert.equal(await polish(plan, model, signal), plan);
  const session = {
    destroy() {},
    prompt: async () => JSON.stringify(plan.scenes.slice(1, -1).map((s) => s.line + '1000')),
  };
  assert.equal(
    await polish(plan, { availability: async () => 'available', create: async () => session }, signal),
    plan,
  );
});

import { exactScript, fullText, chat, hasSecret, sourcesOnly } from './watad/desk.js';
import { signature, distance, matchCuts } from './watad/reference.js';
import { selectEvidence } from './watad/writer.js';

test('السكربت الطويل يرجع حرفياً بلا عنوان أو خاتمة إضافية', () => {
  const script = '  مرحبا!  بالعربي والإنجليزي ١٤.٥%\nوتد تك Watad\n'.repeat(130);
  const result = exactScript(script);
  assert.equal(fullText(result), script);
  assert.ok(result.scenes.length > 14);
  assert.equal(result.sources.length, 0);
  assert.throws(() => exactScript('   '));
});
test('تصفية النتائج تحتفظ بالاستثناء وتستبعد التفاصيل الجانبية', () => {
  const facts = rank(
    'الشخص ((اسم أجنبي)؛ ولد عام ١٩٩٩) هو مهندس أسس شركة للحاسوب. وتولى رئاسة الشركة منذ تأسيسها، باستثناء فترة قصيرة. وحصل على جائزة في مجال الرياضة.',
    'مؤسس الشركة',
    5,
  );
  assert.equal(facts.length, 3);
  const selected = selectEvidence(facts, 'من هو رئيس الشركة ومؤسسها؟');
  assert.equal(selected.length, 2);
  assert.match(selected[1], /باستثناء/);
  assert.ok(!selected.join('').includes('('));
  assert.equal(intent('جنسن هوانغ مؤسس إنفيديا').queries[0], 'جنسن هوانغ');
});
test('خيارات مرجع الفيديو تصف الألوان وتطابق القطع القريب', () => {
  const sample = signature(new Uint8Array([250, 70, 42, 255]));
  assert.equal(sample.color, '#fa462a');
  assert.ok(distance(sample, signature([1, 1, 1, 255])) > 0.9);
  const cuts = matchCuts([{ line: 'الفكرة' }, { line: 'النتيجة' }], {
    duration: 10,
    samples: [{ change: 0.88, time: 4.7 }],
  });
  assert.deepEqual(cuts, [0, 4.7, 10]);
});
test('chat sends consecutive turns and never turns a greeting or quota error into a web query', async (t) => {
  const signal = new AbortController().signal;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, params) => {
    calls.push([url, JSON.parse(params.body)]);
    if (calls.length === 3) return Response.json({ error: 'انتهت الحصّة' }, { status: 429 });
    return Response.json({ answer: 'رد من الموديل' });
  });
  const a = await chat('هلو', [], false, true, signal);
  const history = [
    { role: 'user', text: 'هلو' },
    { role: 'assistant', text: a.answer },
  ];
  await chat('تذكر شگلتلك؟', history, false, true, signal);
  assert.deepEqual(calls[1][1].history, history);
  assert.equal(calls[0][1].search, false);
  await assert.rejects(chat('هلو', [], false, true, signal), /الحصّة/);
  assert.deepEqual(
    calls.map((c) => c[0]),
    Array(3).fill('./api/studio'),
  );
  await assert.rejects(chat('هلو', [], false, false, signal), /نموذج الجهاز/);
  assert.equal(calls.length, 3);
  assert.equal(sourcesOnly([['link', 'javascript:foo()']]).length, 0);
  assert.ok(hasSecret('AQ.' + '0'.repeat(30)));
});

import { fitLaunch, matchesLaunch, launchProbes, phrases, sourceTime } from './watad/cut.js';
import { editTiming } from './watad/editor.js';
import { videoTrack } from './watad/frames.js';
test('the launch edit is matched visually and never by duration alone', () => {
  const clip = { videoWidth: 1276, videoHeight: 718, duration: 44.718 };
  const means = launchProbes.map((p) => p[1]);
  assert.ok(matchesLaunch(clip, means));
  assert.ok(!matchesLaunch({ ...clip, videoHeight: 2000 }, means));
  assert.ok(
    !matchesLaunch(
      clip,
      means.map(() => 240),
    ),
  );
  assert.ok(!matchesLaunch(clip, []));
});
test('blank shots, unusual punctuation and long scripts keep every word', () => {
  for (const t of [
    ' مرحبا.   اليوم،\n  بغداد',
    'كلمة',
    'اكتبلي نص عن الموضوع   '.repeat(110),
    'فكرة جديدة.\n'.repeat(28),
  ]) {
    const scenes = fitLaunch(t);
    assert.equal(scenes.map((s) => s.line).join(''), t);
    assert.equal(
      phrases(t, 15)
        .map((s) => s.line)
        .join(''),
      t,
    );
    const anchors = [...scenes.map((s) => s.time), 44.72];
    const narration = scenes.filter((s) => s.line.trim()).length;
    const voiceCuts = Array.from({ length: narration + 1 }, (_, i) => i * 1.2);
    const cuts = editTiming({ scenes, anchors }, { cuts: voiceCuts });
    assert.equal(cuts.at(-1), voiceCuts.at(-1));
    assert.ok(cuts.every((n, i) => !i || n > cuts[i - 1]));
    for (const [i, a] of anchors.entries())
      assert.ok(Math.abs(sourceTime(cuts, anchors, cuts[i]) - a) < 1e-5);
  }
});
test('invalid media does not reach the decoder', () => {
  assert.throws(() => videoTrack(new Uint8Array(128)));
});
