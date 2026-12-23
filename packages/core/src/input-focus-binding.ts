import { MizarError } from './errors.ts';
import type { createInputFocusAPI, InputFocusPort } from './input-focus.ts';
let configured: ReturnType<typeof createInputFocusAPI> | undefined;
export function setInputFocusRegistry(value: ReturnType<typeof createInputFocusAPI> | undefined) { configured = value; }
export function clearInputFocusRegistry(expected: ReturnType<typeof createInputFocusAPI>) { if (configured === expected) configured = undefined; }
export function bindInputFocus(port: InputFocusPort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before binding a public inputId'); return configured.bind(port); }
