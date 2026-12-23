import { MizarError } from './errors.ts';
import type { createSvgaAPI, SvgaSnapshot } from './svga.ts';
let configured: ReturnType<typeof createSvgaAPI> | undefined;
export function setSvgaRegistry(registry: ReturnType<typeof createSvgaAPI> | undefined) { configured = registry; }
export function bindSvgaView(animationId: string, listener: (value: SvgaSnapshot) => void, defaults: { cache?: () => boolean } = {}) { if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before mounting MzSvga'); return configured.bind(animationId, listener, defaults); }
