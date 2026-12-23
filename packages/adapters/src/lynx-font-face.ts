import { MizarError } from '../../core/src/errors.ts';
import { fontFaceOperations, fontFaceOptions, validateFontCapabilities, validateFontFace } from '../../core/src/font-face.ts';
import type { FontFacePort } from '../../core/src/font-face.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
const pendingNativeFonts=new Set<object>();
export function createLynxFontFace(bridge:MizarRuntimeBridge|null|undefined,ready:Promise<void>,operations:Set<string>,ownedFiles:Set<string>):FontFacePort&{capabilities():Record<typeof fontFaceOperations[number],boolean>;dispose():void}{
  // Only an actual callback retires the physical token, never a JS timeout.
  const forwarded:MizarRuntimeBridge={invoke(action,json,reply){const token={};if(action==='loadFontFace'){if(pendingNativeFonts.size>=32)throw new MizarError('RESOURCE_EXHAUSTED','Native font acknowledgments are exhausted');pendingNativeFonts.add(token);}bridge!.invoke!(action,json,result=>{if(action==='loadFontFace')pendingNativeFonts.delete(token);reply(result);});}};
  const caller=bridge?.invoke?createBridgeCaller(forwarded,5000):undefined;let disposed=false;const active=()=>{if(disposed)throw new MizarError('CANCELLED','Font adapter was retired');};const available=(op:typeof fontFaceOperations[number])=>!disposed&&!!caller&&operations.has(op);return {
  capabilities:()=>Object.fromEntries(fontFaceOperations.map(op=>[op,available(op)])) as Record<typeof fontFaceOperations[number],boolean>,
  getFontCapabilities:async()=>{await ready;active();if(!available('getFontCapabilities'))throw new MizarError('UNSUPPORTED','Host font registrar is not declared');const value=await caller!.call('invoke',['getFontCapabilities','{}']);active();return validateFontCapabilities(value);},
  async loadFontFace(input){active();const options=fontFaceOptions(input),deadline=Date.now()+options.timeout;if(!ownedFiles.has(options.fileId))throw new MizarError('INVALID_ARGUMENT','Font source is foreign or released');let readyTimer:ReturnType<typeof setTimeout>|undefined;
    try{await Promise.race([ready,new Promise<void>((_resolve,reject)=>{readyTimer=setTimeout(()=>reject(new MizarError('TIMEOUT','Font readiness consumed its deadline')),options.timeout);})]);}finally{if(readyTimer!==undefined)clearTimeout(readyTimer);}active();const remaining=Math.ceil(deadline-Date.now());if(remaining<1)throw new MizarError('TIMEOUT','Font deadline expired before native dispatch');if(!available('loadFontFace'))throw new MizarError('UNSUPPORTED','Host font registrar is not declared');if(!ownedFiles.has(options.fileId))throw new MizarError('INVALID_ARGUMENT','Font source was released before dispatch');
    const raw=await caller!.call('invoke',['loadFontFace',JSON.stringify({...options,timeout:Math.min(remaining,options.timeout)})],remaining);active();if(Date.now()>=deadline)throw new MizarError('TIMEOUT','Font ACK arrived after the deadline');if(!ownedFiles.has(options.fileId))throw new MizarError('CANCELLED','Font source was released; a native process font cache may still exist');return validateFontFace(raw,options.family);
  },
  dispose(){if(disposed)return;disposed=true;caller?.dispose();},
};}
