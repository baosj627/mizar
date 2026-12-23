export type DetailRunState = 'ready' | 'running' | 'success' | 'error';
export type DetailSerialization = { kind: 'json'; text: string } | { kind: 'empty' | 'unserializable'; text: null };

/** Do not invent a JSON response for void APIs or silently rewrite non-JSON data. */
export function serializeDetailResult(value: unknown): DetailSerialization {
  if (value === undefined) return { kind: 'empty', text: null };
  try {
    const text = JSON.stringify(value, null, 2);
    return text === undefined ? { kind: 'unserializable', text: null } : { kind: 'json', text };
  } catch { return { kind: 'unserializable', text: null }; }
}

export function describeDetailError(error: unknown): { error: string; code?: string; operation?: string } {
  const detail = error && typeof error === 'object' ? error as { message?: unknown; code?: unknown; operation?: unknown } : null;
  return {
    error: typeof detail?.message === 'string' ? detail.message : String(error),
    ...(typeof detail?.code === 'string' ? { code: detail.code } : {}),
    ...(typeof detail?.operation === 'string' ? { operation: detail.operation } : {}),
  };
}

/** Folding is display-only. The original complete JSON remains the copy source. */
export function detailJsonPreview(text: string, expanded: boolean) {
  const lines = text.split('\n');
  const lineLimit = 32;
  const characterLimit = 3000;
  const long = lines.length > lineLimit || text.length > characterLimit;
  let preview = text;
  if (long && !expanded) {
    preview = lines.slice(0, lineLimit).join('\n').slice(0, characterLimit);
    // Do not leave a dangling UTF-16 high surrogate at the display boundary.
    if (/[\uD800-\uDBFF]$/.test(preview)) preview = preview.slice(0, -1);
  }
  return { text: preview, long, truncated: preview.length < text.length, lineCount: lines.length, characterCount: text.length };
}

export interface DetailCopySource { state: DetailRunState; text: string | null }
export function canCopyDetailResult(source: DetailCopySource): boolean {
  return (source.state === 'success' || source.state === 'error') && typeof source.text === 'string' && source.text.length > 0;
}

export type DetailCopyOutcome = { status: 'copied' } | { status: 'ignored' } | { status: 'failed'; message: string };
export async function copyDetailResult(
  source: DetailCopySource,
  clipboard: { setClipboardData(options: { data: string }): Promise<void> },
  isCurrent: () => boolean,
): Promise<DetailCopyOutcome> {
  if (!canCopyDetailResult(source) || !isCurrent()) return { status: 'ignored' };
  try {
    await clipboard.setClipboardData({ data: source.text! });
    return isCurrent() ? { status: 'copied' } : { status: 'ignored' };
  } catch (error) {
    if (!isCurrent()) return { status: 'ignored' };
    const detail = describeDetailError(error);
    const message = detail.code === 'UNSUPPORTED' ? '当前平台不支持复制 JSON。'
      : detail.code === 'PERMISSION_DENIED' ? '未获得剪贴板写入权限，请检查授权后重试。'
      : detail.code === 'CANCELLED' ? '复制已取消，可以重新尝试。'
      : `复制失败：${detail.error || '请稍后重试。'}`;
    return { status: 'failed', message };
  }
}
