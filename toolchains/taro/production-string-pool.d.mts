export interface WechatStringPoolOptions { minimumItemSavingsBytes?: number }
export function poolWechatStringValues(source: string, options?: WechatStringPoolOptions): {
  source: string; strings: number; occurrences: number; savedBytes: number; skipped?: 'parse' | 'lexical';
};
export class WechatProductionStringPoolPlugin { constructor(options?: WechatStringPoolOptions); apply(compiler: any): void; }
