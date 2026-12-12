import { intent, research, draft, polish, direction } from './writer.js?v=4';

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
export async function askStudio(mode, text, history, signal, search = false) {
  const r = await fetch('./api/studio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Watad': 'studio' },
    body: JSON.stringify({
      mode,
      text,
      search,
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
  const { localChat } = await import('./local-chat.js?v=4');
  return localChat(text, history, signal, partial);
}
