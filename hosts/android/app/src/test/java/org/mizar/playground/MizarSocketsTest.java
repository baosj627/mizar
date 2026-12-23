package org.mizar.playground;

import java.util.*;
import java.util.concurrent.*;
import okhttp3.*;
import okio.ByteString;
import org.junit.Test;
import static org.junit.Assert.*;
import static org.mizar.playground.MizarSocketPolicyTest.*;

public class MizarSocketsTest {
    private static final class Socket implements WebSocket {
        final Request request;long queued;int cancelled,closeCode,textSends,binarySends;boolean accepted=true;
        Socket(Request request){this.request=request;}
        @Override public Request request(){return request;}
        @Override public long queueSize(){return queued;}
        @Override public boolean send(String value){textSends++;return accepted;}
        @Override public boolean send(ByteString value){binarySends++;return accepted;}
        @Override public boolean close(int code,String reason){closeCode=code;return accepted;}
        @Override public void cancel(){cancelled++;}
    }
    private static final class Factory implements MizarSockets.Factory {
        final List<Socket> sockets=new ArrayList<>();final List<WebSocketListener> listeners=new ArrayList<>();
        @Override public WebSocket open(Request request,WebSocketListener listener,int timeout){Socket socket=new Socket(request);sockets.add(socket);listeners.add(listener);return socket;}
        void open(int index,String protocol){Response.Builder response=new Response.Builder().request(sockets.get(index).request).protocol(Protocol.HTTP_1_1).code(101).message("Switching Protocols");if(protocol!=null)response.header("Sec-WebSocket-Protocol",protocol);listeners.get(index).onOpen(sockets.get(index),response.build());}
    }
    private static String code(Map<String,Object> value){return(String)((Map<?,?>)value.get("error")).get("code");}
    @Test public void immediateAckIsNotOpenAndOnlyActualProtocolIsEmitted(){
        Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
            Map<String,Object> args=connect("s","ws://localhost");args.put("protocols",Arrays.asList("chat"));
            assertNull(owner.invoke("socketConnect",args).get("data"));assertTrue(events.isEmpty());assertEquals("NETWORK_ERROR",code(owner.invoke("socketSend",send("s","text","one"))));
            sdk.open(0,"chat");assertEquals("open",events.get(0).get("type"));assertEquals("chat",events.get(0).get("protocol"));
            owner.invoke("socketSend",send("s","text","one"));owner.invoke("socketSend",send("s","base64","AAH/"));assertEquals(1,sdk.sockets.get(0).textSends);assertEquals(1,sdk.sockets.get(0).binarySends);
        }
    }
    @Test public void actualTextAndBinaryMessagesRemainDistinct(){Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);sdk.listeners.get(0).onMessage(sdk.sockets.get(0),"中文");sdk.listeners.get(0).onMessage(sdk.sockets.get(0),ByteString.of((byte)0,(byte)255));
        assertEquals("text",events.get(1).get("dataType"));assertEquals("中文",events.get(1).get("data"));assertEquals("base64",events.get(2).get("dataType"));assertEquals("AP8=",events.get(2).get("data"));
    }}
    @Test public void fourConnectionsAndDuplicateIdentityRejectBeforeSdk(){Factory sdk=new Factory();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,event->{})){
        for(int i=0;i<4;i++)assertFalse(owner.invoke("socketConnect",connect("s"+i,"ws://localhost")).containsKey("error"));
        assertEquals("INVALID_ARGUMENT",code(owner.invoke("socketConnect",connect("s0","ws://localhost"))));assertEquals("RESOURCE_EXHAUSTED",code(owner.invoke("socketConnect",connect("s4","ws://localhost"))));assertEquals(4,sdk.sockets.size());
        owner.invoke("socketDispose",dispose("s0"));owner.invoke("socketConnect",connect("s4","ws://localhost"));assertEquals(5,sdk.sockets.size());
    }}
    @Test public void outboundBudgetAndSdkRefusalCannotClaimSendSuccess(){Factory sdk=new Factory();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,event->{})){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);Socket socket=sdk.sockets.get(0);socket.queued=MizarSocketPolicy.MAX_QUEUE_BYTES;
        assertEquals("RESOURCE_EXHAUSTED",code(owner.invoke("socketSend",send("s","text","a"))));assertEquals(0,socket.textSends);socket.queued=0;socket.accepted=false;assertEquals("NETWORK_ERROR",code(owner.invoke("socketSend",send("s","text","a"))));
    }}
    @Test public void closeBeforeOpenCancelsOnceAndSuppressesFailureAndLateOpen(){Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));owner.invoke("socketClose",close("s",3001,"cancel"));owner.invoke("socketClose",close("s",3001,"cancel"));
        assertEquals(1,sdk.sockets.get(0).cancelled);assertEquals(1,events.size());assertEquals(3001,events.get(0).get("code"));assertEquals(false,events.get(0).get("wasClean"));
        sdk.listeners.get(0).onFailure(sdk.sockets.get(0),new IllegalStateException("secret url/token"),null);sdk.open(0,null);assertEquals(1,events.size());assertEquals(0,owner.activeCount());
    }}
    @Test public void cleanPeerCloseIsRealAndNotClosingIntent(){Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);owner.invoke("socketClose",close("s",1000,"done"));assertEquals(1,events.size());assertEquals("NETWORK_ERROR",code(owner.invoke("socketSend",send("s","text","blocked"))));
        sdk.listeners.get(0).onClosing(sdk.sockets.get(0),1000,"done");sdk.listeners.get(0).onClosed(sdk.sockets.get(0),1000,"done");assertEquals(true,events.get(1).get("wasClean"));assertEquals("done",events.get(1).get("reason"));assertEquals(0,owner.activeCount());
    }}
    @Test public void timeoutCancelsActualHandshakeAndOnlyGenericErrorLeavesBridge()throws Exception{Factory sdk=new Factory();List<Map<String,Object>> events=Collections.synchronizedList(new ArrayList<>());CountDownLatch closed=new CountDownLatch(1);
        try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,event->{events.add(event);if("close".equals(event.get("type")))closed.countDown();})){
            Map<String,Object> args=connect("s","ws://localhost");args.put("timeout",30);owner.invoke("socketConnect",args);assertTrue(closed.await(2,TimeUnit.SECONDS));
            // The close callback wakes this test before its timer returns.
            // Acquire the owner lock to observe the completed cleanup turn.
            assertEquals(0,owner.activeCount());assertEquals("TIMEOUT",events.get(0).get("errorCode"));assertEquals(1006,events.get(1).get("code"));assertEquals(1,sdk.sockets.get(0).cancelled);
        }
    }
    @Test public void unofferedNegotiatedProtocolFailsInsteadOfInventingOne(){Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,"unexpected");assertEquals("error",events.get(0).get("type"));assertEquals("NETWORK_ERROR",events.get(0).get("errorCode"));assertEquals("close",events.get(1).get("type"));assertEquals(1,sdk.sockets.get(0).cancelled);
    }}
    @Test public void oversizeReceiveCloses1009WithoutTruncatedMessage(){Factory sdk=new Factory();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);sdk.listeners.get(0).onMessage(sdk.sockets.get(0),ByteString.of(new byte[MizarSocketPolicy.MAX_MESSAGE_BYTES+1]));assertEquals(1009,sdk.sockets.get(0).closeCode);assertEquals("RESOURCE_EXHAUSTED",events.get(1).get("errorCode"));assertEquals(1009,events.get(2).get("code"));assertEquals(3,events.size());
    }}
    @Test public void receiveQueueBudgetStopsFloodWhileMainThreadIsBusy(){Factory sdk=new Factory();List<Runnable> queue=new ArrayList<>();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,queue::add,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);ByteString bytes=ByteString.of(new byte[MizarSocketPolicy.MAX_MESSAGE_BYTES]);for(int i=0;i<5;i++)sdk.listeners.get(0).onMessage(sdk.sockets.get(0),bytes);
        assertEquals(7,queue.size());for(Runnable work:new ArrayList<>(queue))work.run();assertEquals(7,events.size());assertEquals("RESOURCE_EXHAUSTED",events.get(5).get("errorCode"));assertEquals(0,owner.activeCount());
    }}
    @Test public void disposalSuppressesQueuedEventsAndNeverCancelsReplacementGeneration(){Factory sdk=new Factory();List<Runnable> queue=new ArrayList<>();List<Map<String,Object>> events=new ArrayList<>();try(MizarSockets owner=new MizarSockets(true,sdk,queue::add,events::add)){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);owner.invoke("socketDispose",dispose("s"));owner.invoke("socketDispose",dispose("s"));owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(1,null);
        sdk.listeners.get(0).onClosed(sdk.sockets.get(0),1000,"old");for(Runnable work:new ArrayList<>(queue))work.run();assertEquals(1,events.size());assertEquals(1,owner.activeCount());assertEquals(1,sdk.sockets.get(0).cancelled);assertEquals(0,sdk.sockets.get(1).cancelled);
        queue.clear();sdk.listeners.get(1).onMessage(sdk.sockets.get(1),"late");owner.close();for(Runnable work:queue)work.run();assertEquals(1,events.size());assertEquals(1,sdk.sockets.get(1).cancelled);assertEquals("CANCELLED",code(owner.invoke("socketConnect",connect("after","ws://localhost"))));
    }}
    @Test public void listenerFailureCannotPreventTerminalCleanup(){Factory sdk=new Factory();try(MizarSockets owner=new MizarSockets(true,sdk,Runnable::run,event->{throw new IllegalStateException();})){
        owner.invoke("socketConnect",connect("s","ws://localhost"));sdk.open(0,null);sdk.listeners.get(0).onFailure(sdk.sockets.get(0),new IllegalStateException("private"),null);assertEquals(0,owner.activeCount());
    }}
}
