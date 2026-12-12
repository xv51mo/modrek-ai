import { intent, research, draft, polish, normalize, direction, selectEvidence } from './writer.js?v=3';

export const hasSecret = (text) => /(?:AIza[\w-]{20,}|AQ\.[\w-]{25,}|sk-[\w-]{20,})/.test(text);
const words = (s) => s.match(/\S+/gu) || [];
// Break only between words, preserving punctuation, whitespace and paragraph breaks.
export function exactScript(text) {
  if (!text.trim()) throw Error('الصق السكربت أولاً.');
  const pieces = [];
  let line = '';
  for (const token of text.match(/\s*\S+\s*/gu) || []) {
    if (
      line &&
      (words(line).length >= 15 ||
        line.length + token.length > 145 ||
        /\n\s*$/u.test(line) ||
        (/[.؟!؛]\s*$/u.test(line) && words(line).length >= 4))
    ) {
      pieces.push(line);
      line = '';
    }
    line += token;
  }
  if (line) pieces.push(line);
  const scenes = pieces.map((line, i) => ({
    title: words(line).slice(0, 5).join(' '),
    line,
    art: direction(line, i),
  }));
  return {
    literal: true,
    headline: scenes[0].title,
    category: 'سكربت',
    scenes,
    caption: '',
    pages: [],
    sources: [],
    found: 0,
  };
}
export const fullText = (plan) => plan.scenes.map((s) => s.line).join(plan.literal ? '' : '\n');
export const sourcesOnly = (rows) =>
  Array.isArray(rows)
    ? rows
        .filter(
          (r) =>
            Array.isArray(r) &&
            typeof r[0] === 'string' &&
            typeof r[1] === 'string' &&
            /^https:\/\//i.test(r[1]),
        )
        .slice(0, 18)
    : [];
export async function askStudio(mode, text, history, signal) {
  const r = await fetch('./api/studio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Watad': 'studio' },
    body: JSON.stringify({
      mode,
      text,
      history: history.slice(-8).map(({ role, text }) => ({ role, text: text.slice(0, 2400) })),
    }),
    signal,
  });
  const data = await r.json();
  if (!r.ok) throw Error(data?.error || 'تعذّر الاتصال بالخادم.');
  data.sources = sourcesOnly(data.sources);
  if (mode === 'chat' && data.answer) return data;
  if (!data.sources.length || !data.scenes?.length) throw Error('تعذّر توثيق البحث.');
  return {
    ...data,
    category: 'بحث',
    pages: [],
    found: 0,
    google: true,
    report: 'مصادر بحث Google',
    scenes: data.scenes.map((s, i) => ({
      ...s,
      art: direction(s.line, i) === 'chip' ? 'chip' : s.art || direction(s.line, i),
    })),
  };
}
export async function makeIdea(text, online, cloud, signal, stage) {
  let warning = '';
  if (cloud && online) {
    try {
      return await askStudio('idea', text, [], signal);
    } catch (e) {
      signal.throwIfAborted();
      warning =
        (/[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر الوصول إلى Gemini.') + ' استخدمت بحث وتد.';
    }
  }
  const req = intent(text);
  const info = await research(req, online, signal);
  stage();
  if (!info.sources.length && !req.local && !req.tools) {
    if (words(text).length < 8)
      throw Error(
        (warning ? warning + ' ' : '') +
          'ما حصلت مصادر كافية لهالفكرة. حدّد الموضوع أكثر أو اختار «سكربت» حتى أستخدم كلامك حرفياً.',
      );
    return {
      ...exactScript(text),
      warning: [warning, 'ما حصلت مصادر مطابقة، استخدمت نصّك فقط.'].filter(Boolean).join(' '),
    };
  }
  const plan = await polish(draft(req, info), globalThis.LanguageModel, signal);
  return { ...plan, warning };
}
export async function chat(text, history, online, cloud, signal) {
  let warning = '';
  if (cloud && online) {
    try {
      return await askStudio('chat', text, history, signal);
    } catch (e) {
      signal.throwIfAborted();
      warning =
        (/[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر الوصول إلى Gemini.') +
        ' استخدمت المساعد المحلي.';
    }
  }
  const previous = history.at(-1);
  const key = normalize(text);
  const reply = (answer, sources = [], topic = '') => ({ answer, sources, topic, warning });
  if (/^(هلا|هاي|مرحبا|اهلا|السلام عليكم|شلونك|شنو تكدر تسوي|hello|hi)$/.test(key))
    return reply('هلا بيك! اكتب موضوع أبحث عنه، وبعدها تگدر تطلب مني أختصر الجواب أو أحوّله لسكربت.');
  if (previous && /^(?:اختصر|لخص|اقصر|اختصره|لخصه|الزبد[هة])/.test(key)) {
    const summary = previous.text
      .split(/(?<=[.؟!])\s+|\n+/u)
      .filter(Boolean)
      .slice(0, 2)
      .join(' ');
    return reply(summary, previous.sources, previous.topic);
  }
  if (previous && /^(?:مصدر|شنو المصدر|وين المصدر|المصادر|اريد المصادر)/.test(key))
    return reply(
      previous.sources?.length ? 'هاي المراجع اللي اعتمدت عليها.' : 'الرد السابق ما بيه مصدر خارجي.',
      previous.sources,
      previous.topic,
    );
  if (
    previous?.topic &&
    /^(?:حوله|سويه|اكتبه|رتبه|اكتب لي|اكتبلي|انطيني|اريد)\s*(?:الي |لي )?(?:سكربت|سكريبت|ريلز|فيديو|فديو)(?: عنه)?$/.test(
      key,
    )
  )
    return reply(
      previous.topic.replace(/[؟?!]+$/, '') + '؟\n' + previous.text,
      previous.sources,
      previous.topic,
    );
  const follow =
    previous?.topic &&
    /^(?:و?ليش|و?شلون|و?كم|وين|اشرح اكثر|زيدني|وضح|متي|منو|بعد شنو|كمل|وبعدين)( |$)/u.test(key);
  if (previous?.topic && /^(?:عيد|كرر|رجع) (?:الجواب|الكلام|الرد)$/.test(key))
    return reply(previous.text, previous.sources, previous.topic);
  const query = follow ? previous.topic : text;
  const req = intent(query);
  const info = await research(req, online, signal, false);
  if (!info.sources.length)
    return reply(
      'ما لگيت مصدر كافي حتى أجاوب بثقة. اكتب اسم الشي اللي تسأل عنه، أو جرّب Gemini الخاص للمحادثة العامة.',
    );
  if (info.found && !req.local && !req.tools && !req.pair) {
    const facts = info.pages.filter(Boolean).flatMap((p) => p.facts);
    const cues = normalize(text)
      .split(' ')
      .filter((t) => t.length >= 3);
    if (/متى|تاريخ|كم|سنه/.test(key)) cues.push('عام', 'سنه');
    const score = (s) =>
      cues.filter((w) => normalize(s).includes(w)).length - (previous?.text?.includes(s) ? 2 : 0);
    const lines = follow
      ? facts.sort((a, b) => score(b) - score(a)).slice(0, 2)
      : selectEvidence(facts, query).slice(0, 2);
    return reply(lines.join('. ') + '.', info.sources, query);
  }
  const plan = draft(req, info);
  return reply(
    plan.scenes
      .slice(/سكربت|سكريبت/.test(key) ? 0 : 1, -1)
      .map((s) => s.line)
      .join('\n'),
    plan.sources,
    query,
  );
}
