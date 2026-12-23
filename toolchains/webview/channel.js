/* Fixed packaged-document transport. No native API invocation, URL loader,
 * authentication store, evaluator or reflection is exposed to this document. */
(function(){
  'use strict';
  if(!window.crypto||typeof window.crypto.getRandomValues!=='function')return;
  var nativeBridge=window.MizarPackagedWebView||(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.MizarPackagedWebView);
  if(nativeBridge&&window.top!==window)return;
  var query=new URLSearchParams(location.hash.slice(1)),nonce=query.get('nonce'),parentOrigin=query.get('origin'),href=location.href;
  if(!/^[a-f0-9]{32}$/.test(nonce||''))return;
  var random=window.crypto.getRandomValues(new Uint8Array(16)),documentId='webview-doc-'+Array.from(random,function(value){return value.toString(16).padStart(2,'0');}).join('');
  var alive=true,ready=false,initialized=false,request='',target='',sequence=0,listeners=new Set(),seen=new Set();
  function error(code){return Object.assign(new Error('Packaged WebView channel could not complete'),{code:code});}
  function utf8(value){var size=0;for(var n=0;n<value.length;n++){var code=value.charCodeAt(n);if(code<128)size++;else if(code<2048)size+=2;else if(code>=55296&&code<=56319){var low=value.charCodeAt(++n);if(!(low>=56320&&low<=57343))throw error('INVALID_ARGUMENT');size+=4;}else if(code>=56320&&code<=57343)throw error('INVALID_ARGUMENT');else size+=3;}return size;}
  function fields(value,keys){if(!value||typeof value!=='object'||Array.isArray(value))throw error('INVALID_ARGUMENT');var copied={};Reflect.ownKeys(value).forEach(function(key){var item=Object.getOwnPropertyDescriptor(value,key);if(typeof key!=='string'||keys.indexOf(key)<0||!item||!('value'in item))throw error('INVALID_ARGUMENT');copied[key]=item.value;});return copied;}
  function data(input){var visiting=new Set(),nodes=0;function clone(value,depth){if(++nodes>4096||depth>16)throw error('INVALID_ARGUMENT');if(value===null||typeof value==='boolean')return value;if(typeof value==='string'){if(utf8(value)>65536)throw error('INVALID_ARGUMENT');return value;}if(typeof value==='number'){if(!Number.isFinite(value))throw error('INVALID_ARGUMENT');return value;}if(!value||typeof value!=='object'||visiting.has(value))throw error('INVALID_ARGUMENT');visiting.add(value);var result;
    if(Array.isArray(value)){if(value.length>4096||Reflect.ownKeys(value).some(function(key){return key!=='length'&&(typeof key!=='string'||!/^\d+$/.test(key)||Number(key)>=value.length);}))throw error('INVALID_ARGUMENT');result=[];for(var n=0;n<value.length;n++){var item=Object.getOwnPropertyDescriptor(value,String(n));if(!item||!('value'in item))throw error('INVALID_ARGUMENT');result.push(clone(item.value,depth+1));}}
    else{var prototype=Object.getPrototypeOf(value),constructor=prototype&&Object.getOwnPropertyDescriptor(prototype,'constructor');if(prototype!==null&&!(Object.getPrototypeOf(prototype)===null&&constructor&&'value'in constructor&&typeof constructor.value==='function'&&Object.getOwnPropertyDescriptor(constructor.value,'name').value==='Object'))throw error('INVALID_ARGUMENT');result=Object.create(null);Reflect.ownKeys(value).forEach(function(key){var item=Object.getOwnPropertyDescriptor(value,key);if(typeof key!=='string'||utf8(key)>256||!item||!('value'in item))throw error('INVALID_ARGUMENT');Object.defineProperty(result,key,{value:clone(item.value,depth+1),enumerable:true,writable:true,configurable:true});});}visiting.delete(value);return result;}
    var copied=clone(input,0);if(utf8(JSON.stringify(copied))>65536)throw error('INVALID_ARGUMENT');return copied;}
  function message(input){var value=fields(input,['channel','data']);if(Object.keys(value).length!==2||typeof value.channel!=='string'||!/^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(value.channel))throw error('INVALID_ARGUMENT');return{channel:value.channel,data:data(value.data)};}
  function id(value){return typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_.:-]{0,159}$/.test(value);}
  function packet(input){var value=fields(input,['type','requestId','target','documentId','messageId','channel','data']),result={};Object.keys(value).forEach(function(key){var item=value[key];if(key==='data')result[key]=data(item);else{if(typeof item!=='string'||item.length>256||utf8(item)>256)throw error('INVALID_ARGUMENT');result[key]=item;}});if(utf8(JSON.stringify(result))>65536)throw error('INVALID_ARGUMENT');return result;}
  function live(){return alive&&location.href===href;}
  function transport(value){if(!live())return false;var envelope={mizarPackagedWebView:true,nonce:nonce,message:value},serialized=JSON.stringify(envelope);if(utf8(serialized)>65536)throw error('INVALID_ARGUMENT');
    if(window.MizarPackagedWebView&&typeof window.MizarPackagedWebView.postMessage==='function')window.MizarPackagedWebView.postMessage(serialized);
    else if(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.MizarPackagedWebView)window.webkit.messageHandlers.MizarPackagedWebView.postMessage(serialized);
    else if(window.parent!==window&&/^https?:\/\//.test(parentOrigin||''))window.parent.postMessage(envelope,parentOrigin);
    else return false;return true;}
  function receive(raw){if(!live())return;var envelope,value;try{envelope=fields(raw,['mizarPackagedWebView','nonce','message']);if(envelope.mizarPackagedWebView!==true||envelope.nonce!==nonce)return;value=packet(envelope.message);}catch(_){return;}if(value.documentId!==documentId||!id(value.requestId))return;
    // Only the original initialized native document may retire this channel.
    // Reload never gives business content a URL loader or a native API bridge.
    if(value.type==='webview-retire'&&initialized&&value.requestId===request&&Object.keys(value).length===3){retire();return;}
    if(value.type==='webview-init'&&!initialized&&ready){if(Object.keys(value).length!==4||typeof value.target!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value.target))return;request=value.requestId;target=value.target;initialized=true;transport({type:'webview-initialized',requestId:request,target:target,documentId:documentId,timestamp:Date.now()});return;}
    if(!initialized||value.requestId!==request||value.type!=='webview-post'||Object.keys(value).length!==6||!id(value.messageId)||seen.has(value.messageId))return;
    if(seen.size>=4096){transport({type:'webview-nack',requestId:request,documentId:documentId,messageId:value.messageId,errorCode:'RESOURCE_EXHAUSTED',timestamp:Date.now()});return;}
    var payload;try{payload=message({channel:value.channel,data:value.data});}catch(_){return;}seen.add(value.messageId);
    for(var listener of Array.from(listeners)){if(!live())break;try{listener(message(payload));}catch(_){}}
    if(live())transport({type:'webview-ack',requestId:request,documentId:documentId,messageId:value.messageId,received:true,timestamp:Date.now()});
  }
  function parentMessage(event){if(event.source!==window.parent||event.origin!==parentOrigin)return;receive(event.data);}
  window.addEventListener('message',parentMessage);
  window.__mizarWebViewContextReceive=receive;
  function retire(){if(!alive)return;alive=false;listeners.clear();seen.clear();window.removeEventListener('message',parentMessage);if(window.__mizarWebViewContextReceive===receive)delete window.__mizarWebViewContextReceive;}
  window.addEventListener('pagehide',retire,{once:true});window.addEventListener('hashchange',retire,{once:true});
  window.MizarWebViewChannel=Object.freeze({
    getCapabilities:function(){return{messaging:live()&&initialized};},
    onMessage:function(listener){if(!live())throw error('CANCELLED');if(typeof listener!=='function')throw error('INVALID_ARGUMENT');if(listeners.size>=32)throw error('RESOURCE_EXHAUSTED');var entry=function(value){listener(value);};listeners.add(entry);var observing=true;return function(){if(!observing)return;observing=false;listeners.delete(entry);};},
    postMessage:function(input){if(!live())throw error('CANCELLED');if(!initialized)throw error('NOT_INITIALIZED');var payload=message(input);if(!transport({type:'webview-message',requestId:request,documentId:documentId,sequence:++sequence,channel:payload.channel,data:payload.data,timestamp:Date.now()}))throw error('UNSUPPORTED');},
  });
  function loaded(){if(!live()||ready)return;ready=true;transport({type:'webview-ready',documentId:documentId});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loaded,{once:true});else loaded();
})();
