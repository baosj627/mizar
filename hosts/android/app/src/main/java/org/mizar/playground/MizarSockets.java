package org.mizar.playground;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import okhttp3.*;
import okio.ByteString;

/** Runtime-owned real OkHttp WebSockets. Independent from the Cronet HTTP request engine. */
final class MizarSockets implements AutoCloseable {
    interface Factory { WebSocket open(Request request,WebSocketListener listener,int timeout); }
    private final Factory factory;
    private final ScheduledThreadPoolExecutor timers;
    private final Consumer<Runnable> delivery;
    private final Consumer<Map<String,Object>> events;
    private final boolean debug;
    private final Map<String,Entry> active=new LinkedHashMap<>();
    private OkHttpClient client;
    private final boolean strictRetirement;
    private boolean disposed;
    private long queuedMessageBytes;
    private int queuedMessages;
    private static final class Entry {
        final MizarSocketPolicy.Input input;
        WebSocket socket;ScheduledFuture<?> deadline,closingDeadline;
        boolean opened,closing,terminal,retired,cancelTaken,cancelUnknown;
        Entry(MizarSocketPolicy.Input input){this.input=input;}
    }
    MizarSockets(boolean debug,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events){
        this.debug=debug;this.delivery=delivery;this.events=events;strictRetirement=false;
        // 仅普通 WebSocket 首次连接时创建；invoke/close 同一把锁，Wi-Fi 绑定客户端仍由调用方提供。
        factory=(request,listener,timeout)->{
            if(client==null)client=new OkHttpClient.Builder().retryOnConnectionFailure(false)
                    .followRedirects(false).followSslRedirects(false).readTimeout(0,TimeUnit.MILLISECONDS).build();
            return client.newBuilder().connectTimeout(timeout,TimeUnit.MILLISECONDS)
                    .writeTimeout(timeout,TimeUnit.MILLISECONDS).build().newWebSocket(request,listener);
        };
        timers=newTimers();
    }
    MizarSockets(boolean debug,Factory factory,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events){
        this(debug,factory,delivery,events,false);
    }
    MizarSockets(boolean debug,Factory factory,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events,boolean strict){
        this.debug=debug;this.factory=factory;this.delivery=delivery;this.events=events;client=null;strictRetirement=strict;timers=newTimers();
    }
    /** App-local leaf reuses this exact WebSocket policy with a network-bound private client. */
    MizarSockets(boolean debug,OkHttpClient bound,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events){
        this.debug=debug;this.delivery=delivery;this.events=events;client=bound;strictRetirement=true;
        factory=(request,listener,timeout)->client.newBuilder().connectTimeout(timeout,TimeUnit.MILLISECONDS).writeTimeout(timeout,TimeUnit.MILLISECONDS).build().newWebSocket(request,listener);
        timers=newTimers();
    }
    private static ScheduledThreadPoolExecutor newTimers(){
        ScheduledThreadPoolExecutor timer=new ScheduledThreadPoolExecutor(1,r->{Thread t=new Thread(r,"MizarSocketDeadline");t.setDaemon(true);return t;});
        timer.setRemoveOnCancelPolicy(true);return timer;
    }
    synchronized Map<String,Object> invoke(String action,Map<String,Object> args){
        try{
            MizarSocketPolicy.Input input=MizarSocketPolicy.arguments(action,args,debug);
            if(disposed)return BridgeResult.failure("CANCELLED","Socket runtime disposed.");
            if("socketConnect".equals(action)){connect(input);return BridgeResult.success(null);}
            Entry entry=active.get(input.socketId);
            if("socketDispose".equals(action)){if(entry!=null)retire(entry,true);return BridgeResult.success(null);}
            if("socketClose".equals(action)){
                if(entry==null || entry.terminal || entry.closing)return BridgeResult.success(null);
                entry.closing=true;cancelDeadline(entry);
                if(!entry.opened){cancel(entry);finish(entry,input.code,input.reason,false);}
                else if(!entry.socket.close(input.code,input.reason)){finish(entry,1006,"",false);cancel(entry);}
                else closingDeadline(entry);
                return BridgeResult.success(null);
            }
            if(entry==null || !entry.opened || entry.closing || entry.terminal)return BridgeResult.failure("NETWORK_ERROR","Socket is not open.");
            if(entry.socket.queueSize()>MizarSocketPolicy.MAX_QUEUE_BYTES-input.byteSize)return BridgeResult.failure("RESOURCE_EXHAUSTED","Socket outbound queue exceeds its byte budget.");
            boolean sent="text".equals(input.dataType)?entry.socket.send(input.data):entry.socket.send(input.bytes);
            return sent?BridgeResult.success(null):BridgeResult.failure("NETWORK_ERROR","Socket could not queue the message.");
        }catch(MizarSocketPolicy.Failure failure){return BridgeResult.failure(failure.code,failure.getMessage());}
        catch(RuntimeException failure){return BridgeResult.failure("NETWORK_ERROR","Socket operation failed.");}
    }
    private void connect(MizarSocketPolicy.Input input)throws MizarSocketPolicy.Failure{
        if(active.containsKey(input.socketId))throw new MizarSocketPolicy.Failure("INVALID_ARGUMENT","Socket identity is already active.");
        if(active.size()>=MizarSocketPolicy.MAX_ACTIVE)throw new MizarSocketPolicy.Failure("RESOURCE_EXHAUSTED","Socket runtime exceeds its connection budget.");
        Entry entry=new Entry(input);active.put(input.socketId,entry);
        try{
            Request.Builder request=new Request.Builder().url(input.url);
            for(Map.Entry<String,String> header:input.headers.entrySet())request.header(header.getKey(),header.getValue());
            if(!input.protocols.isEmpty()){
                StringBuilder protocols=new StringBuilder();for(String protocol:input.protocols){if(protocols.length()>0)protocols.append(", ");protocols.append(protocol);}request.header("Sec-WebSocket-Protocol",protocols.toString());
            }
            entry.socket=factory.open(request.build(),listener(entry),input.timeout);
            if(entry.socket==null)throw new IllegalStateException();
            entry.deadline=timers.schedule(()->{synchronized(MizarSockets.this){if(live(entry) && !entry.opened && !entry.terminal){fail(entry,"TIMEOUT",1006);cancel(entry);}}},input.timeout,TimeUnit.MILLISECONDS);
        }catch(RuntimeException failure){if(strictRetirement&&entry.socket==null)entry.cancelUnknown=true;retire(entry,true);throw failure;}
    }
    private WebSocketListener listener(Entry entry){return new WebSocketListener(){
        @Override public void onOpen(WebSocket socket,Response response){synchronized(MizarSockets.this){
            if(!live(entry) || entry.terminal || entry.closing){socket.cancel();return;}
            String protocol=response.header("Sec-WebSocket-Protocol","");
            if((!protocol.isEmpty() && (!MizarSocketPolicy.token(protocol) || !entry.input.protocols.contains(protocol))) || response.headers("Sec-WebSocket-Protocol").size()>1){fail(entry,"NETWORK_ERROR",1006);socket.cancel();return;}
            entry.opened=true;cancelDeadline(entry);Map<String,Object> event=event(entry,"open");event.put("protocol",protocol);dispatch(entry,event,false);
        }}
        @Override public void onMessage(WebSocket socket,String text){synchronized(MizarSockets.this){
            if(!live(entry) || !entry.opened || entry.terminal || entry.closing)return;
            int bytes=MizarSocketPolicy.utf8Size(text);
            if(bytes>MizarSocketPolicy.MAX_MESSAGE_BYTES || !reserveMessage(bytes)){oversize(entry);return;}
            Map<String,Object> event=event(entry,"message");event.put("dataType","text");event.put("data",text);dispatch(entry,event,false,bytes);
        }}
        @Override public void onMessage(WebSocket socket,ByteString bytes){synchronized(MizarSockets.this){
            if(!live(entry) || !entry.opened || entry.terminal || entry.closing)return;
            if(bytes.size()>MizarSocketPolicy.MAX_MESSAGE_BYTES || !reserveMessage(bytes.size())){oversize(entry);return;}
            Map<String,Object> event=event(entry,"message");event.put("dataType","base64");event.put("data",bytes.base64());dispatch(entry,event,false,bytes.size());
        }}
        @Override public void onClosing(WebSocket socket,int code,String reason){synchronized(MizarSockets.this){
            if(!live(entry) || entry.terminal)return;
            entry.closing=true;cancelDeadline(entry);socket.close(code==1005?1000:code,reason);closingDeadline(entry);
        }}
        @Override public void onClosed(WebSocket socket,int code,String reason){synchronized(MizarSockets.this){if(live(entry) && !entry.terminal)finish(entry,code,reason,true);}}
        @Override public void onFailure(WebSocket socket,Throwable error,Response response){synchronized(MizarSockets.this){if(live(entry) && !entry.terminal){fail(entry,"NETWORK_ERROR",1006);cancel(entry);}}}
    };}
    private void oversize(Entry entry){entry.socket.close(1009,"Message too large");fail(entry,"RESOURCE_EXHAUSTED",1009);cancel(entry);}
    private void fail(Entry entry,String code,int closeCode){
        Map<String,Object> error=event(entry,"error");error.put("errorCode",code);dispatch(entry,error,false);finish(entry,closeCode,"",false);
    }
    private void finish(Entry entry,int code,String reason,boolean clean){
        if(strictRetirement&&!clean)strictCancel(entry);
        entry.terminal=true;cancelDeadline(entry);if(entry.closingDeadline!=null)entry.closingDeadline.cancel(false);
        Map<String,Object> close=event(entry,"close");close.put("code",code);close.put("reason",reason);close.put("wasClean",clean);dispatch(entry,close,true);
    }
    private void closingDeadline(Entry entry){
        if(entry.closingDeadline!=null)return;
        entry.closingDeadline=timers.schedule(()->{synchronized(MizarSockets.this){if(live(entry) && !entry.terminal){finish(entry,1006,"",false);cancel(entry);}}},10000,TimeUnit.MILLISECONDS);
    }
    private boolean live(Entry entry){return !disposed && !entry.retired && active.get(entry.input.socketId)==entry;}
    private boolean reserveMessage(int bytes){
        if(queuedMessages>=128 || queuedMessageBytes>MizarSocketPolicy.MAX_QUEUE_BYTES-bytes)return false;
        queuedMessages++;queuedMessageBytes+=bytes;return true;
    }
    private static Map<String,Object> event(Entry entry,String type){Map<String,Object> event=new LinkedHashMap<>();event.put("socketId",entry.input.socketId);event.put("type",type);return event;}
    private void dispatch(Entry entry,Map<String,Object> event,boolean terminal){
        dispatch(entry,event,terminal,-1);
    }
    private void dispatch(Entry entry,Map<String,Object> event,boolean terminal,int messageBytes){
        try{delivery.accept(()->{
            synchronized(MizarSockets.this){
                if(messageBytes>=0){queuedMessages--;queuedMessageBytes-=messageBytes;}
                if(!live(entry))return;
            }
            // Do not call SDK/user code while holding the socket lock. Runtime's
            // retired-host delivery gate remains the final SDK lifetime boundary.
            try{events.accept(event);}catch(RuntimeException ignored){/* Detached listeners cannot stop native cleanup. */}
            finally{if(terminal)synchronized(MizarSockets.this){retire(entry,false);}}
        });}catch(RuntimeException unavailable){
            if(messageBytes>=0){queuedMessages--;queuedMessageBytes-=messageBytes;}
            retire(entry,true);
        }
    }
    private static void cancelDeadline(Entry entry){if(entry.deadline!=null){entry.deadline.cancel(false);entry.deadline=null;}}
    private void cancel(Entry entry){if(strictRetirement){strictCancel(entry);return;}if(entry.socket!=null)try{entry.socket.cancel();}catch(RuntimeException ignored){}}
    private void retire(Entry entry,boolean cancel){
        if(strictRetirement&&entry.cancelUnknown)return;
        if(cancel&&strictRetirement&&!strictCancel(entry))return;
        entry.retired=true;cancelDeadline(entry);if(entry.closingDeadline!=null)entry.closingDeadline.cancel(false);
        if(active.get(entry.input.socketId)==entry)active.remove(entry.input.socketId);if(cancel&&!strictRetirement)cancel(entry);
    }
    private boolean strictCancel(Entry entry){if(entry.cancelUnknown)return false;if(entry.cancelTaken)return true;entry.cancelTaken=true;try{if(entry.socket!=null)entry.socket.cancel();return true;}catch(RuntimeException unknown){entry.cancelUnknown=true;return false;}}
    synchronized int activeCount(){return active.size();}
    /** Strict local-network retirement. SDK cancellation throwing does not refund its lease. */
    synchronized boolean closeOwned(){
        disposed=true;boolean known=true;
        for(Entry entry:new ArrayList<>(active.values())){
            try{if(!strictCancel(entry)){known=false;continue;}retire(entry,false);}catch(RuntimeException unknown){known=false;}
        }
        if(!known)return false;
        try{timers.shutdownNow();if(client!=null){client.dispatcher().executorService().shutdown();client.connectionPool().evictAll();}}catch(RuntimeException unknown){return false;}
        return true;
    }
    @Override public synchronized void close(){
        if(disposed)return;disposed=true;for(Entry entry:new ArrayList<>(active.values()))retire(entry,true);timers.shutdownNow();
        if(client!=null){client.dispatcher().executorService().shutdown();client.connectionPool().evictAll();}
    }
}
