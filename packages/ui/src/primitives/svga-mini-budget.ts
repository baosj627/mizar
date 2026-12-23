// Module-wide real entity/decode leases, shared by all mini SVGA view owners.
import { MizarError } from '@mizar/core';
export const miniSvgaLeases = new Set<object>();
export function acquireMiniSvgaLease<T extends object>(lease:T):T { if(miniSvgaLeases.size>=4)throw new MizarError('RESOURCE_EXHAUSTED','Mini-program has reached four SVGA decoder/entity leases');miniSvgaLeases.add(lease);return lease; }
