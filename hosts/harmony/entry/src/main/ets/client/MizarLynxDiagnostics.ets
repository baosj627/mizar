import { util } from '@kit.ArkTS';
interface SDKRawError { message?:string;stack?:string|null }
interface SDKReport { rawError?:SDKRawError }
export interface MizarLynxDiagnosticPacket { kind:string;message:string;stack:string|null }
function shallow(value:string):boolean{let depth:number=0,string:boolean=false,escape:boolean=false;for(let i=0;i<value.length;i++){const c=value[i];if(string){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')string=false;}else if(c==='"')string=true;else if(c==='{'||c==='['){if(++depth>32)return false;}else if(c==='}'||c===']'){if(--depth<0)return false;}}return depth===0&&!string;}
/** Project only the fixed SDK rawError payload. No reporter replacement. */
export function mizarLynxDiagnosticPacket(summary:string):MizarLynxDiagnosticPacket{
  let message='Lynx runtime error (SDK summary unavailable)',stack:string|null=null;
  if(typeof summary==='string'&&summary.length>0&&summary.length<=32768&&new util.TextEncoder().encodeInto(summary).length<=32768){
    if(summary.trim().startsWith('{')||summary.trim().startsWith('[')){if(shallow(summary))try{const report=JSON.parse(summary) as SDKReport;const raw=report.rawError;if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&typeof raw.message==='string'&&raw.message.length){message=raw.message;if(typeof raw.stack==='string')stack=raw.stack;}}catch(_){/* Unknown shape: no giant cause/sentry metadata projection. */}}
    else if(summary.length<=2048||summary.startsWith('unhandled rejection:'))message=summary;
  }
  return {kind:message.startsWith('unhandled rejection:')?'unhandledRejection':'error',message:message.substring(0,2048),stack:stack===null?null:stack.substring(0,4096)};
}
