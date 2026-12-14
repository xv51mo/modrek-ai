import {
  DRAFT_KEY,
  MAX_PROJECT_BYTES,
  loadDraft,
  saveDraft,
  removeDraft,
  serializeProject,
  parseProject,
} from './projects.js?v=1';

const $ = (id) => document.getElementById(id);
const hasWork = (state) =>
  Object.values(state.inputs || {}).some((value) => value.trim()) ||
  !!(state.plan || state.review || state.media?.clip);

// Project files contain editing instructions. Loading one never renders media,
// starts a model, follows source URLs, or restores a conversation.
export function bindProjects({ capture, restore, reset, busy, report, toast }) {
  let storage;
  try {
    storage = window.localStorage;
  } catch {}
  let timer,
    enabled = false,
    loading = false,
    dirty = false,
    conflict = false,
    recoveryError = '',
    lastStored = null;

  function status(text, error = false) {
    $('projectStatus').textContent = text;
    $('projectStatus').dataset.state = error ? 'error' : 'saved';
  }
  function currentRaw() {
    try {
      return storage?.getItem(DRAFT_KEY) || null;
    } catch {
      return null;
    }
  }
  function lock() {
    const blocked = loading || busy();
    $('saveProjectBtn').disabled = blocked || !hasWork(capture());
    $('openProjectBtn').disabled = blocked;
    $('newProjectBtn').disabled = blocked;
  }
  function conflictMessage() {
    status('مسودة أحدث انحفظت بتبويب ثاني. احفظ شغلك بملف مشروع ثم أعد تحميل الصفحة.', true);
  }
  function flush() {
    clearTimeout(timer);
    if (!enabled || loading || !dirty) return;
    lock();
    // An older app must never erase a newer or damaged stored project merely
    // because its empty page is being closed. Explicit import/reset can replace it.
    if (recoveryError) return status(recoveryError, true);
    if (conflict || currentRaw() !== lastStored) {
      conflict = true;
      conflictMessage();
      return;
    }
    const state = capture();
    const result = hasWork(state) ? saveDraft(storage, state) : removeDraft(storage);
    if (result.error) {
      status(result.error.message + ' تگدر تحفظ نسخة من زر «حفظ المشروع».', true);
      return;
    }
    lastStored = currentRaw();
    dirty = false;
    status(hasWork(state) ? 'المسودة محفوظة على هذا الجهاز.' : 'المسودة تُحفظ تلقائياً على هذا الجهاز.');
  }
  function changed() {
    if (!enabled || loading) return;
    dirty = true;
    lock();
    clearTimeout(timer);
    if (recoveryError) return status(recoveryError, true);
    if (conflict) return conflictMessage();
    status('دا أحفظ المسودة…');
    timer = setTimeout(flush, 300);
  }
  async function start() {
    loading = true;
    lock();
    const result = loadDraft(storage);
    lastStored = currentRaw();
    try {
      if (result.error) {
        const notice = result.error.message + ' احفظ شغلك الجديد بملف، أو اختار «مشروع جديد» لبدء مسودة جديدة.';
        if (lastStored !== null) recoveryError = notice;
        status(notice, true);
      }
      else if (result.project) {
        await restore(result.project);
        status('رجعت مسودتك. التصدير يبدأ فقط لما تضغط الزر.');
      }
    } catch {
      recoveryError = 'تعذّر عرض المسودة. نسختك المحفوظة باقية؛ أعد تحميل الصفحة.';
      status(recoveryError, true);
    } finally {
      loading = false;
      enabled = true;
      lock();
    }
  }
  $('saveProjectBtn').onclick = () => {
    if (busy() || loading) return;
    try {
      const json = serializeProject(capture());
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'watad-' + new Date().toISOString().slice(0, 10) + '.watad.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      flush();
      toast('نسخة المشروع جاهزة للحفظ. احتفظ بالفيديو والتسجيل الأصليين وياها.');
    } catch (error) {
      report(error.message);
    }
  };
  $('openProjectBtn').onclick = () => {
    if (!busy() && !loading) $('projectFile').click();
  };
  $('projectFile').onchange = async () => {
    const file = $('projectFile').files[0];
    $('projectFile').value = '';
    if (!file || busy() || loading) return;
    try {
      if (file.size > MAX_PROJECT_BYTES) throw Error('ملف المشروع كبير جداً. اختار ملف مشروع وتد صالح.');
      // Complete validation happens before touching the current work.
      const next = parseProject(await file.text());
      if (busy() || loading) return;
      clearTimeout(timer);
      loading = true;
      lock();
      report();
      await restore(next);
      conflict = false;
      recoveryError = '';
      lastStored = currentRaw();
      loading = false;
      dirty = true;
      flush();
      toast('انفتح المشروع. راجعه وأعد اختيار ملفاته قبل التصدير.');
    } catch (error) {
      report(error.message || 'تعذّر فتح ملف المشروع.');
    } finally {
      loading = false;
      lock();
    }
  };
  $('newProjectBtn').onclick = () => {
    if (!busy() && !loading) $('newProjectModal').showModal();
  };
  $('cancelNewProject').onclick = () => $('newProjectModal').close();
  $('confirmNewProject').onclick = async () => {
    if (busy() || loading) return;
    if (conflict || currentRaw() !== lastStored) {
      $('newProjectModal').close();
      conflict = true;
      return conflictMessage();
    }
    clearTimeout(timer);
    const result = removeDraft(storage);
    if (result.error) {
      $('newProjectModal').close();
      status(result.error.message, true);
      return;
    }
    loading = true;
    lock();
    try {
      await reset();
      lastStored = null;
      dirty = false;
      recoveryError = '';
      $('newProjectModal').close();
      status('مشروع جديد. المسودة تُحفظ تلقائياً على هذا الجهاز.');
    } finally {
      loading = false;
      lock();
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
  window.addEventListener('storage', (event) => {
    if (event.storageArea === storage && (event.key === DRAFT_KEY || event.key === null)) {
      conflict = true;
      clearTimeout(timer);
      conflictMessage();
    }
  });
  return { start, changed, flush, lock };
}
