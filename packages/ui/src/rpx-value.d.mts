export interface RpxValueOptions { includeWidth?: number; unit?: number; fullUnit?: number }
export function rpxIncludeWidth(value?: number): number;
export function convertRpxValue(value: string, options?: RpxValueOptions): string;
export function convertRpxValues<T>(input: T, options?: RpxValueOptions): T;
export function resolveRpxInlineValue(value: string, options: RpxValueOptions): string;
export function parseStyleDeclarations(value: string): Array<[string, string]>;
