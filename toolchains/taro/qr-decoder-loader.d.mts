/** Private fixed-module dispatch; main-package native require may be synchronous,
 * while public loading, physical deduplication and waiter checks stay async. */
export function createWechatQrDecoderLoader(getRequire:()=>unknown,loadPhysical:()=>unknown|Promise<unknown>,inSubpackage?:boolean):{available():boolean;load(check:()=>void):Promise<import('../../packages/adapters/src/taro-qr-decoder.ts').TaroQrDecoder>};
