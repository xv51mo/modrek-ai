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
