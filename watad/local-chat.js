// An optional on-device conversational model. Only immutable engine/model assets are requested.
// Do not load this manually on page start. The download requires an explicit user action.
const root = 'https://unpkg.com/@wllama/wllama@2.3.6/esm/';
const modelURL =
  'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf';
const weights = 396705472;
let llama;
export const ready = () => Boolean(llama);
async function asset(url, hash, signal, isModel) {
  const cache = await globalThis.caches?.open('watad-llm-1').catch(() => null);
  const cached = await cache?.match(url).catch(() => null);
  if (cached) return cached.blob();
  const res = await fetch(url, { credentials: 'omit', integrity: 'sha256-' + hash, signal });
  if (!res.ok) throw Error('download');
  const blob = await res.blob();
  signal.throwIfAborted();
  if (isModel && blob.size !== weights) throw Error('incomplete model');
  await cache?.put(url, new Response(blob)).catch(() => {});
  return blob;
}
export async function loadModel(signal, progress) {
  if (llama) return;
  const blobs = [];
  const url = (blob) => {
    const src = URL.createObjectURL(blob);
    blobs.push(src);
    return src;
  };
  let engine;
  try {
    progress('أجهّز محرّك المحادثة…');
    const js = await asset(root + 'index.min.js', '98Y1HOMCot7DXAf/WMrN1wrq87RsfRkWMIl/izptkH4=', signal);
    const wasm = await asset(
      root + 'single-thread/wllama.wasm',
      'hPGl3jOhZu//FTAn+y2u22Okt+T8+9f5cUWr19swcMs=',
      signal,
    );
    const { Wllama } = await import(url(new Blob([js], { type: 'text/javascript' })));
    signal.throwIfAborted();
    progress('أحمّل نموذج Qwen على جهازك…');
    const data = await asset(modelURL, 'rC2XcSCVpVjjFXP2L0ZqP52TmQiYsOx518l0wXgNUko=', signal, true);
    signal.throwIfAborted();
    progress('أشغّل النموذج…');
    const quiet = () => {};
    engine = new Wllama(
      { 'single-thread/wllama.wasm': url(new Blob([wasm], { type: 'application/wasm' })) },
      { suppressNativeLog: true, logger: { debug: quiet, log: quiet, error: quiet, warn: quiet } },
    );
    await engine.loadModel([data], { n_ctx: 2048, n_threads: 1, n_batch: 128 });
    signal.throwIfAborted();
    llama = engine;
  } catch (e) {
    await engine?.exit().catch(() => {});
    signal.throwIfAborted();
    throw Error('تعذّر تحميل نموذج الجهاز. تأكّد من الاتصال والمساحة أو استخدم Gemini الخاص.', { cause: e });
  } finally {
    blobs.forEach((src) => URL.revokeObjectURL(src));
  }
}
export async function unload() {
  const current = llama;
  llama = null;
  await current?.exit().catch(() => {});
}
export async function localChat(text, history, signal, partial = () => {}) {
  return complete(
    text,
    history,
    signal,
    partial,
    'أجب بالعربية بجمل قصيرة. التزم بالسؤال حصراً. لا تزد معلومات غير مطلوبة ولا تكرر الإجابة.',
    420,
  );
}

// A separate system role avoids treating writing instructions as part of the subject.
export async function localScript(text, signal) {
  const system =
    'You write short Arabic video scripts. Return four connected sentences in Arabic. Begin with a vivid hook. Respect the exact subject and genre. No camera directions or invented facts. Arabic output only.';
  return complete(text, [], signal, () => {}, system, 180);
}
async function complete(text, history, signal, partial, instructions, maxTokens) {
  if (!llama) throw Error('شغّل نموذج الجهاز أولاً.');
  const turn = (role, content) =>
    '<|im_start|>' + role + '\n' + content.replaceAll('<|', '‹|') + '<|im_end|>\n';
  const system = turn('system', instructions + ' /no_think');
  let turns = history.slice(-12);
  let prompt;
  for (;;) {
    prompt =
      system +
      turns.map((t) => turn(t.role, t.text)).join('') +
      turn('user', text) +
      '<|im_start|>assistant\n<think>\n\n</think>\n\n';
    if ((await llama.tokenize(prompt, true)).length <= 1600) break;
    if (!turns.length) throw Error('الرسالة طويلة على نموذج الجهاز، جرّب رسالة أقصر.');
    turns = turns.slice(2);
  }
  signal.throwIfAborted();
  const clean = (s) =>
    s
      .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
      .split('<|')[0]
      .trim();
  const answer = clean(
    await llama.createCompletion(prompt, {
      abortSignal: signal,
      nPredict: maxTokens,
      useCache: true,
      sampling: { temp: 0.22, top_k: 20, top_p: 0.8, penalty_repeat: 1.1 },
      onNewToken: (_id, _piece, s) => partial(clean(s)),
    }),
  );
  signal.throwIfAborted();
  if (!answer) throw Error('ما اكتمل رد نموذج الجهاز. حاول مرّة ثانية.');
  return { answer, sources: [] };
}
