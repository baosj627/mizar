import { socketWire,socketFields,socketData,socketCloseOptions,socketDecodeBytes,SOCKET_PENDING_BYTES } from './socket-validation.mjs';
const failure=(code,message)=>Object.assign(new Error(message),{code});
/** Actual browser WebSocket. This constructor stays on the H5 main thread. */
export function createWebSockets(browser,publish) {
  const owned=new Map();let disposed=false;
  const supported=typeof browser?.WebSocket==='function';
  const capabilities=()=>({connect:supported&&!disposed,binary:supported&&!disposed,headers:false});
  const invoke=async(action,input={})=>{
    if(disposed)throw failure('CANCELLED','WebSocket host was disposed');
    if(!supported)throw failure('UNSUPPORTED','Browser WebSocket is unavailable');
    if(action==='socketConnect') {
      const wire=socketWire(input);if(Object.keys(wire.headers).length)throw failure('UNSUPPORTED','Browser WebSocket cannot set headers');
      if(owned.has(wire.socketId))throw failure('INVALID_ARGUMENT','Duplicate WebSocket owner');if(owned.size>=4)throw failure('RESOURCE_EXHAUSTED','WebSocket host limit');
      let socket;try{socket=new browser.WebSocket(wire.url,[...wire.protocols]);socket.binaryType='arraybuffer';}catch{try{socket?.close(1000,'');}catch{/* Constructor/assignment failed before owner publication. */}throw failure('NETWORK_ERROR','WebSocket connection failed');}
      let stopped=false;const removals=[];
      const emit=value=>{if(!stopped&&!disposed)publish({...value,socketId:wire.socketId});};
      const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);owned.delete(wire.socketId);for(const remove of removals)remove();try{socket.close(1000,'');}catch{/* Already-closed sockets need no close command. */}};
      const timer=setTimeout(()=>{emit({type:'error',errorCode:'TIMEOUT'});stop();},wire.timeout);
      const listen=(event,callback)=>{socket.addEventListener(event,callback);removals.push(()=>socket.removeEventListener(event,callback));};
      listen('open',()=>{clearTimeout(timer);emit({type:'open',protocol:typeof socket.protocol==='string'?socket.protocol:''});});
      listen('message',event=>{try{const data=socketData({data:event.data});emit({type:'message',dataType:data.dataType,data:data.data});}catch(error){emit({type:'error',errorCode:error.code==='RESOURCE_EXHAUSTED'?'RESOURCE_EXHAUSTED':'NETWORK_ERROR'});stop();}});
      listen('error',()=>{emit({type:'error',errorCode:'NETWORK_ERROR'});stop();});
      listen('close',event=>{clearTimeout(timer);emit({type:'close',code:event.code,reason:event.reason,wasClean:event.wasClean});stop();});
      owned.set(wire.socketId,{socket,stop});return null;
    }
    const value=socketFields(input,action==='socketSend'?['socketId','dataType','data']:action==='socketClose'?['socketId','code','reason']:['socketId']);
    if(typeof value.socketId!=='string')throw failure('INVALID_ARGUMENT','Invalid WebSocket owner');
    const record=owned.get(value.socketId);
    if(action==='socketDispose'){record?.stop();return null;}
    if(!record)throw failure('CANCELLED','WebSocket owner is closed');
    if(action==='socketSend') {
      const data=value.dataType==='text'?socketData({data:value.data}):value.dataType==='base64'?socketData({data:socketDecodeBytes(value.data)}):null;
      if(!data)throw failure('INVALID_ARGUMENT','Invalid WebSocket message');
      if(record.socket.readyState!==1)throw failure('NETWORK_ERROR','WebSocket is not open');
      if(!Number.isFinite(record.socket.bufferedAmount)||record.socket.bufferedAmount+data.bytes>SOCKET_PENDING_BYTES)throw failure('RESOURCE_EXHAUSTED','WebSocket buffer is full');
      try{record.socket.send(data.dataType==='text'?data.data:socketDecodeBytes(data.data));}catch{throw failure('NETWORK_ERROR','WebSocket send failed');}return null;
    }
    if(action==='socketClose') {const command=socketCloseOptions({code:value.code,reason:value.reason});try{record.socket.close(command.code,command.reason);}catch{throw failure('NETWORK_ERROR','WebSocket close failed');}return null;}
    throw failure('UNSUPPORTED','Unknown WebSocket action');
  };
  return{invoke,capabilities,dispose(){if(disposed)return;disposed=true;for(const record of [...owned.values()])record.stop();}};
}
/** Direct DOM adapter and main-thread host share exactly the same backend. */
export function createWebSocketPortFactory(browser) {
  const listeners=new Map(),stops=new Map();
  const host=createWebSockets(browser,event=>listeners.get(event.socketId)?.(event));
  return {
    capabilities:host.capabilities,
    async createSocket(wire,publish) {
      listeners.set(wire.socketId,publish);
      const stop=()=>{listeners.delete(wire.socketId);stops.delete(wire.socketId);void host.invoke('socketDispose',{socketId:wire.socketId}).catch(()=>{});};stops.set(wire.socketId,stop);
      try{await host.invoke('socketConnect',wire);return{send:async input=>{await host.invoke('socketSend',{socketId:wire.socketId,...input});},close:async input=>{await host.invoke('socketClose',{socketId:wire.socketId,...input});},dispose:stop};}
      catch(error){stop();throw error;}
    },
    disposeSocket:id=>stops.get(id)?.(),
    dispose(){listeners.clear();stops.clear();host.dispose();}
  };
}
