/** Internal JSB contract, not another business facade. Use mz.request. */
export interface NativeRequestPayload {
  requestId: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  timeout: number;
  replaySafe: boolean;
  cookies?: 'include' | 'omit';
}
export interface NativeRequestResponse {
  statusCode: number;
  body: string;
  headers: Record<string, string>;
  transport: { backend: 'cronet' | 'urlsession' | 'harmony-http'; protocol: string | null };
}
