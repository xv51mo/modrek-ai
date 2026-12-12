// Dedicated worker. Only immutable binary assets are requested. No script text is sent.
const base = 'https://unpkg.com/piper-wasm@0.1.4/build/';
const voice =
  'https://huggingface.co/rhasspy/piper-voices/resolve/main/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx';
const assets = [
  [base + 'piper_phonemize.js', 'fef0c2fc442d24fdef5c7c7cc37d5da2314407640fe11ab1bfe347c723dff19b'],
  [base + 'piper_phonemize.data', '29f1025eb23a5b5c192cd14a6efbce4509402ff265405072ee6f7d1a09b78f8c'],
  [base + 'piper_phonemize.wasm', 'b777cd107a91d2bcc6a1ea46f2c26a662a7407394fe84589198aeaa83dd7a9d6'],
  [base + 'worker/dist/ort.wasm.min.js', '1a0d3d3205155ddf9bf22676301540ec702ed304fc04b3062fbf003248975d27'],
  [
    base + 'worker/dist/ort-wasm-simd.wasm',
    '9bd07bababc65f53d061f457233eeae501be7ceb8a2adb9eef52d87fe776d865',
  ],
  [voice, '4b8adef5312e5fce20abb2b10a2426f423b83a662e1dbb32aa12127a4af38bca'],
];
async function binary([url, hash]) {
  const storage = await self.caches?.open('watad-kareem-v1').catch(() => null);
  const cached = await storage?.match(url).catch(() => null);
  const response = cached || (await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }));
  if (!response.ok) throw Error('download');
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') !== hash) {
    await storage?.delete(url);
    throw Error('integrity');
  }
  if (!cached) await storage?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}
function library(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/javascript' }));
  try {
    importScripts(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function pronunciation(text) {
  const names = {
    ChatGPT: 'تشات جي بي تي',
    GitHub: 'جِت هَب',
    NotebookLM: 'نوت بُك إل إم',
    Knowt: 'نوت',
    Perplexity: 'بيربلكسيتي',
    Claude: 'كلود',
    Cursor: 'كيرسر',
    SSD: 'إس إس دي',
    HDD: 'إتش دي دي',
    'Wolfram Alpha': 'وُلفرام ألفا',
    'وتد تك': 'وَتَد تِك',
  };
  for (const [word, name] of Object.entries(names)) text = text.replaceAll(word, name);
  return text
    .replace(/[٠-٩]/g, (n) => n.charCodeAt(0) - 1632)
    .replace(/[،؛]/g, ',')
    .replace(/؟/g, '?');
}
async function narrate(lines) {
  let loaded = 0;
  const [js, data, wasm, rt, engine, model] = await Promise.all(
    assets.map(async (a) => {
      const bytes = await binary(a);
      postMessage({ loaded: ++loaded });
      return bytes;
    }),
  );
  library(js);
  library(rt);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.wasmBinary = engine;
  const wasmUrl = URL.createObjectURL(new Blob([engine], { type: 'application/wasm' }));
  ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': wasmUrl };
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  let ids;
  const module = await createPiperPhonemize({
    wasmBinary: wasm,
    getPreloadedPackage: () => data,
    print: (s) => {
      ids = JSON.parse(s).phoneme_ids;
    },
    printErr: () => {},
  });
  for (let i = 0; i < lines.length; i++) {
    ids = null;
    module.callMain([
      '-l',
      'ar',
      '--input',
      JSON.stringify([{ text: pronunciation(lines[i]) }]),
      '--espeak_data',
      '/espeak-ng-data',
    ]);
    if (!ids?.length) throw Error('phonemes');
    const { output } = await session.run({
      input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', new BigInt64Array([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.of(0.5, 1, 0.333), [3]),
    });
    const pcm = output.data.slice();
    if (!pcm.length || !pcm.some((v) => Math.abs(v) > 0.01)) throw Error('empty');
    postMessage({ index: i, pcm }, [pcm.buffer]);
  }
  postMessage({ done: true });
}
onmessage = (e) => narrate(e.data).catch((e) => postMessage({ error: e.message }));
