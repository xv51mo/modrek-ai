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
    plan.scenes.slice(1).map((x) => x.title),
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
    prompt: async () => JSON.stringify(plan.scenes.slice(1).map((s) => s.line + '1000')),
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

import { makeIdea } from './watad/desk.js';
import { keywords } from './watad/writer.js';
const fresh = () => new AbortController().signal;

test('إذا انقطع البحث نعرض الأصل للمراجعة ولا نولّد أسئلة أو دعايات', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw Error('offline');
  });
  for (const q of [
    'فانوس',
    'يوم الخط العربي',
    'أريد فيديو قصير عن مطبخ خالتي لمياء بالبصرة وأكلات يوم الجمعة',
  ]) {
    const plan = await makeIdea(q, false, false, fresh());
    assert.equal(plan.sources.length, 0);
    assert.equal(plan.review, true);
    assert.equal(plan.original, q);
    assert.equal(fullText(plan), intent(q).q);
    assert.doesNotMatch(fullText(plan), /تابع وتد|تخيّل تريد تشرحها|أول شي يخطر/);
  }
  assert.equal(calls, 0);
  const offline = await makeIdea('مشتل دارنا', true, false, fresh());
  assert.equal(offline.basis, 'brief');
  assert.ok(calls > 0);
});

test('القصص والإعلانات تتخطى البحث مع الاحتفاظ بالطلب الأصلي', async (t) => {
  const prompts = [
    'ممكن تكتبلي قصة عن قط ضايع',
    'سويلي ريلز إعلان لمخبز ورد بالبصرة',
    'تهنئة بمناسبة التخرج',
  ];
  const received = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    received.push([url, JSON.parse(options.body)]);
    return Response.json({
      basis: 'creative',
      scenes: [{ line: 'حكاية يوم جديد' }, { line: 'خاتمة اليوم' }],
      sources: [],
    });
  });
  for (const text of prompts) {
    const plan = await makeIdea(text, true, true, fresh());
    assert.equal(plan.basis, 'creative');
    assert.equal(plan.google, false);
    assert.equal(plan.warning, '');
    const local = await makeIdea(text, true, false, fresh());
    assert.equal(local.basis, 'brief');
  }
  assert.deepEqual(
    received.map(([url, b]) => [url, b.creative, b.text]),
    prompts.map((s) => ['./api/studio', true, s]),
  );
  assert.equal(intent('قصة تأسيس بغداد').creative, '');
});

test('Gemini بلا مراجع يبقى مسوّدة، والحدّ لا يوقف الإنتاج ولا يكرّر الاستدعاء', async (t) => {
  let jobs = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url !== './api/studio') return Response.json({ query: { pages: [] } });
    if (++jobs === 1)
      return Response.json({
        basis: 'general',
        scenes: [{ line: 'أول مرة شفت ضباب؟' }, { line: 'خلينا نشوف شلون يصير.' }],
        sources: [],
      });
    return Response.json({ error: 'انتهت حصّة Gemini.' }, { status: 429 });
  });
  const draft = await makeIdea('ضباب', true, true, fresh());
  assert.equal(draft.basis, 'general');
  assert.equal(draft.review, true);
  assert.match(draft.warning, /معرفة Gemini/);
  assert.equal(draft.sources.length, 0);
  const quota = await makeIdea('موضوع غريب', true, true, fresh());
  assert.equal(quota.basis, 'brief');
  assert.match(quota.warning, /حصّة/);
  assert.equal(jobs, 2);
});

