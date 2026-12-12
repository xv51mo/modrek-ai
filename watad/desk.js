import { intent, research, draft, polish, direction } from './writer.js?v=6';
import { fromBrief, deviceDraft, checkIdea } from './ideas.js?v=6';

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
export async function askStudio(mode, text, history, signal, search = false, creative = false) {
  const r = await fetch('./api/studio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Watad': 'studio' },
    body: JSON.stringify({
      mode,
      text,
      search,
      ...(creative ? { creative } : {}),
      history: recentTurns(history),
    }),
    signal,
  });
  const data = await r.json().catch(() => {
    throw Error('تعذّر فتح الجلسة الخاصة. أعد تسجيل الدخول وحاول مرّة ثانية.');
  });
  if (!r.ok) throw Error(data?.error || 'تعذّر الاتصال بالخادم.');
  data.sources = sourcesOnly(data.sources);
  if (mode === 'chat') {
    if (typeof data.answer !== 'string' || !data.answer.trim()) throw Error('ما اكتمل الجواب، أعد المحاولة.');
    return data;
  }
  const verified = data.sources.length > 0;
  if (!Array.isArray(data.scenes) || !data.scenes.length || data.scenes.some((s) => !s?.line?.trim()))
    throw Error('ما اكتمل السكربت.');
  if (!verified && !['general', 'creative'].includes(data.basis)) throw Error('تعذّر توثيق البحث.');
  return {
    ...data,
    category: verified ? 'بحث' : 'كتابة',
    pages: [],
    found: 0,
    google: verified,
    warning:
      verified && data.usedExcerpts
        ? 'تعذّرت إعادة الصياغة، فرتّبت مقتطفات البحث الموثّقة كمشاهد.'
        : verified || data.basis === 'creative'
          ? ''
          : 'مسوّدة من معرفة Gemini العامة، ما توفّرت مصادر للبحث. راجع الحقائق قبل النشر.',
    report: verified ? 'مصادر بحث Google' : '',
    scenes: data.scenes.map((s, i) => ({
      ...s,
      art: direction(s.line, i) === 'chip' ? 'chip' : s.art || direction(s.line, i),
    })),
  };
}
export async function makeIdea(text, online, cloud, signal, stage = () => {}, allowDownload = false) {
  signal.throwIfAborted();
  if (!text.trim()) throw Error('اكتب فكرة أولاً.');
  if (hasSecret(text)) throw Error('احذف أي مفتاح خاص من النص.');
  const req = intent(text);
  let warning = '',
    general;
  if (cloud && online) {
    try {
      stage(req.creative ? 'أكتب السكربت من وصفك…' : 'أبحث عن مصادر لفكرتك…');
      const story = await askStudio('idea', text, [], signal, false, !!req.creative);
      signal.throwIfAborted();
      if (story.google || story.basis === 'creative') return checkIdea(story, req);
      general = story;
    } catch (e) {
      signal.throwIfAborted();
      warning = /[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر الوصول إلى Gemini.';
    }
  }
  if (!req.creative) {
    const info = await research(req, online, signal);
    stage('أرتّب السكربت…');
    // An answer to the actual question is preferable to a generic biography
    // returned for the same keyword. Keep its unverified status visible.
    if (general && (req.category === 'أخبار' || !info.found || info.pages.some((p) => p?.missingAngle))) {
      info.pages.forEach((p) => p?.image?.close());
      return checkIdea(general, req);
    }
    if (info.sources.length && (!req.pair || req.local || info.found === 2)) {
      const plan = await polish(draft(req, info), globalThis.LanguageModel, signal);
      return checkIdea({ ...plan, warning: warning && warning + ' استخدمت مراجع وتد.' }, req);
    }
    if (general) return checkIdea(general, req);
  }
  stage('أصيغ مسوّدة من فكرتك…');
  let plan;
  try {
    plan = await deviceDraft(req, signal, stage, allowDownload);
  } catch (e) {
    signal.throwIfAborted();
    warning = warning || 'تعذّر تشغيل نموذج الجهاز.';
  }
  signal.throwIfAborted();
  plan = plan ? checkIdea(plan, req) : fromBrief(req);
  return { ...plan, warning: [warning, plan.warning].filter(Boolean).join(' ') };
}
// Keep whole exchanges so an assistant message never becomes the opening instruction.
export function recentTurns(history) {
  const result = [];
  let room = 32000;
  for (let i = history.length - 2; i >= 0 && result.length < 24; i -= 2) {
    const pair = history.slice(i, i + 2);
    if (pair[0].role !== 'user' || pair[1].role !== 'assistant') continue;
    room -= pair[0].text.length + pair[1].text.length;
    if (room < 0) break;
    result.unshift(...pair.map(({ role, text }) => ({ role, text })));
  }
  return result;
}
export async function chat(text, history, search, cloud, signal, partial) {
  if (cloud) return askStudio('chat', text, history, signal, search);
  const { localChat } = await import('./local-chat.js?v=6');
  return localChat(text, history, signal, partial);
}
