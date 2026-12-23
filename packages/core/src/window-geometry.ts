import type { WindowInfo } from './types.ts';

/** Take ownership of host geometry; native adapters may reuse their reported array and objects. */
export function copyWindowInfo<T extends WindowInfo>(info: T): T {
  return { ...info, safeAreaInsets: info.safeAreaInsets ? { ...info.safeAreaInsets } : null,
    ...(info.trailingBarRegion ? { trailingBarRegion: { ...info.trailingBarRegion } } : {}),
    ...(info.topBarRegion ? { topBarRegion: { ...info.topBarRegion } } : {}),
    ...(Array.isArray(info.safeAreaOcclusions) ? { safeAreaOcclusions: info.safeAreaOcclusions.map(r => ({ ...r })) } : {}) };
}
