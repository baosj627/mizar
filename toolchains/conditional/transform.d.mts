export type ConditionalTarget = 'app' | 'h5' | 'mp-weixin' | 'mp-alipay';
export type ConditionalPlatform = 'android' | 'ios' | 'harmony';
export type ConditionalMode = 'development' | 'production';
export interface ConditionalOptions {
  target: ConditionalTarget;
  mode: ConditionalMode;
  platform?: ConditionalPlatform;
  defines?: Record<string, boolean>;
}
export interface ConditionalContext {
  readonly target: ConditionalTarget;
  readonly mode: ConditionalMode;
  readonly platform?: ConditionalPlatform;
  readonly flags: Readonly<Record<string, boolean | null>>;
}
export const BUILTIN_CONDITIONAL_FLAGS: readonly string[];
export function mayHaveConditionalDirectives(source: string): boolean;
export function createConditionalContext(options: ConditionalOptions): ConditionalContext;
export function preprocessConditional(source: string, options: { filename?: string; context: ConditionalContext }): {
  code: string;
  map: import('magic-string').SourceMap;
} | null;
