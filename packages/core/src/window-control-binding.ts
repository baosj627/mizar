import { MizarError } from './errors.ts';
import type { createWindowControlAPI, WindowPagePort } from './window-control.ts';
let configured: ReturnType<typeof createWindowControlAPI> | undefined;
export function setWindowControlRegistry(value: ReturnType<typeof createWindowControlAPI> | undefined) { configured = value; }
export function clearWindowControlRegistry(expected: ReturnType<typeof createWindowControlAPI>) { if (configured === expected) configured = undefined; }
export function bindWindowControlPage(value: WindowPagePort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before binding a window page'); return configured.bind(value); }
