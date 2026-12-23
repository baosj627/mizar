package org.mizar.playground;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import static org.junit.Assert.*;
import static org.mizar.playground.MizarSocketPolicyTest.*;

/** Actual OkHttp 4.9 WebSocket, no MockWebServer/dependency install and no external endpoint. */
public class MizarSocketLoopbackTest {
    private static final class Fixture implements AutoCloseable {
        final ServerSocket server=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));
        final AtomicReference<Throwable> failure=new AtomicReference<>();
        final CountDownLatch done=new CountDownLatch(1);final Thread thread;
        volatile Socket client;volatile String request;final boolean redirect;
        Fixture(boolean redirect)throws Exception{
            this.redirect=redirect;server.setSoTimeout(5000);thread=new Thread(()->{
                try(Socket socket=server.accept()){
                    client=socket;socket.setSoTimeout(5000);InputStream input=socket.getInputStream();OutputStream output=socket.getOutputStream();
                    ByteArrayOutputStream header=new ByteArrayOutputStream();int value;
                    while((value=input.read())!=-1){header.write(value);if(header.size()>16384)throw new IOException("fixture header budget");byte[] bytes=header.toByteArray();int n=bytes.length;if(n>=4 && bytes[n-4]==13 && bytes[n-3]==10 && bytes[n-2]==13 && bytes[n-1]==10)break;}
                    request=new String(header.toByteArray(),StandardCharsets.US_ASCII);
                    if(redirect){output.write("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/downgrade\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));output.flush();return;}
                    String key=null;for(String line:request.split("\r\n"))if(line.toLowerCase(Locale.US).startsWith("sec-websocket-key:"))key=line.substring(line.indexOf(':')+1).trim();
                    if(key==null)throw new IOException("missing websocket key");
                    String accept=Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
                    output.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+accept+"\r\nSec-WebSocket-Protocol: fixture.chat\r\n\r\n").getBytes(StandardCharsets.US_ASCII));output.flush();
                    while(true){
                        int first=input.read();if(first==-1)return;int second=read(input);if((second&128)==0)throw new IOException("unmasked client frame");
                        int size=second&127;if(size==126)size=(read(input)<<8)|read(input);else if(size==127)throw new IOException("fixture large frame not expected");
                        byte[] mask=input.readNBytes(4),payload=input.readNBytes(size);if(mask.length!=4 || payload.length!=size)throw new EOFException();for(int i=0;i<size;i++)payload[i]^=mask[i%4];
                        int opcode=first&15;output.write(128|(opcode==9?10:opcode));if(size<126)output.write(size);else{output.write(126);output.write(size>>>8);output.write(size&255);}output.write(payload);output.flush();if(opcode==8)return;
                    }
                }catch(Throwable error){if(!server.isClosed())failure.set(error);}finally{done.countDown();}
            },"MizarSocketLoopbackFixture");thread.setDaemon(true);thread.start();
        }
        private static int read(InputStream input)throws IOException{int value=input.read();if(value<0)throw new EOFException();return value;}
        String url(){return "ws://127.0.0.1:"+server.getLocalPort()+"/socket-fixture";}
        @Override public void close()throws Exception{server.close();if(client!=null)client.close();thread.join(1000);}
    }
    @Test public void actualHandshakeProtocolTextBinaryAndCleanClose()throws Exception{
        List<Map<String,Object>> events=Collections.synchronizedList(new ArrayList<>());CountDownLatch opened=new CountDownLatch(1),messages=new CountDownLatch(2),closed=new CountDownLatch(1);
        try(Fixture fixture=new Fixture(false);MizarSockets owner=new MizarSockets(true,Runnable::run,event->{events.add(event);if("open".equals(event.get("type")))opened.countDown();if("message".equals(event.get("type")))messages.countDown();if("close".equals(event.get("type")))closed.countDown();})){
            Map<String,Object> args=connect("actual",fixture.url());args.put("protocols",Collections.singletonList("fixture.chat"));args.put("headers",Collections.singletonMap("X-Fixture","owned-local-only"));
            assertFalse(owner.invoke("socketConnect",args).containsKey("error"));assertTrue(opened.await(5,TimeUnit.SECONDS));assertEquals("fixture.chat",events.get(0).get("protocol"));
            assertFalse(owner.invoke("socketSend",send("actual","text","hello 中文")).containsKey("error"));assertFalse(owner.invoke("socketSend",send("actual","base64","AAH/AA==")).containsKey("error"));assertTrue(messages.await(5,TimeUnit.SECONDS));
            assertEquals("hello 中文",events.get(1).get("data"));assertEquals("text",events.get(1).get("dataType"));assertEquals("AAH/AA==",events.get(2).get("data"));assertEquals("base64",events.get(2).get("dataType"));
            assertFalse(owner.invoke("socketClose",close("actual",1000,"fixture done")).containsKey("error"));assertTrue(closed.await(5,TimeUnit.SECONDS));assertTrue(fixture.done.await(1,TimeUnit.SECONDS));assertEquals(0,owner.activeCount());assertEquals(true,events.get(3).get("wasClean"));assertEquals(1000,events.get(3).get("code"));assertNull(fixture.failure.get());assertTrue(fixture.request.contains("X-Fixture: owned-local-only"));
        }
    }
    @Test public void actualHttpRedirectNeverFollowsOrDowngrades()throws Exception{
        List<Map<String,Object>> events=Collections.synchronizedList(new ArrayList<>());CountDownLatch closed=new CountDownLatch(1);
        try(Fixture fixture=new Fixture(true);MizarSockets owner=new MizarSockets(true,Runnable::run,event->{events.add(event);if("close".equals(event.get("type")))closed.countDown();})){
            assertFalse(owner.invoke("socketConnect",connect("redirect",fixture.url())).containsKey("error"));assertTrue(closed.await(5,TimeUnit.SECONDS));assertEquals(0,owner.activeCount());assertEquals("NETWORK_ERROR",events.get(0).get("errorCode"));assertEquals(1006,events.get(1).get("code"));assertEquals(false,events.get(1).get("wasClean"));assertNull(fixture.failure.get());assertEquals(2,events.size());
        }
    }
}
