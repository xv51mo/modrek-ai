// Link-only bridge. The public editor never receives production credentials or
// forwards its topic, project state or recordings to the private studio.
export const MOTION_LINK_KEY = 'watad-private-motion-v1';

export function motionCodespaceLink(value) {
  if (typeof value !== 'string' || value.length > 180) return null;
  const match = /^https:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)-(\d{1,5})\.app\.github\.dev(?:\/(?:motion\/?)?)?$/i.exec(
    value.trim(),
  );
  if (!match) return null;
  const [, name, port] = match;
  if (name.length + port.length + 1 > 63 || String(Number(port)) !== port || Number(port) < 1 || Number(port) > 65535)
    return null;
  return `https://${name.toLowerCase()}-${port}.app.github.dev/motion`;
}

export async function findMountedMotion(href, fetcher = globalThis.fetch) {
  try {
    const page = new URL(href);
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(page.hostname);
    if (
      (page.protocol !== 'https:' && !(isLoopback && page.protocol === 'http:')) ||
      /(^|\.)github\.io$/i.test(page.hostname)
    )
      return null;
    const response = await fetcher(new URL('/motion/status', page.origin), {
      method: 'GET',
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || ''))
      return null;
    const status = await response.json();
    return status?.service === 'watad-motion' && status.path === '/motion'
      ? new URL('/motion', page.origin).href
      : null;
  } catch {
    return null;
  }
}

function bindMotionEntry(doc) {
  const el = (id) => doc.getElementById(id);
  const card = el('motionEntry');
  if (!card) return;
  const view = doc.defaultView;
  const launch = el('openMotionBtn');
  const configure = el('configureMotionBtn');
  const message = el('motionStatus');
  const dialog = el('motionLinkModal');
  const form = el('motionLinkForm');
  const field = el('motionLinkInput');
  const error = el('motionLinkError');
  const clear = el('removeMotionLinkBtn');
  let mounted = null, saved = null;
  try {
    saved = motionCodespaceLink(view.localStorage.getItem(MOTION_LINK_KEY));
  } catch {
    // Keep the entry usable even when storage is disabled in private browsing.
  }

  function refresh() {
    const destination = mounted || saved;
    launch.hidden = !destination;
    if (destination) launch.href = destination;
    else launch.removeAttribute('href');
    configure.hidden = Boolean(mounted);
    configure.textContent = saved ? 'تغيير الرابط' : 'ربط Codespace خاص';
    clear.hidden = !saved;
    message.textContent = mounted
      ? 'الاستوديو الخاص موجود على هذا الخادم.'
      : saved
        ? 'يفتح الرابط المحفوظ. قد يطلب GitHub تسجيل الدخول.'
        : 'يحتاج خادماً خاصاً. أدوات التحرير هنا تبقى مثل ما هي.';
  }

  function setSaved(url) {
    saved = url;
    try {
      if (url) view.localStorage.setItem(MOTION_LINK_KEY, url);
      else view.localStorage.removeItem(MOTION_LINK_KEY);
      return true;
    } catch {
      return false;
    }
  }

  configure.addEventListener('click', () => {
    field.value = saved || '';
    error.textContent = '';
    field.removeAttribute('aria-invalid');
    dialog.showModal();
  });
  el('closeMotionLinkBtn').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    field.value = '';
    error.textContent = '';
    field.removeAttribute('aria-invalid');
    if (!configure.hidden) configure.focus();
    else launch.focus();
  });
  clear.addEventListener('click', () => {
    const persisted = setSaved(null);
    refresh();
    dialog.close();
    if (!persisted) message.textContent = 'مسحت الرابط من هالصفحة فقط. مساحة التخزين غير متاحة.';
  });
  field.addEventListener('input', () => {
    error.textContent = '';
    field.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = motionCodespaceLink(field.value);
    if (!url) {
      field.setAttribute('aria-invalid', 'true');
      error.textContent = 'ألصق رابط المنفذ من Codespaces بصيغة https ومن دون إضافات أو مفاتيح.';
      field.focus();
      return;
    }
    const persisted = setSaved(url);
    refresh();
    dialog.close();
    if (!persisted) message.textContent = 'الرابط متاح بهالصفحة فقط إلى أن تسوي تحديث.';
  });

  card.hidden = false;
  refresh();
  void findMountedMotion(view.location.href).then((found) => {
    if (found) {
      mounted = found;
      refresh();
    }
  });
}

if (typeof document !== 'undefined') bindMotionEntry(document);
