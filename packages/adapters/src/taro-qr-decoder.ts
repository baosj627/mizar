import jsQR from 'jsqr';
export type TaroQrDecoder = typeof jsQR;
/** Default consumers preserve the existing real decoder. The Mizar WeChat
 * toolchain aliases only this private leaf to the actual OS async loader. */
export const taroQrDecoderAvailable = () => typeof jsQR === 'function';
export async function loadTaroQrDecoder(check:()=>void):Promise<TaroQrDecoder>{check();return jsQR;}
