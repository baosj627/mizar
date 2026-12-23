import { createWechatQrDecoderLoader } from './qr-decoder-loader.mjs';
import type { TaroQrDecoder } from '../../packages/adapters/src/taro-qr-decoder.ts';
// Webpack's documented escape preserves the module realm's *native* require.
// It must not become __webpack_require__ or a DOM script loader in WeChat.
declare const __non_webpack_require__:((path:string)=>unknown)&{async?(path:string):Promise<unknown>};
const loader=createWechatQrDecoderLoader(
  ()=>typeof __non_webpack_require__==='function'?__non_webpack_require__:null,
  // DefinePlugin replaces these constants at the actual call site. Both modes
  // emit a literal native require argument for WeChat's dependency analyser;
  // no runtime variable/path assembly or orphan fixed package name is used.
  ()=>__MIZAR_WECHAT_QR_SUBPACKAGE__
    ?__non_webpack_require__.async!(__MIZAR_WECHAT_QR_MODULE__)
    :__non_webpack_require__(__MIZAR_WECHAT_QR_MODULE__),
  __MIZAR_WECHAT_QR_SUBPACKAGE__,
);
export const taroQrDecoderAvailable=()=>loader.available();
export const loadTaroQrDecoder=(check:()=>void):Promise<TaroQrDecoder>=>loader.load(check);