test('بحث عراقي قصير وربط العنوان الإنجليزي بصفحة عربية', async (t) => {
  assert.equal(keywords(intent('اريدك تسويلي ريلز عن شلون تتكون الغيوم؟').queries[0]), 'الغيوم');
  assert.equal(intent('فيديو عن الثورة العراقية').q, 'الثورة العراقية');
  const queries = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url),
      title = u.searchParams.get('titles');
    queries.push(title);
    const page =
      u.hostname === 'en.wikipedia.org'
        ? { title, langlinks: [{ lang: 'ar', title: 'زرافة' }] }
        : ['الغيوم', 'زرافة'].includes(title)
          ? {
              title,
              pageid: 65,
              extract:
                title +
                ' موضوع المقالة التي نستخدمها للتحقق من البحث. وردت في المقالة تفاصيل مهمة عن تاريخ الاكتشاف.',
            }
          : null;
    return Response.json({ query: { pages: page ? [page] : [] } });
  });
  for (const q of ['شلون تتكون الغيوم؟', 'Giraffe']) {
    const plan = await makeIdea(q, true, false, fresh());
    assert.equal(plan.found, 1);
    assert.equal(plan.sources.length, 1);
  }
  assert.ok(queries.includes('زرافة'));
});
test('إلغاء العمل أو لصق مفتاح لا ينشئ مسوّدة ولا يرسل استعلاماً', async (t) => {
  const c = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    c.abort();
    throw c.signal.reason;
  });
  await assert.rejects(makeIdea('AQ.' + 'x'.repeat(40), true, true, c.signal), /مفتاح/);
  await assert.rejects(makeIdea('   ', true, true, c.signal), /اكتب/);
  assert.equal(calls, 0);
  await assert.rejects(makeIdea('موضوعي', true, true, c.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('نموذج الجهاز يكتب لموضوع جديد ونرفض نسخ التعليمات والتكرار بدل السكربت', async (t) => {
  const valid =
    'شارع المتنبي من الأماكن المعروفة ببيع الكتب في بغداد.\nيتجوّل القرّاء بين المكتبات، ومن عنوان لعنوان يكتشفون عوالم جديدة.';
  let answer = valid;
  const original = globalThis.LanguageModel;
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({ prompt: async () => answer, destroy() {} }),
  };
  t.after(() => {
    if (original) globalThis.LanguageModel = original;
    else delete globalThis.LanguageModel;
  });
  const run = () => makeIdea('شارع المتنبي', false, false, fresh());
  const a = await run();
  assert.equal(a.basis, 'device');
  assert.equal(a.review, true);
  assert.equal(fullText(a), valid);
  answer = valid + '\nبدون عناوين وبدون ترقيم وبدون أي مقدمات.';
  assert.equal((await run()).basis, 'brief');
  answer = 'شارع المتنبي.\nشارع المتنبي.\nشارع المتنبي فقط.';
  assert.equal((await run()).basis, 'brief');
  answer = valid + '\nتأسس سنة 1234.';
  assert.equal((await run()).basis, 'brief');
  answer = 'في فيديو قصير، يظهر شارع المتنبي بين مكتبات بغداد.\nتتنقل الكاميرا بين الباعة في السوق القديم.';
  assert.equal((await run()).basis, 'brief');
  answer = 'إعلان لمخبز في البصرة\nتجد عندنا كل ما ترغب فيه من نباتات داخلية للبيت والحديقة.';
  assert.equal((await makeIdea('إعلان لمخبز ورد بالبصرة', false, false, fresh())).basis, 'brief');
});

test('نختار المعلومة المطابقة للسؤال حتى لو عنوان سيرة المخترع مختلف', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    const params = new URL(url).searchParams;
    return Response.json({
      query: {
        pages: params.has('generator')
          ? [
              {
                title: 'عدسات الضوء',
                pageid: 101,
                extract:
                  'اخترع العالم هذا المجهر في القرن الماضي. وُضع المكيف في غرفة منفصلة عن أجهزة المختبر.',
              },
              {
                title: 'ويليس كارير',
                pageid: 104,
                extract:
                  'ويليس كارير مهندس ارتبط اسمه بتصميم أنظمة التبريد. اخترع أول نظام تكييف هواء كهربائي عام 1902.',
              },
            ]
          : [],
      },
    });
  });
  const plan = await makeIdea('سويلي ريلز عن منو اخترع المكيف؟', true, false, fresh());
  assert.match(plan.sources[0][0], /كارير/);
  assert.match(fullText(plan), /1902/);
  assert.doesNotMatch(fullText(plan), /المجهر|تابع وتد/);
});

test('مطابقة فقرة كاملة عن العمر بدل استعمال مقطع من كلمة المستعمرون', async (t) => {
  const intro = 'أدخل المستعمرون هذه الأشجار إلى المنطقة في القرن الثامن عشر.';
  t.mock.method(globalThis, 'fetch', async (url) => {
    const qs = new URL(url).searchParams;
    const extract = qs.has('pageids')
      ? intro + '\n== عمر شجرة الزيتون ==\nشجرة الزيتون تعيش لعدة قرون في ظروف مناسبة.'
      : intro;
    return Response.json({ query: { pages: [{ title: 'زيتون', pageid: 112, extract }] } });
  });
  const plan = await makeIdea('عمر أشجار الزيتون', true, false, fresh());
  assert.match(plan.scenes[1].line, /تعيش/);
  assert.doesNotMatch(plan.scenes[1].line, /المستعمرون/);
});
test('ما نصدّر تلقائياً جواباً مكرراً أو كله أسئلة', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      basis: 'creative',
      scenes: [{ line: 'شنو الفكرة؟' }, { line: 'شنو رأيكم؟' }],
      sources: [],
    }),
  );
  const p = await makeIdea('قصة عن قطة', true, true, fresh());
  assert.equal(p.review, true);
});

test('يرجّح آلية العمل على نص جانبي عن الشحن', async (t) => {
  const extract =
    'عندما توصل بطارية بحمل خارجي فإن تفاعل الأكسدة والاختزال يحول الطاقة الكيميائية إلى كهربائية. يمكن شحن البطاريات الثانوية عن طريق التيار العكسي.';
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ query: { pages: [{ title: 'بطارية', pageid: 101, extract }] } }),
  );
  const plan = await makeIdea('شلون تعمل البطاريات؟', true, false, fresh());
  assert.match(fullText(plan), /تفاعل الأكسدة/);
  assert.doesNotMatch(fullText(plan), /التيار العكسي/);
});
