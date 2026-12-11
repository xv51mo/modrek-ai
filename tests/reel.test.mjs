import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, chooseModels, google, wav, InvalidKeyError } from '../reel/google.js';
import { clock, timeline } from '../reel/player.js';

const sample = {
  scenes: Array.from({ length: 5 }, (_, i) => ({ narration: 'نص ' + i, image_prompt: 'scene ' + i })),
  veo_prompt: 'movie',
};
test('Validate the complete script before generating any media', () => {
  assert.deepEqual(parsePlan('JSON\n' + JSON.stringify(sample)), sample);
  for (const value of [
    '',
    '{}',
    JSON.stringify({ ...sample, scenes: sample.scenes.slice(1) }),
    JSON.stringify({ ...sample, veo_prompt: '' }),
  ])
    assert.throws(() => parsePlan(value));
});
test('Only advertise supported models and distinguish image and text methods', () => {
  const model = (name, method = 'generateContent') => ({
    name: 'models/' + name,
    supportedGenerationMethods: [method],
  });
  const selected = chooseModels([
    model('gemini-2.5-flash-image'),
    model('gemini-2.5-flash-preview-tts'),
    model('gemini-flash-latest'),
    model('veo-3.1-generate-preview', 'predictLongRunning'),
  ]);
  assert.equal(selected.image, 'models/gemini-2.5-flash-image');
  assert.equal(selected.text, 'models/gemini-flash-latest');
  assert.equal(selected.veo, 'models/veo-3.1-generate-preview');
  assert.equal(selected.tts, 'models/gemini-2.5-flash-preview-tts');
  assert.equal(
    chooseModels([model('imagen-4.0-generate-001', 'predict')]).image,
    'models/imagen-4.0-generate-001'
  );
  assert.equal(chooseModels([model('veo-3.1-generate-preview')]).veo, undefined);
});
test('External operation URLs are rejected before sending credentials', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ name: 'https://other.example/jobs/1' });
  });
  const api = google('test-only', new AbortController().signal);
  await assert.rejects(
    api.movie('models/veo-3.1-generate-preview', 'test', {}, () => {}),
    /رابط/
  );
  assert.equal(calls, 1);
});
test('A rejected Veo poll resumes the same operation and never triggers image purchases', async (t) => {
  const paths = [],
    job = {};
  t.mock.method(globalThis, 'fetch', async (url) => {
    paths.push(url.pathname);
    if (paths.length === 1) return Response.json({ name: 'operations/42' });
    return new Response(null, { status: 503 });
  });
  const api = google('test-only', new AbortController().signal);
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      api.movie('models/veo-3.1-generate-preview', 'test', job, () => {}),
      /503/
    );
  assert.deepEqual(paths, [
    '/v1beta/models/veo-3.1-generate-preview:predictLongRunning',
    '/v1beta/operations/42',
    '/v1beta/operations/42',
  ]);
});
test('The dialect applies to the TTS request and sample rate applies to its WAV header', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    assert.match(req.body, /المصرية/);
    assert.doesNotMatch(req.body, /Iraqi/);
    return Response.json({
      candidates: [
        { content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=16000', data: 'AQIDBA==' } }] } },
      ],
    });
  });
  const audio = await google('test-only', new AbortController().signal).voice(
    'models/tts',
    'اختبار',
    'egyptian'
  );
  const view = new DataView(await audio.arrayBuffer());
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(40, true), 4);
  assert.equal(wav(new Uint8Array(200)).size, 244);
});
test('Caption cuts use voice pauses and elapsed time works past a minute', () => {
  const samples = new Float32Array(60000).fill(1);
  samples.fill(0, 21700, 23000);
  const cuts = timeline(['واحد', 'اثنان ثلاثة'], { sampleRate: 10000, getChannelData: () => samples }, 6);
  assert.ok(cuts[1] > 2.17 && cuts[1] < 2.3);
  assert.equal(cuts.at(-1), 6);
  assert.deepEqual(timeline(['', '', ''], null, 12), [0, 4, 8, 12]);
  assert.equal(clock(78.4), '01:18');
});

test('Explicit invalid-key responses are distinguished from other 400s and never echoed', async (t) => {
  const cases = [
    { message: 'API key not valid. Please pass a valid API key. private-test-value' },
    { details: [{ reason: 'API_KEY_INVALID' }] },
    { message: 'Invalid image settings' },
  ];
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: cases.shift() }, { status: 400 })
  );
  const api = google('fake', new AbortController().signal);
  for (const expected of [true, true, false]) {
    await assert.rejects(api.discover(), (error) => {
      assert.equal(error instanceof InvalidKeyError, expected);
      assert.doesNotMatch(error.message, /private-test-value/);
      return true;
    });
  }
  assert.equal(request.mock.callCount(), 3);
});
