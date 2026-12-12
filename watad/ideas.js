import { chunk, direction, normalize } from './writer.js?v=6';

const subject = (text) =>
  text
    .replace(
      /^(?:إعلان|اعلان|ترويج|برومو|دعاية|قص[ةه]|حكاية|سيناريو|مشهد|فيلم|حوار|فلم|رسالة|نص تحفيزي|تحفيزي|خاطرة|تهنئة|معايدة|قصيدة|story|promo|ad)\s+/iu,
      '',
    )
    .replace(/^(?:(?:قصير[ةه]?|خيالي[ةه]?|ترويجي|مؤثر[ةه]?|عن|حول|بمناسبة|إلى|الى)\s+)+/u, '')
    .replace(/^ل(?=محل|مطعم|مقهى|متجر|مشروع|تطبيق|منصة|منصه|شركة|شركه|مخبز|مكتبة|صديق|منتج|كافيه)/u, '')
    .trim() || text;

function scenesFrom(lines) {
  return lines
    .flatMap((line) => chunk(line, 18))
    .map((line, i) => ({
      line,
      title: line.split(/\s+/).slice(0, 5).join(' '),
      art: direction(line, i),
    }));
}
function planFor(req, lines, warning, basis) {
  const scenes = scenesFrom(lines);
  return {
    basis,
    category: req.creative ? 'كتابة' : req.category,
    headline: scenes[0].title,
    scenes,
    warning,
    caption: lines[0],
    pages: [],
    found: 0,
    sources: [],
  };
}

// Keep user copy recoverable without turning an unanswered question or a
// creative brief into a made-up story, ad, news item or set of filler questions.
export function fromBrief(req) {
  const plan = planFor(req, [req.q], 'ما توفّر سكربت لهالطلب. احتفظت بنصّك مثل ما هو.', 'brief');
  return { ...plan, review: true, caption: '', original: req.original };
}

export function reviewReason(story, req) {
  const lines = story.scenes.map((s) => s.line.trim());
  const joined = lines.join(' ');
  const normalized = lines.map(normalize);
  if (
    lines.length < 2 ||
    new Set(normalized).size !== lines.length ||
    lines.every((l) => /[؟?]$/.test(l)) ||
    normalize(joined) === normalize(req.original) ||
    /تريد تشرحها لصديقك|حتى تتأكد إنه يشرح|شنو أول شي يخطر ببالك|بدون ترقيم|أدخل عنوان|اكتب (?:هنا|وصف المشهد)/.test(
      joined,
    )
  )
    return 'الرد مكرّر أو ما بيه جواب واضح. راجعه قبل التحريك.';
  if (story.basis === 'general') return story.warning;
  if (story.basis === 'device') return story.warning;
  if (story.usedExcerpts) return story.warning;
  if (story.found && !req.local && !req.tools && !req.pair && /^(?:منو|من |متى|كم )/.test(req.question))
    return 'هذا مقتطف من ويكيبيديا. راجع التفاصيل بالمصدر قبل التحريك.';
  if (story.pages?.some((p) => p?.missingAngle))
    return 'المقال يذكر الموضوع، بس ما لقيت فيه جواب مباشر لسؤالك. راجع المقتطفات قبل التحريك.';
  return '';
}

export function checkIdea(story, req) {
  const reason = reviewReason(story, req);
  return reason
    ? { ...story, review: true, warning: [...new Set([story.warning, reason].filter(Boolean))].join(' ') }
    : story;
}

const task =
  'اكتب بالعربية فقط أربع جمل قصيرة مترابطة لفيديو، كل جملة في سطر جديد. بدون عناوين وبدون ترقيم وبدون أي مقدمات. لا تخترع إحصائيات أو مصادر.';

// Prefer a browser model already installed by the user. An optional Qwen
// download is initiated only via explicit consent and only if necessary.
async function installedModel(request, signal) {
  const model = globalThis.LanguageModel;
  if (!model?.availability || (await model.availability()) !== 'available') return;
  const options = {
    expectedInputs: [{ type: 'text', languages: ['ar'] }],
    expectedOutputs: [{ type: 'text', languages: ['ar'] }],
  };
  if ((await model.availability(options)) !== 'available') return;
  signal.throwIfAborted();
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(22000)]);
  const session = await model.create({ ...options, signal: bounded });
  try {
    return await session.prompt(request, { signal: bounded });
  } finally {
    session.destroy();
  }
}

export async function deviceDraft(req, signal, stage, allowDownload) {
  const request = task + '\n' + (req.creative ? req.q : 'اشرح ببساطة مع مثال: ' + req.q);
  let raw;
  try {
    raw = await installedModel(request, signal);
  } catch {
    signal.throwIfAborted();
  }
  if (!raw) {
    const { ready, loadModel, localScript } = await import('./local-chat.js?v=6');
    if (!ready() && !allowDownload) return;
    if (!ready()) await loadModel(signal, stage);
    stage('نموذج الجهاز يكتب السكربت…');
    raw = (
      await localScript(req.creative ? 'اكتب ' + req.q : 'اشرح في فيديو قصير باللغة العربية ' + req.q, signal)
    ).answer;
  }
  signal.throwIfAborted();
  const lines = [
    ...new Set(
      raw
        .split(/\n+|(?<=[.!؟])\s+/u)
        .map((l) =>
          l
            .replace(/^[\s#*•-]+|^\s*[0-9٠-٩]+[.)]\s*/gu, '')
            .replaceAll('**', '')
            .trim(),
        )
        .filter((l) => l.length > 4),
    ),
  ];
  const ask = [
    ...new Set(
      normalize(subject(req.q))
        .split(' ')
        .filter((x) => x.length >= 3 && !/^(شلون|كيف|ليش|شنو|اريد|منو)$/.test(x)),
    ),
  ];
  const output = normalize(lines.join(' '));
  const vocabulary = output.split(' ');
  if (new Set(vocabulary).size < 12 || new Set(vocabulary).size < vocabulary.length * 0.45) return;
  if (
    lines.length < 2 ||
    lines.length > 10 ||
    /^في (?:هذا ال)?فيديو (?:قصير|نري|نستعرض|يظهر)/.test(output) ||
    (lines.length === 2 && lines[0].split(/\s+/).length < 6) ||
    raw.length > 1500 ||
    /بدون (?:عناوين|ترقيم|مقدمات)|لا (?:تخترع|تدع|تقدم ارقام|تزد معلومات)|جمل (?:مترابطه|قصيره)|كل جمله (?:في سطر|بسطر)|اكتب بالعربيه فقط|لا تضف (?:معلومات|مصادر)|تعليمات التصوير/.test(
      output,
    ) ||
    !/[\u0600-\u06ff]/.test(raw) ||
    /https?:|<\||<think|(?:AIza|AQ\.|sk-)[\w-]{20}/i.test(raw) ||
    ask.filter((t) => output.includes(t)).length < Math.min(2, ask.length) ||
    (output.match(/\d+/g) || []).some((n) => !(normalize(req.original).match(/\d+/g) || []).includes(n))
  )
    return;
  return planFor(req, lines, 'كتبها نموذج الجهاز بدون مراجع. راجع النص قبل النشر.', 'device');
}
