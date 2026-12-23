import { MizarError } from './errors.ts';
import type { createGestureAPI, GesturePort } from './gesture.ts';
let configured: ReturnType<typeof createGestureAPI> | undefined;
export function setGestureRegistry(value: ReturnType<typeof createGestureAPI> | undefined) { configured = value; }
export function clearGestureRegistry(expected: ReturnType<typeof createGestureAPI>) { if (configured === expected) configured = undefined; }
export function bindGesture(port: GesturePort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before binding a public gestureId'); return configured.bind(port); }
