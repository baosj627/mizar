import { webCaptureSessions as sessions } from './web-capture.mjs';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
const error = (code, message) => Object.assign(new Error(message), { code });
function wire(input) {
  let raw; try { raw = sandboxFields(input, ['requestId', 'timeout', 'text', 'url', 'title', 'imageFileId', 'fileId', 'fileType']); } catch { throw error('INVALID_ARGUMENT', 'Invalid system share fields'); }
  const text = (value, max, lines = false) => { if (typeof value !== 'string' || !value.trim() || sandboxUtf8Size(value) > max || (lines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value)) throw error('INVALID_ARGUMENT', 'Invalid system share text'); return value; };
  text(raw.requestId, 160); if (!Number.isSafeInteger(raw.timeout) || raw.timeout < 1 || raw.timeout > 600000) throw error('INVALID_ARGUMENT', 'Invalid system share timeout');
  const value = { requestId: raw.requestId, timeout: raw.timeout };
  if (raw.text !== undefined) value.text = text(raw.text, 16384, true);
  if (raw.title !== undefined) value.title = text(raw.title, 255);
  if (raw.imageFileId !== undefined) value.imageFileId = text(raw.imageFileId, 256);
  if (raw.fileId !== undefined) { value.fileId = text(raw.fileId, 256); if (raw.imageFileId !== undefined || !['pdf','text','doc','docx','xls','xlsx','ppt','pptx','zip','mp4','m4a'].includes(raw.fileType)) throw error('INVALID_ARGUMENT', 'Choose one owned file and its type'); value.fileType = raw.fileType; }
  else if (raw.fileType !== undefined) throw error('INVALID_ARGUMENT', 'A file type requires an owned file');
  if (raw.url !== undefined) { const url = text(raw.url, 8192); if (!/^https:\/\/[^/?#@\s\\]+(?:[/?#].*)?$/i.test(url)) throw error('INVALID_ARGUMENT', 'Share a HTTPS URL'); value.url = url; }
  if (!value.text && !value.url && !value.imageFileId && !value.fileId) throw error('INVALID_ARGUMENT', 'Share text, URL, or an owned file');
  return value;
}
/** Host-thread confirmation preserves Web Share's transient user activation. */
export function createWebDocumentShare(browser, hooks) {
  let disposed = false; const pending = new Map();
  const supported = !!browser?.document?.body && typeof browser?.navigator?.share === 'function' && browser?.isSecureContext === true;
  return {
    capabilities: () => ({ openDocument: false, share: !disposed && supported }),
    openDocument: async () => { throw error('UNSUPPORTED', 'This browser has no managed system document preview contract'); },
    async share(input) {
      input = wire(input);
      if (disposed) throw error('CANCELLED', 'Share owner was retired');
      if (!supported) throw error('UNSUPPORTED', 'Web Share requires a secure supported browser');
      if (sessions.has(browser)) throw error('RESOURCE_EXHAUSTED', 'A system interaction is already open');
      const token = {}; sessions.set(browser, token);
      let lease, data = {}, opened = false;
      try {
        if (input.text) data.text = input.text;
        if (input.url) data.url = input.url;
        if (input.title) data.title = input.title;
        if (input.fileId) {
          lease = hooks.acquire(input.fileId);
          if (!lease?.file || !Number.isSafeInteger(lease.file.size) || lease.file.size < 0 || lease.file.size > 52428800 || typeof lease.file.arrayBuffer !== 'function' || typeof lease.file.slice !== 'function') throw error('RESOURCE_EXHAUSTED', 'Sharing supports actual owned files up to 50MiB');
          const mimes = { pdf:'application/pdf', text:'text/plain', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt:'application/vnd.ms-powerpoint', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip:'application/zip', mp4:'video/mp4', m4a:'audio/mp4' };
          data.files = [new browser.File([lease.file], `document.${input.fileType === 'text' ? 'txt' : input.fileType}`, { type: mimes[input.fileType] })];
          if (typeof browser.navigator.canShare !== 'function' || !browser.navigator.canShare(data)) throw error('UNSUPPORTED', 'This browser cannot share this owned file type');
        }
        if (input.imageFileId) {
          lease = hooks.acquire(input.imageFileId);
          if (!lease?.file || lease.file.size < 1 || lease.file.size > 2097152) throw error('RESOURCE_EXHAUSTED', 'Sharing supports owned images up to 2MiB');
          const bytes = new Uint8Array(await lease.file.slice(0, 8).arrayBuffer());
          const png = bytes.length === 8 && bytes.every((value, index) => value === [137,80,78,71,13,10,26,10][index]);
          const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
          if (!png && !jpeg) throw error('MEDIA_ERROR', 'Share an actual PNG or JPEG image');
          data.files = [new browser.File([lease.file], png ? 'image.png' : 'image.jpg', { type: png ? 'image/png' : 'image/jpeg' })];
          if (typeof browser.navigator.canShare !== 'function' || !browser.navigator.canShare(data)) throw error('UNSUPPORTED', 'This browser cannot share owned image files');
        }
        if (disposed) throw error('CANCELLED', 'Share owner was retired');
        return await new Promise((resolve, reject) => {
          let terminal = false, layer; const finish = (value, failure) => { if (terminal) return; terminal = true; clearTimeout(timer); pending.delete(input.requestId); layer?.remove(); if (failure) reject(failure); else resolve(value); };
          const cancel = () => finish(undefined, error('CANCELLED', 'Share waiting was cancelled; the OS sheet may remain open'));
          pending.set(input.requestId, cancel);
          const timer = setTimeout(() => finish(undefined, error('TIMEOUT', 'Share waiting timed out')), input.timeout);
          const view = hooks.panel('分享'); layer = view.layer;
          const button = hooks.button('打开系统分享', () => {
            if (terminal || opened) return; opened = true; button.disabled = true;
            let work; try { work = browser.navigator.share(data); } catch (failure) { work = Promise.reject(failure); }
            Promise.resolve(work).then(() => finish({ handedOff: true, source: 'web-share', acknowledgement: 'system-completed' }), failure => finish(undefined, error(failure?.name === 'AbortError' ? 'CANCELLED' : failure?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'System sharing did not complete'))).finally(() => { lease?.release(); lease = undefined; if (sessions.get(browser) === token) sessions.delete(browser); });
          });
          view.card.append(button, hooks.button('取消', cancel)); button.focus();
        });
      } finally {
        // The OS cannot be aborted. Keep the image/session through its actual Promise.
        if (!opened) { lease?.release(); if (sessions.get(browser) === token) sessions.delete(browser); }
      }
    },
    cancel(requestId) { pending.get(requestId)?.(); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending.values()]) cancel(); },
  };
}
