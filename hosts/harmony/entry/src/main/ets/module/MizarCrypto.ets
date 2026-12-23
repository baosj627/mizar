import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
export class MizarCryptoError extends Error { code:string;constructor(code:string){super('System secure randomness did not complete; no fallback.');this.code=code;} }
interface RandomArgs { length:number }
interface RandomReceipt { data:string;length:number;source:string }
/** API20 exposes both sync and Promise cryptographic Random methods. */
export class MizarCrypto {
  static operations:string[]=['getRandomValues'];
  private provider:cryptoFramework.Random|undefined=undefined;private disposed:boolean=false;private generation:number=0;private running:number=0;
  constructor(){try{if(typeof cryptoFramework.createRandom==='function')this.provider=cryptoFramework.createRandom();}catch(_){/* No ordinary/memory fallback. */}}
  availableOperations():string[]{return !this.disposed&&this.provider&&(typeof this.provider.generateRandomSync==='function'||typeof this.provider.generateRandom==='function')?MizarCrypto.operations.slice():[];}
  dispose():void{this.disposed=true;this.generation++;this.provider=undefined;}
  async invoke(action:string,json:string):Promise<Object>{
    let args:RandomArgs;
    try{if(action!=='getRandomValues'||typeof json!=='string'||json.length>256)throw new Error();args=JSON.parse(json) as RandomArgs;if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||Object.keys(args)[0]!=='length'||typeof args.length!=='number'||!Number.isSafeInteger(args.length)||args.length<1||args.length>65536)throw new Error();}catch(_){throw new MizarCryptoError('INVALID_ARGUMENT');}
    if(this.disposed)throw new MizarCryptoError('CANCELLED');const provider=this.provider;if(!provider||!this.availableOperations().length)throw new MizarCryptoError('UNSUPPORTED');if(this.running>=4)throw new MizarCryptoError('RESOURCE_EXHAUSTED');this.running++;const generation=this.generation;let bytes:Uint8Array|undefined=undefined;
    try{
      const blob=typeof provider.generateRandomSync==='function'?provider.generateRandomSync(args.length):await provider.generateRandom(args.length);bytes=blob?.data;
      if(this.disposed||generation!==this.generation)throw new MizarCryptoError('CANCELLED');
      if(!(bytes instanceof Uint8Array)||bytes.byteLength!==args.length)throw new MizarCryptoError('SYSTEM_ERROR');
      const data=new util.Base64Helper().encodeToStringSync(bytes);if(typeof data!=='string'||data.length!==4*Math.ceil(args.length/3)||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data))throw new MizarCryptoError('SYSTEM_ERROR');
      const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';if((data.endsWith('==')&&(alphabet.indexOf(data.charAt(data.length-3))&15)!==0)||(data.endsWith('=')&&!data.endsWith('==')&&(alphabet.indexOf(data.charAt(data.length-2))&3)!==0))throw new MizarCryptoError('SYSTEM_ERROR');
      const receipt:RandomReceipt={data:data,length:args.length,source:'harmony-crypto'};return receipt;
    }catch(error){if(this.disposed||generation!==this.generation)throw new MizarCryptoError('CANCELLED');throw error instanceof MizarCryptoError?error:new MizarCryptoError(error&&(error as BusinessError).code===801?'UNSUPPORTED':'SYSTEM_ERROR');}
    finally{if(bytes instanceof Uint8Array)bytes.fill(0);this.running--;}
  }
}
