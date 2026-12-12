import { chunk, direction, normalize } from './writer.js?v=5';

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

// Last resort for devices without a model or web evidence. Do not present
// an unknown claim as a fact, or fabricate dates, product specs or citations.
export function fromBrief(req) {
  const parts = subject(req.q)
    .split(/[\n؛،!?؟]+|\.(?=\s|$)/u)
    .map((x) => x.trim())
    .filter(Boolean);
  const [first, ...details] = parts.length ? parts : [req.q];
  const [focus, ...rest] = chunk(first, 12);
  const body = [...rest, ...details];
  let lines;
  if (req.creative === 'ad') {
    const name = focus.split(/\s+(?:يقدّم|يقدم|يوفّر|يوفر|يبيع|لبيع|متخصص|مختص|بيه|بيها)\s+/)[0];
    const pitch = focus.slice(name.length).trim();
    lines = [name, ...(pitch ? [pitch] : []), ...body];
    if (lines.length < 3) {
      const hook = /مطعم|مخبز|مقهى|حلويات|كافيه|مطبخ/.test(name)
        ? 'أكو طعم يخليك ترجع لنفس المكان، تذكر آخر مرة حسّيت بيه؟'
        : /تطبيق|منص[ةه]|برنامج/.test(name)
          ? 'لو تگدر تختصر خطوة من يومك، شنو تختار؟'
          : 'إذا هالتفصيلة تفرق وياك، خلّينا نتعرّف.';
      lines.unshift(hook);
    }
    lines.push('راسلنا حتى تعرف أكثر عن ' + name + '.');
  } else if (req.creative === 'story') {
    const who = focus.split(/\s+/)[0];
    if (body.length) lines = [focus, ...body];
    else if (/ضايع|ضاع|تائه|مفقود|تايه|يدوّر|يبحث/.test(focus))
      lines = [
        focus + '، والليل قرب.',
        'رجع لنفس الزاوية اللي مرّ بيها الصبح.',
        'بين أصوات الشارع سمع صوت يعرفه زين.',
        'ركض باتجاه الصوت، ولكى باب البيت مفتوح والكل ينتظره.',
      ];
    else
      lines = [
        'تخيّل المشهد… ' + focus + '.',
        'وفجأة، كل شي حوله توقّف، حتى عقارب الساعة.',
        'طلعت قدّامه ورقة مكتوب عليها «إذا تريد الوقت يرجع، غيّر نهاية الحكاية».',
        'شطب آخر كلمة وكتب «البداية».',
        'دقّت الساعة، وابتدت حكاية ' + who + ' من جديد.',
      ];
  } else if (req.creative === 'writing') {
    lines = /تهنئ|معايد/.test(req.q)
      ? [focus, ...body, 'ألف مبروك من القلب، عسى هالفرحة تدوم.', 'وكل يوم جاي يحمل إلكم فرحة أكبر.']
      : [
          focus,
          ...body,
          'مرّات نأجّل الكلمة الحلوة وننتظر الوقت المناسب.',
          'اليوم حبيت أگولها، لأن هاللحظة تعنيلي هواية.',
        ];
  } else if (req.pair) {
    const [a, b] = req.pair;
    lines = [
      a + ' لو ' + b + '؟',
      'اختار شغلة تهمّك وجرّبها بنفس الظروف على الاثنين.',
      'شنو اللي عجبك بأول تجربة ويّه ' + a + '؟',
      'ولمن جرّبت ' + b + '، شنو تغيّر بالنتيجة؟',
    ];
  } else if (req.category === 'أخبار') {
    lines = [
      'شنو نعرف عن هالخبر؟',
      focus,
      ...body,
      'قبل ما نعتمده، وين نُشر أول مرّة؟',
      'نحتاج نراجع المصدر الأصلي وتاريخ الإعلان حتى نتأكد.',
    ];
  } else if (body.length) {
    lines = [focus, ...body];
  } else {
    const isQuestion = /^(?:ليش|كم|شلون|كيف|منو|متى|وين|شنو|هل|لماذا|من هو|ما هي|شنهي)\s/.test(first);
    lines = [
      isQuestion ? first + '؟' : 'شنو أول شي يخطر ببالك من تسمع «' + first + '»؟',
      'تخيّل تريد تشرحها لصديقك بمثال من يومك.',
      'أي مثال تختار، وشلون تتأكد إنّه يشرح الفكرة صح؟',
    ];
  }
  return planFor(
    req,
    lines,
    req.creative
      ? 'مسوّدة من قالب محلي ووصفك. تگدر تعدّلها قبل النشر.'
      : 'مسوّدة مبدئية من فكرتك بلا توثيق. راجعها قبل النشر.',
    'brief',
  );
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
    const { ready, loadModel, localScript } = await import('./local-chat.js?v=5');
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
