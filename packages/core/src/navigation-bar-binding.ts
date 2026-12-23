import type { createNavigationBarAPI, NavigationRenderPort } from './navigation-bar.ts';
let configured: ReturnType<typeof createNavigationBarAPI> | undefined;
export function setNavigationBarRegistry(value: ReturnType<typeof createNavigationBarAPI> | undefined) { configured = value; }
export function clearNavigationBarRegistry(owner: ReturnType<typeof createNavigationBarAPI>) { if (configured === owner) configured = undefined; }
/** Visual UI remains reusable without a configured SDK registry. */
export function bindNavigationBar(port: NavigationRenderPort) { return configured?.bindNavbar(port) ?? (() => {}); }
export function bindPageBackground(port: NavigationRenderPort) { return configured?.bindPage(port) ?? (() => {}); }
