import { MizarError } from '../../packages/core/src/errors.ts';
import type { EditorContext } from '../../packages/core/src/editor-context.ts';
export { snapshotEditorContextOptions } from '../../packages/core/src/editor-data.ts';
/** Exact optional App-window leaf. Keep input validation and every mz entry;
 * the WeChat SDK has no compiled Mizar editor/window provider. */
export function createOwnedEditorClient(..._args: unknown[]): { context: EditorContext; prepare(): Promise<EditorContext> } {
  throw new MizarError('UNSUPPORTED', 'This target has no Mizar owned editing window');
}
