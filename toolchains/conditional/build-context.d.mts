import type { ConditionalContext } from './transform.mjs';
export const appPlatforms: readonly string[];
export function conditionalBuildContext(target: 'app' | 'h5' | 'mp-weixin' | 'mp-alipay', configuration?: { conditionalCompilation?: { defines?: Readonly<Record<string, boolean>> } }, environment?: Record<string, string | undefined>): ConditionalContext;
export function parseConditionalPlatform(target: string, args?: string[], environment?: Record<string, string | undefined>, mode?: 'dev' | 'build'): string | undefined;
export function conditionalBuildReceipt(context: ConditionalContext, bundle: Uint8Array, bundleRevision?: number): { schema: number; bundleRevision: number; target: string; mode: string; platform: string | null; flags: ConditionalContext['flags']; sha256: string };
export function conditionalReceiptContext(receipt: unknown, bundle: Uint8Array): ConditionalContext;
export function conditionalBundleBaseURL(baseURL: string, platform?: string | null): string;
export function conditionalStagePlatforms(receipt: unknown, context: ConditionalContext, bundle: Uint8Array, requestedPlatform?: string): string[];
