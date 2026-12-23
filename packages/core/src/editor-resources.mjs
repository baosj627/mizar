import { snapshotWebViewConfiguration, snapshotWebViewData, webViewFields } from './webview-context-validation.mjs';

/** Framework-owned, fixed local editing document. No URL or application override. */
export const EDITOR_TARGET = 'mizar-editor';
const definition = { target: EDITOR_TARGET, entry: 'editor.html', resources: ['editor.html', 'editor.css', 'editor.js', 'channel.js'] };
export function withEditorWebViewConfiguration(input) {
  const config = snapshotWebViewConfiguration(input ?? { targets: [] });
  if (config.targets.some(value => value.target === EDITOR_TARGET)) throw Object.assign(new Error('The framework editor target is reserved'), { code: 'INVALID_ARGUMENT' });
  return { targets: [...config.targets, { ...definition, resources: [...definition.resources] }] };
}
/** The original 16 application slots remain; only the exact sealed framework
 * entry may occupy a seventeenth compile-time slot. Never accepts 17 user targets. */
export function snapshotEditorCompiledConfiguration(input) {
  const raw = webViewFields(input, ['targets']); if (Object.keys(raw).length !== 1) throw Object.assign(new Error('Invalid compiled editor registry'), { code: 'INVALID_ARGUMENT' });
  const targets = snapshotWebViewData(raw.targets);
  if (!Array.isArray(targets) || targets.length > 17) throw Object.assign(new Error('Invalid compiled editor registry'), { code: 'INVALID_ARGUMENT' });
  const editor = targets.filter(value => value?.target === EDITOR_TARGET);
  if (editor.length !== 1 || JSON.stringify(editor[0]) !== JSON.stringify(definition)) throw Object.assign(new Error('Exact compiled editor target required'), { code: 'INVALID_ARGUMENT' });
  return withEditorWebViewConfiguration({ targets: targets.filter(value => value?.target !== EDITOR_TARGET) });
}
