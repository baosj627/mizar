import { pasteboard } from '@kit.BasicServicesKit';
import { deviceInfo } from '@kit.BasicServicesKit';

interface ClipboardHTMLArgs { maxBytes?: number; html?: string; text?: string }
interface ClipboardHTMLRead { html: string | null; source: string }
interface ClipboardHTMLWritten { written: boolean; source: string }
interface ClipboardHTMLFailure { code?: string | number }
export class MizarClipboardHTMLError extends Error {
  code: string;
  constructor(code: string) { super('The OS raw HTML clipboard operation did not complete.'); this.code=code; }
}
class ClipboardHTMLJob {
  owner: MizarClipboardHTML; terminal: boolean=false; retired: boolean=false;
  resolve: (value: Object) => void; reject: (error: MizarClipboardHTMLError) => void;
  constructor(owner: MizarClipboardHTML, resolve: (value: Object) => void, reject: (error: MizarClipboardHTMLError) => void) { this.owner=owner;this.resolve=resolve;this.reject=reject; }
  cancel(): void { this.retired=true; } // No native callback before the actual OS/permission Promise ends.
}
/** Explicit foreground raw strings from one OS primary record, never HTML
 * conversion, a clipboard watcher, arbitrary MIME read, URI or file access.
 */
export class MizarClipboardHTML {
  static operations: string[]=['getClipboardHTML','setClipboardHTML'];
  private static jobs: Set<ClipboardHTMLJob>=new Set<ClipboardHTMLJob>();
  private foreground: () => boolean; private readData: () => Promise<pasteboard.PasteData>; private disposed: boolean=false;
  constructor(foreground: () => boolean, readData: () => Promise<pasteboard.PasteData>) { this.foreground=foreground;this.readData=readData; }
  static handles(action: string): boolean { return MizarClipboardHTML.operations.includes(action); }
  static available(): boolean { return deviceInfo.sdkApiVersion>=14&&canIUse('SystemCapability.MiscServices.Pasteboard'); }
  private check(job?: ClipboardHTMLJob): void { if(this.disposed||!this.foreground()||job?.retired||job?.terminal)throw new MizarClipboardHTMLError('CANCELLED'); }
  private bytes(value: string, maximum: number, invalid: string): number {
    if(typeof value!=='string')throw new MizarClipboardHTMLError(invalid);
    if(value.length>maximum)throw new MizarClipboardHTMLError('RESOURCE_EXHAUSTED');let count=0;
    for(let index=0;index<value.length;index++) { const code=value.charCodeAt(index);if(code<0x80)count++;else if(code<0x800)count+=2;else if(code>=0xd800&&code<=0xdbff) { const low=value.charCodeAt(++index);if(!(low>=0xdc00&&low<=0xdfff))throw new MizarClipboardHTMLError(invalid);count+=4; } else if(code>=0xdc00&&code<=0xdfff)throw new MizarClipboardHTMLError(invalid);else count+=3;if(count>maximum)throw new MizarClipboardHTMLError('RESOURCE_EXHAUSTED'); }
    return count;
  }
  async invoke(action: string, json: string): Promise<Object> {
    this.check();if(!MizarClipboardHTML.handles(action)||!MizarClipboardHTML.available())throw new MizarClipboardHTMLError('UNSUPPORTED');let args: ClipboardHTMLArgs;
    try { if(typeof json!=='string'||json.length>786560)throw new MizarClipboardHTMLError('INVALID_ARGUMENT');args=JSON.parse(json) as ClipboardHTMLArgs; } catch(_) { throw new MizarClipboardHTMLError('INVALID_ARGUMENT'); }
    if(!args||typeof args!=='object'||Array.isArray(args))throw new MizarClipboardHTMLError('INVALID_ARGUMENT');
    const write=action==='setClipboardHTML',allowed: string[]=write?['html','text']:['maxBytes'];
    if(Object.keys(args).some((key: string): boolean=>!allowed.includes(key)))throw new MizarClipboardHTMLError('INVALID_ARGUMENT');
    let maximum=65536;
    if(write) { if(Object.keys(args).length!==2||typeof args.html!=='string'||typeof args.text!=='string')throw new MizarClipboardHTMLError('INVALID_ARGUMENT');if(this.bytes(args.html,65536,'INVALID_ARGUMENT')+this.bytes(args.text,65536,'INVALID_ARGUMENT')>65536)throw new MizarClipboardHTMLError('RESOURCE_EXHAUSTED'); }
    else if(args.maxBytes!==undefined) { if(!Number.isSafeInteger(args.maxBytes)||args.maxBytes<1||args.maxBytes>65536)throw new MizarClipboardHTMLError('INVALID_ARGUMENT');maximum=args.maxBytes; }
    if(MizarClipboardHTML.jobs.size>=4)throw new MizarClipboardHTMLError('RESOURCE_EXHAUSTED');
    return new Promise<Object>((resolve: (value: Object)=>void,reject: (error: MizarClipboardHTMLError)=>void): void=>{const job=new ClipboardHTMLJob(this,resolve,reject);MizarClipboardHTML.jobs.add(job);this.run(job,write,args,maximum);});
  }
  private async run(job: ClipboardHTMLJob, write: boolean, args: ClipboardHTMLArgs, maximum: number): Promise<void> {
    let result: Object | undefined;let error: MizarClipboardHTMLError | undefined;
    try {
      this.check(job);const board=pasteboard.getSystemPasteboard();
      if(write) {
        // API14's single-record representations: plain is the default fallback,
        // HTML is read explicitly from that SAME record, not another entry.
        const values: Record<string,pasteboard.ValueType>={};values[pasteboard.MIMETYPE_TEXT_PLAIN]=args.text??'';values[pasteboard.MIMETYPE_TEXT_HTML]=args.html??'';
        const data=pasteboard.createData(values);this.check(job);await board.setData(data);this.check(job);const value: ClipboardHTMLWritten={written:true,source:'harmony-pasteboard'};result=value;
      } else if(!board.hasDataType(pasteboard.MIMETYPE_TEXT_HTML)) {
        const value: ClipboardHTMLRead={html:null,source:'harmony-pasteboard'};result=value;
      } else {
        const data=await this.readData();this.check(job);const count=data.getRecordCount();
        if(!Number.isSafeInteger(count)||count<0)throw new MizarClipboardHTMLError('SYSTEM_ERROR');let html: string | null=null;
        if(count>0) { const record=data.getRecord(0);if(record.getValidTypes([pasteboard.MIMETYPE_TEXT_HTML]).includes(pasteboard.MIMETYPE_TEXT_HTML)) { const value=await record.getData(pasteboard.MIMETYPE_TEXT_HTML);this.check(job);if(typeof value!=='string')throw new MizarClipboardHTMLError('SYSTEM_ERROR');this.bytes(value,maximum,'SYSTEM_ERROR');html=value; } }
        const value: ClipboardHTMLRead={html:html,source:'harmony-pasteboard'};result=value;
      }
      this.check(job);
    } catch(failure) {
      if(failure instanceof MizarClipboardHTMLError)error=failure;
      else { const code=(failure as ClipboardHTMLFailure)?.code;error=new MizarClipboardHTMLError(['CANCELLED','UNSUPPORTED','PERMISSION_DENIED','RESOURCE_EXHAUSTED','INVALID_ARGUMENT'].includes(code as string)?code as string:code===201?'PERMISSION_DENIED':'SYSTEM_ERROR'); }
    } finally { MizarClipboardHTML.jobs.delete(job); } // Actual OS/permission/record Promise settled, not logical retirement.
    if(job.terminal)return;job.terminal=true;if(error)job.reject(error);else if(result)job.resolve(result);else job.reject(new MizarClipboardHTMLError('SYSTEM_ERROR'));
  }
  dispose(): void { if(this.disposed)return;this.disposed=true;for(const job of MizarClipboardHTML.jobs)if(job.owner===this)job.cancel(); } // Keep original four slots until real OS completion.
}
