import { MizarError } from './errors.ts';
import type { createScrollContextAPI, ScrollContextPort } from './scroll-context.ts';
let configured: ReturnType<typeof createScrollContextAPI> | undefined;
/** UI/bootstrap-private. Business code only uses mz.createScrollContext. */
export function setScrollContextRegistry(value: ReturnType<typeof createScrollContextAPI> | undefined) { configured = value; }
export function clearScrollContextRegistry(expected: ReturnType<typeof createScrollContextAPI>) { if (configured === expected) configured = undefined; }
export function bindScrollContext(port: ScrollContextPort) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before binding a public scrollId'); return configured.bind(port); }
