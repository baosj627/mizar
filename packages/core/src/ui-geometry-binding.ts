import { MizarError } from './errors.ts';
import type { createUiGeometryAPI, UiGeometryNodePort, UiGeometryPagePort } from './ui-geometry.ts';
let configured: ReturnType<typeof createUiGeometryAPI> | undefined;
/** Bootstrap/UI-private. Public business entrypoints are exclusively mz.xxx. */
export function setUiGeometryRegistry(registry: ReturnType<typeof createUiGeometryAPI> | undefined) { configured = registry; }
export function clearUiGeometryRegistry(owner: ReturnType<typeof createUiGeometryAPI>) { if (configured === owner) configured = undefined; }
export function bindUiGeometryPage(port: UiGeometryPagePort) {
  // The visual MzPage shell remains reusable outside an initialized runtime.
  // No registry means no public query support, not an unusable layout shell.
  if (!configured) return () => {};
  return configured.bindPage(port);
}
export function bindUiGeometryNode(port: UiGeometryNodePort) {
  if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before mounting MzNode');
  return configured.bindNode(port);
}
