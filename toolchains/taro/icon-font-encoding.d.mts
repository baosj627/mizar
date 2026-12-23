import type { Plugin } from 'postcss';
export function verifyIconFontEncoding(ttf: Buffer, woff: Buffer): Array<{ tag: string; bytes: number; sha256: string; unchanged: boolean }>;
export function loadWechatIconFontEncoding(root: string): { fontFamily: string; ttf: Buffer; woff: Buffer; tables: ReturnType<typeof verifyIconFontEncoding>; savedBase64Bytes: number };
export function wechatIconFontEncoding(options: { root: string }): Plugin;
