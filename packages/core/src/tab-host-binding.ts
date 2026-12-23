import { MizarError } from './errors.ts';
import type { createTabHostAPI, TabHostPort, SwitchTabOptions } from './tab-host.ts';
let configured: ReturnType<typeof createTabHostAPI> | undefined;
export function setTabHostRegistry(value: ReturnType<typeof createTabHostAPI> | undefined) { configured = value; }
export function clearTabHostRegistry(owner: ReturnType<typeof createTabHostAPI>) { if (configured === owner) configured = undefined; }
/** Renderer-only application defaults; not a public mz business operation. */
export function getTabHostDefaults(url?: string) { return configured?.getDefaults(url); }
export function bindTabHost(port: TabHostPort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before mounting MzTabHost'); return configured.bind(port); }
export function notifyTabHostShown() { configured?.notifyShown(); }
export function requestTabSelection(input: SwitchTabOptions) { if (!configured) return Promise.reject(new MizarError('NOT_INITIALIZED', 'Configure Mizar before selecting custom tabs')); return configured.switchTab(input); }
