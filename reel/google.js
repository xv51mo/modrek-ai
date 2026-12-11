// A Pages deployment has no secret store. Only send the in-memory key to the Gemini API.
const api = 'https://generativelanguage.googleapis.com/v1beta/';
export const dialects = {
  iraqi: 'العراقية البغدادية',
  gulf: 'الخليجية',
  egyptian: 'المصرية',
  msa: 'العربية الفصحى',
};

export function parsePlan(text) {
  let plan;
  try {
    plan = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {}
  const valid = (value) => typeof value === 'string' && value.trim();
  if (
    plan?.scenes?.length !== 5 ||
    !Array.isArray(plan.scenes) ||
    plan.scenes.some((s) => !valid(s?.narration) || !valid(s?.image_prompt)) ||
    !valid(plan.veo_prompt)
  )
    throw Error('لم يكتمل السيناريو. اختصر الفكرة وأعد المحاولة.');
  return plan;
}

export function chooseModels(models) {
  const find = (pattern, method = 'generateContent') =>
    models.find(
      (m) =>
        /^models\/[a-z0-9._-]+$/i.test(m.name) &&
        pattern.test(m.name) &&
        m.supportedGenerationMethods?.includes(method)
    )?.name;
  const image =
    find(/gemini-.*-image(-preview)?$/) ||
    find(/imagen-4.*generate/, 'predict') ||
    find(/imagen-3.*generate/, 'predict');
  return {
    text: find(/gemini-flash-latest$/) || find(/gemini-[\d.]+-flash(-lite)?(-preview)?$/),
    tts: find(/flash.*tts/),
    veo: find(/veo-3\.1-generate/, 'predictLongRunning') || find(/veo-3.*generate/, 'predictLongRunning'),
    image,
  };
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(id);
      reject(signal.reason);
    };
    const id = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function bytes(base64) {
  if (!base64) throw Error('لم يرجع النموذج ملفًا. راجع الوصف وصلاحيات النموذج.');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

export function wav(data, rate = 24000) {
  const header = new ArrayBuffer(44),
    view = new DataView(header);
  const label = (i, s) => [...s].forEach((c, n) => view.setUint8(i + n, c.charCodeAt(0)));
  label(0, 'RIFF');
  label(8, 'WAVE');
  label(12, 'fmt ');
  label(36, 'data');
  for (const [i, value] of [
    [4, 36 + data.length],
    [16, 16],
    [24, rate],
    [28, rate * 2],
    [40, data.length],
  ])
    view.setUint32(i, value, true);
  for (const [i, value] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(i, value, true);
  return new Blob([header, data], { type: 'audio/wav' });
}

export class InvalidKeyError extends Error {
  constructor() {
    super('رفضت Google مفتاح Gemini لأنه غير صالح. يمكنك تركيب فيديو من صورك وصوتك دون مفتاح.');
  }
}

export function google(key, signal) {
  async function request(path, label, payload, timeout = 90000, download = false) {
    signal.throwIfAborted();
    const url = new URL(path, api);
    if (url.origin !== new URL(api).origin || url.username || url.password)
      throw Error('رابط غير صالح من مزوّد الفيديو.');
    const ctl = new AbortController(),
      abort = () => ctl.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try {
      const res = await fetch(url, {
        method: payload ? 'POST' : 'GET',
        body: payload ? JSON.stringify(payload) : undefined,
        headers: { 'x-goog-api-key': key, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
        signal: ctl.signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: download ? 'follow' : 'error',
      });
      if (!res.ok) {
        if ([400, 401, 403].includes(res.status)) {
          const body = await res.json().catch(() => null);
          const error = body?.error;
          const invalid = Array.isArray(error?.details) &&
            error.details.some((item) => item?.reason === 'API_KEY_INVALID');
          // Never reflect provider messages or request values into the page.
          if (invalid || /api key (?:not valid|expired|is invalid)/i.test(error?.message || '')) {
            throw new InvalidKeyError();
          }
        }
        const reason =
          {
            400: 'تعذّر قبول الطلب. راجع الوصف والإعدادات.',
            401: 'تعذّر التحقق من هوية الطلب.',
            403: 'لا توجد صلاحية لهذا النموذج',
            404: 'النموذج أو الملف غير متاح',
            429: 'تجاوزت حصة الاستخدام. حاول لاحقًا',
            503: 'الخدمة مشغولة. حاول لاحقًا',
          }[res.status] || 'تعذّر إكمال الطلب';
        throw Error(label + ' · ' + res.status + ' — ' + reason);
      }
      return await (download ? res.blob() : res.json());
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      if (ctl.signal.aborted) throw Error(label + ' — انتهت مهلة الطلب.');
      if (e instanceof TypeError || e instanceof SyntaxError)
        throw Error(label + ' — تعذّر الاتصال بخدمة Google أو قراءة الرد.');
      throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  async function discover() {
    const list = [];
    let token = '';
    for (let i = 0; i < 5; i++) {
      const data = await request(
        'models?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''),
        'فحص النماذج',
        null,
        20000
      );
      list.push(...(data.models || []));
      token = data.nextPageToken;
      if (!token) break;
    }
    return chooseModels(list);
  }
  async function generate(model, label, text, config) {
    const response = await request(model + ':generateContent', label, {
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: config,
    });
    const parts = response.candidates?.[0]?.content?.parts?.filter((p) => !p.thought);
    if (!parts?.length) throw Error(label + ' — لم يصل محتوى. جرّب وصفًا مختلفًا.');
    return parts;
  }
  async function plan(model, topic, dialect) {
    const prompt = [
      'اكتب سيناريو ريل قصير من خمسة مشاهد لمُدرك باللهجة ' + dialects[dialect] + '.',
      'ابدأ بسؤال جذاب واختم بخلاصة. التزم بالموضوع ولا تخترع حقائق أو مصادر.',
      'اجعل كل جملة قصيرة بين 4 و10 كلمات. اكتب أوصاف اللقطات بالإنجليزية بمقاس عمودي 9:16 دون كتابة داخل الصورة.',
      'أعد JSON فقط. الحقل reasoning ملخص قصير للمحتوى. الحقل veo_prompt وصف واحد متماسك للفيديو كاملاً.',
      'الحقل scenes مصفوفة من خمسة كائنات بكل منها narration للتعليق وimage_prompt لوصف الصورة.',
      'الموضوع: ' + JSON.stringify(topic),
    ].join('\n');
    const parts = await generate(model, 'كتابة السيناريو', prompt, {
      responseMimeType: 'application/json',
      maxOutputTokens: 4096,
    });
    return parsePlan(parts.map((p) => p.text || '').join(''));
  }
  async function voice(model, text, dialect) {
    const parts = await generate(
      model,
      'التعليق الصوتي',
      'اقرأ النص التالي حرفيًا بصوت واضح وحيوي، بلهجة ' +
        dialects[dialect] +
        '، من دون أي مقدمة أو إضافات.\n' +
        text,
      {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Fenrir' } } },
      }
    );
    const audio = parts.find((p) => p.inlineData)?.inlineData;
    const raw = bytes(audio?.data);
    if (/wav/i.test(audio.mimeType)) return new Blob([raw], { type: 'audio/wav' });
    return wav(raw, Number(audio.mimeType?.match(/rate=(\d+)/)?.[1] || 24000));
  }
  async function picture(model, prompt) {
    if (model.includes('imagen-')) {
      const res = await request(model + ':predict', 'تصميم الصورة', {
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: '9:16' },
      });
      const pic = res.predictions?.[0];
      return new Blob([bytes(pic?.bytesBase64Encoded)], { type: pic?.mimeType || 'image/png' });
    }
    const parts = await generate(model, 'تصميم الصورة', prompt, {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '9:16' },
    });
    const pic = parts.find((p) => p.inlineData)?.inlineData;
    return new Blob([bytes(pic?.data)], { type: pic.mimeType });
  }
  async function movie(model, prompt, job, status) {
    if (!job.name) {
      const res = await request(model + ':predictLongRunning', 'طلب فيديو Veo', {
        instances: [{ prompt }],
        parameters: { aspectRatio: '9:16', sampleCount: 1 },
      });
      if (!res.name) throw Error('لم تصل معرّفات مهمة الفيديو.');
      job.name = res.name;
    }
    for (let i = 0; i < 100; i++) {
      signal.throwIfAborted();
      status('متابعة فيديو Veo · ' + (i + 1));
      const op = await request(job.name, 'متابعة Veo', null, 30000);
      if (op.error) {
        delete job.name;
        throw Error('فشل إنتاج Veo. راجع صلاحياتك أو غيّر وصف الفيديو.');
      }
      if (op.done) {
        const uri = op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
        if (!uri) {
          delete job.name;
          throw Error('لم يُرجع Veo فيديو صالحًا. جرّب وصفًا آخر.');
        }
        return request(uri, 'تحميل فيديو Veo', null, 120000, true);
      }
      await wait(6000, signal);
    }
    throw Error('لا يزال الفيديو قيد المعالجة. أعد المحاولة لمتابعة الطلب نفسه.');
  }
  return { discover, plan, voice, picture, movie };
}
