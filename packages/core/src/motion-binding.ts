import { MizarError } from './errors.ts';
import type { createMotionAPI, MotionPort } from './motion.ts';
let configured: ReturnType<typeof createMotionAPI> | undefined;
export function setMotionRegistry(value: ReturnType<typeof createMotionAPI> | undefined) { configured = value; }
export function clearMotionRegistry(expected: ReturnType<typeof createMotionAPI>) { if (configured === expected) configured = undefined; }
export function bindMotion(port: MotionPort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before binding a motionId'); return configured.bind(port); }
