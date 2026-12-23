import {sandboxFailure,sandboxUtf8Size} from './sandbox-files.mjs';
import {webViewFields,webViewId,webViewTimestamp,snapshotWebViewPacket,snapshotWebViewWire,snapshotWebViewPostWire,snapshotWebViewMessage,snapshotWebViewCreated,snapshotWebViewAck,snapshotWebViewEvent} from './webview-context-validation.mjs';
const physicalWindows=new WeakMap();
/** Packaged iframe only. No navigation, network proxy, KV bridge or evaluator.
 * This leaf is not registered until the build declares/stages these resources. */
export function createWebWebViewContext(browser){
  const doc=browser?.document,listeners=new Set();let disposed=false,current;
  const supported=!!doc&&typeof doc.createElement==='function'&&typeof browser?.addEventListener==='function'&&typeof browser?.removeEventListener==='function'&&typeof browser?.crypto?.getRandomValues==='function'&&/^https?:\/\//.test(browser?.location?.href??'');
  const active=()=>{if(disposed)throw sandboxFailure('CANCELLED','Captured WebView runtime retired');if(!supported)throw sandboxFailure('UNSUPPORTED','Actual packaged iframe transport unavailable');};
  const publish=event=>{for(const listener of [...listeners]){try{listener(snapshotWebViewEvent(event));}catch{}}};
  function finish(owner,error){if(owner.closed)return;owner.closing=true;
    // Removal failure retains exact ownership and pending callbacks for retry.
    owner.frame.remove();if(owner.frame.isConnected===true)throw sandboxFailure('SYSTEM_ERROR','Owned WebView frame remains connected');
    owner.closed=true;clearTimeout(owner.timer);browser.removeEventListener('message',owner.receive);browser.removeEventListener('keydown',owner.key);doc.removeEventListener('visibilitychange',owner.hidden);owner.frame.removeEventListener('load',owner.loaded);owner.frame.removeEventListener('error',owner.failed);
    if(current===owner)current=undefined;if(physicalWindows.get(browser)===owner)physicalWindows.delete(browser);
    if(!owner.created)owner.reject(error??sandboxFailure('CANCELLED','Actual WebView document closed'));if(owner.post){owner.post.reject(error??sandboxFailure('CANCELLED','Actual WebView document closed'));owner.post=undefined;}
    if(owner.created)publish({requestId:owner.input.requestId,documentId:owner.document,sequence:++owner.sequence,type:'closed',message:null,timestamp:Date.now(),errorCode:null});
  }
  function send(owner,message){if(owner.closed||owner.closing)return;if(!owner.frame.contentWindow)throw sandboxFailure('SYSTEM_ERROR','Captured WebView has no WindowProxy');const envelope={mizarPackagedWebView:true,nonce:owner.nonce,message};if(sandboxUtf8Size(JSON.stringify(envelope))>65536)throw sandboxFailure('INVALID_ARGUMENT','Complete WebView packet exceeds UTF8 quota');owner.frame.contentWindow.postMessage(envelope,'*');}
  const close=(input)=>{const value=webViewFields(input,['requestId','documentId']);webViewId(value.requestId);if(value.documentId!==undefined)webViewId(value.documentId);const owner=current;
    if(owner?.input.requestId===value.requestId){if(value.documentId!==undefined&&value.documentId!==owner.document)throw sandboxFailure('CANCELLED','WebView document owner mismatch');finish(owner);}return{closed:true};};
  return{
    available:()=>!disposed&&supported,
    async create(input){active();const value=snapshotWebViewWire(input);if(physicalWindows.has(browser))throw sandboxFailure('RESOURCE_EXHAUSTED','A physical packaged iframe is already owned');
      return new Promise((resolve,reject)=>{const bytes=browser.crypto.getRandomValues(new Uint8Array(16)),nonce=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join(''),frame=doc.createElement('iframe'),url=new URL('./mizar-webview/'+value.entry,browser.location.href);
        url.hash='nonce='+nonce+'&origin='+encodeURIComponent(browser.location.origin);frame.setAttribute('sandbox','allow-scripts');frame.setAttribute('title','Mizar · 应用内页面');frame.setAttribute('referrerpolicy','no-referrer');frame.src=url.href;frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:2147483000';
        const owner={frame,input:value,nonce,document:'',sequence:0,closed:false,closing:false,created:false,initialized:false,loads:0,post:undefined,resolve,reject};current=owner;physicalWindows.set(browser,owner);
        const failed=error=>{try{finish(owner,error);}catch{reject(sandboxFailure('SYSTEM_ERROR','Exact WebView cleanup failed'));}};
        const initialize=()=>{if(owner.loads===1&&owner.document&&!owner.initialized&&!owner.closed&&!owner.closing){owner.initialized=true;try{send(owner,{type:'webview-init',requestId:value.requestId,target:value.target,documentId:owner.document});}catch(error){failed(error);}}};
        owner.loaded=()=>{if(owner.closed)return;if(++owner.loads!==1){failed(sandboxFailure('CANCELLED','Packaged document was replaced'));return;}initialize();};owner.failed=()=>failed(sandboxFailure('SYSTEM_ERROR','Packaged WebView failed to load'));owner.key=event=>{if(event.key==='Escape')failed(sandboxFailure('CANCELLED','Owned WebView cancelled'));};owner.hidden=()=>{if(doc.hidden)failed(sandboxFailure('CANCELLED','Owned WebView hidden'));};
        owner.receive=event=>{if(owner.closed||owner.closing||event.source!==frame.contentWindow||event.origin!=='null')return;let envelope,message;try{envelope=webViewFields(event.data,['mizarPackagedWebView','nonce','message'],true);if(envelope.mizarPackagedWebView!==true||envelope.nonce!==nonce)return;message=snapshotWebViewPacket(envelope.message,['type','requestId','target','documentId','messageId','channel','data','received','sequence','timestamp','errorCode'],true);webViewId(message.documentId,true);}catch{return;}
          if(message.type==='webview-ready'){if(Object.keys(message).length!==2)return;if(owner.document&&owner.document!==message.documentId){failed(sandboxFailure('CANCELLED','Current WebView document identity changed'));return;}owner.document=message.documentId;initialize();return;}
          if(message.requestId!==value.requestId||message.documentId!==owner.document||!owner.initialized||owner.loads!==1)return;
          if(message.type==='webview-initialized'&&!owner.created){if(Object.keys(message).length!==5||message.target!==value.target)return;let receipt;try{receipt=snapshotWebViewCreated({requestId:value.requestId,target:value.target,documentId:owner.document,source:'sandbox-iframe',messaging:true,timestamp:webViewTimestamp(message.timestamp,true)});}catch{return;}owner.created=true;clearTimeout(owner.timer);resolve(receipt);return;}
          if(!owner.created)return;
          if(message.type==='webview-ack'&&owner.post&&message.messageId===owner.post.input.messageId){if(Object.keys(message).length!==6)return;let receipt;try{receipt=snapshotWebViewAck({requestId:value.requestId,documentId:owner.document,messageId:message.messageId,received:message.received,timestamp:message.timestamp});}catch{return;}const post=owner.post;owner.post=undefined;post.resolve(receipt);return;}
          if(message.type==='webview-nack'&&owner.post&&message.messageId===owner.post.input.messageId){if(Object.keys(message).length!==6||!['INVALID_ARGUMENT','UNSUPPORTED','RESOURCE_EXHAUSTED'].includes(message.errorCode))return;try{webViewTimestamp(message.timestamp,true);}catch{return;}const post=owner.post;owner.post=undefined;post.reject(sandboxFailure(message.errorCode,'Actual packaged channel rejected the message'));return;}
          if(message.type==='webview-message'){if(Object.keys(message).length!==7||typeof message.sequence!=='number'||!Number.isSafeInteger(message.sequence)||message.sequence<=owner.sequence)return;let payload,timestamp;try{payload=snapshotWebViewMessage({channel:message.channel,data:message.data},true);timestamp=webViewTimestamp(message.timestamp,true);}catch{return;}owner.sequence=message.sequence;publish({requestId:value.requestId,documentId:owner.document,sequence:owner.sequence,type:'message',message:payload,timestamp,errorCode:null});}
        };
        owner.timer=setTimeout(()=>failed(sandboxFailure('TIMEOUT','Actual packaged channel did not become ready')),value.timeout);
        browser.addEventListener('message',owner.receive);browser.addEventListener('keydown',owner.key);doc.addEventListener('visibilitychange',owner.hidden);frame.addEventListener('load',owner.loaded);frame.addEventListener('error',owner.failed);
        try{doc.body.appendChild(frame);}catch(error){failed(error);}
      });
    },
    postMessage(input){active();const value=snapshotWebViewPostWire(input),owner=current;if(!owner||owner.closed||owner.closing||!owner.created||owner.input.requestId!==value.requestId||owner.document!==value.documentId)throw sandboxFailure('CANCELLED','Exact WebView channel unavailable');if(owner.post)throw sandboxFailure('RESOURCE_EXHAUSTED','An actual WebView post is still pending');return new Promise((resolve,reject)=>{owner.post={input:value,resolve,reject};try{send(owner,{type:'webview-post',...value});}catch(error){try{finish(owner,error);}catch{reject(sandboxFailure('SYSTEM_ERROR','Exact WebView cleanup failed'));}}});},
    close:async input=>close(input),
    subscribe(listener){active();if(typeof listener!=='function')throw sandboxFailure('INVALID_ARGUMENT','WebView source listener required');if(listeners.size>=32)throw sandboxFailure('RESOURCE_EXHAUSTED','WebView source quota exhausted');const entry=event=>listener(event);listeners.add(entry);let live=true;return()=>{if(!live)return;live=false;listeners.delete(entry);};},
    dispose(){disposed=true;if(current){try{finish(current,sandboxFailure('CANCELLED','Captured WebView runtime retired'));}catch{}}listeners.clear();},
  };
}
