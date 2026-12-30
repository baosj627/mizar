import { chooseFileOptions, chooseFileResult } from './file-picker-validation.mjs';
import { webCaptureSessions as sessions } from './web-capture.mjs';
const error = (code, message) => Object.assign(new Error(message), { code });

/** DOM-only file selection. No filesystem paths or file bytes cross BG messages. */
export function createWebFilePicker(browser, hooks) {
  const doc = browser?.document; let disposed = false; let sequence = 0;
  const pending = new Map();
  let supported = false;
  try {
    const probe = doc?.createElement('input');
    if (probe) probe.type = 'file';
    supported = !!doc?.body && probe?.type === 'file' && 'files' in probe && typeof probe.click === 'function' && !!browser?.URL?.createObjectURL && !!browser?.URL?.revokeObjectURL;
  } catch { /* A named API without a functioning file input is not capability evidence. */ }
  return {
    supported,
    async chooseFile(input = {}) {
      const options = chooseFileOptions(input);
      if (disposed || options.signal?.aborted) throw error('CANCELLED', 'File selection was cancelled');
      if (!supported) throw error('UNSUPPORTED', 'This browser cannot provide an owned file picker');
      const requestId = input.requestId ?? `web-file-picker-${++sequence}`;
      if (typeof requestId !== 'string' || !requestId || requestId.length > 160) throw error('INVALID_ARGUMENT', 'Invalid file picker requestId');
      if (sessions.has(browser) || hooks.busy()) throw error('RESOURCE_EXHAUSTED', 'A file/media picker or scanner is already open');
      const token = {}; sessions.set(browser, token);
      return new Promise((resolve, reject) => {
        let settled = false, opened = false, layer, field, previousFocus;
        const safe = work => { try { work(); } catch { /* Finish all cleanup regardless of a DOM failure. */ } };
        const releaseSession = () => {
          if (opened) return;
          if (sessions.get(browser) === token) sessions.delete(browser);
          if (field) { field.onchange = null; field.oncancel = null; safe(() => { field.value = ''; }); safe(() => field.remove()); }
        };
        const finish = (value, failure) => {
          if (settled) return; settled = true; clearTimeout(timer); pending.delete(requestId);
          safe(() => options.signal?.removeEventListener('abort', cancel));
          safe(() => browser.removeEventListener?.('keydown', key));
          for (const event of ['pagehide', 'popstate', 'hashchange']) safe(() => browser.removeEventListener?.(event, cancel));
          // File dialogs are not abortable. Preserve this hidden event target
          // and the shared lease until the real change/cancel event, even when
          // timeout/dispose has already rejected the business Promise.
          if (opened && field) safe(() => doc.body.append(field));
          safe(() => layer?.remove()); safe(() => previousFocus?.focus?.()); releaseSession();
          if (failure) reject(failure); else resolve(value);
        };
        const cancel = () => finish(undefined, error('CANCELLED', 'File selection was cancelled'));
        const key = event => { if (event.key === 'Escape' && !opened) cancel(); };
        const timer = setTimeout(() => finish(undefined, error('TIMEOUT', 'File selection timed out; the system picker may still be open')), options.timeout);
        const normalize = value => value?.code && typeof value.code === 'string' ? value : error(value?.name === 'NotAllowedError' || value?.name === 'SecurityError' ? 'PERMISSION_DENIED' : 'MEDIA_ERROR', value?.message || 'File selection failed');
        pending.set(requestId, cancel);
        try {
          options.signal?.addEventListener('abort', cancel, { once: true });
          if (options.signal?.aborted) { cancel(); return; }
          previousFocus = doc.activeElement;
          const view = hooks.panel('选择文件'); layer = view.layer;
          field = doc.createElement('input'); field.type = 'file'; field.multiple = options.count > 1;
          field.accept = options.extensions?.map(extension => `.${extension}`).join(',') ?? ''; field.style.display = 'none';
          field.onchange = () => {
            opened = false;
            if (settled || disposed) { releaseSession(); return; }
            const selected = Array.from(field.files ?? []); const files = [];
            try {
              if (!selected.length) { cancel(); return; }
              chooseFileResult({ source: 'system', files: selected.map((file, index) => ({ id: `pending-${index}`, path: 'browser-selected-file', size: file.size, name: file.name, mimeType: file.type })) }, options);
              // Only browser-supplied File objects enter the shared registry;
              // names are display metadata and never an authority or path.
              for (const file of selected) files.push(hooks.register(file));
              finish(chooseFileResult({ files, source: 'system' }, options));
            } catch (failure) { for (const file of files) safe(() => hooks.release(file.id)); finish(undefined, normalize(failure)); }
          };
          field.oncancel = () => { opened = false; if (settled) releaseSession(); else cancel(); };
          const choose = hooks.button('打开系统文件选择器', () => {
            if (settled || opened) return;
            // Lynx BG cannot forward transient user activation; invoke inside
            // this host-owned click handler and never on initial API dispatch.
            opened = true;
            try { if (typeof field.showPicker === 'function') field.showPicker(); else field.click(); }
            catch (failure) { opened = false; finish(undefined, normalize(failure)); }
          });
          view.card.append(field, choose, hooks.button('取消', cancel, 'secondary'));
          browser.addEventListener?.('keydown', key);
          for (const event of ['pagehide', 'popstate', 'hashchange']) browser.addEventListener?.(event, cancel);
          choose.focus();
        } catch (failure) { finish(undefined, normalize(failure)); }
      });
    },
    cancel(requestId) { pending.get(requestId)?.(); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending.values()]) cancel(); },
  };
}
