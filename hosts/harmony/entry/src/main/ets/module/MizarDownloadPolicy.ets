export class MizarDownloadPolicyError extends Error {
  code: string;
  constructor(code: string = 'NETWORK_ERROR') { super('Owned download entity or journal validation failed.'); this.code = code; }
}
/** No redirects, compressed append, weak validators or implicit restarts. */
export class MizarDownloadPolicy {
  static strongETag(value: string | undefined): string | null { return typeof value === 'string' && value.length <= 2048 && /^"[\x21\x23-\x7e]*"$/.test(value) ? value : null; }
  static size(value: string | undefined, maximum: number): number | null {
    if (value === undefined) return null;
    if (!/^(0|[1-9][0-9]{0,10})$/.test(value)) throw new MizarDownloadPolicyError();
    const size = Number(value); if (!Number.isSafeInteger(size) || size < 0 || size > maximum) throw new MizarDownloadPolicyError(size > maximum ? 'RESOURCE_EXHAUSTED' : 'NETWORK_ERROR'); return size;
  }
  static total(status: number, headers: Record<string, string>, cursor: number, priorTotal: number | null, priorETag: string | null, maximum: number): number | null {
    if (headers['content-encoding'] !== undefined && headers['content-encoding'].toLowerCase() !== 'identity') throw new MizarDownloadPolicyError();
    const length = MizarDownloadPolicy.size(headers['content-length'], maximum);
    if (cursor === 0) { if (status !== 200 || headers['content-range'] !== undefined) throw new MizarDownloadPolicyError(); return length; }
    if (status !== 206 || priorTotal === null || MizarDownloadPolicy.strongETag(priorETag ?? undefined) === null || headers['etag'] !== priorETag) throw new MizarDownloadPolicyError();
    const range = /^bytes (0|[1-9][0-9]*)-(0|[1-9][0-9]*)\/(0|[1-9][0-9]*)$/.exec(headers['content-range'] ?? '');
    if (!range) throw new MizarDownloadPolicyError();
    const start = Number(range[1]), end = Number(range[2]), total = Number(range[3]);
    if (![start, end, total].every((value: number): boolean => Number.isSafeInteger(value)) || start !== cursor || total !== priorTotal || end !== total - 1 || total <= cursor || total > maximum || length === null || length !== total - cursor) throw new MizarDownloadPolicyError(); return total;
  }
}
