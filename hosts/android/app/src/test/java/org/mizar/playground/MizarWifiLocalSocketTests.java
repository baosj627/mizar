package org.mizar.playground;
import java.util.*;import okhttp3.*;import okio.ByteString;
/** Actual original MizarSockets implementation with modeled SDK acknowledgements. No network I/O. */
public final class MizarWifiLocalSocketTests {
    static void check(boolean value,String name){if(!value)throw new AssertionError(name);}
    static Map<String,Object> connect(){Map<String,Object> value=new LinkedHashMap<>();value.put("socketId","local-socket");value.put("url","wss://example.invalid/local");value.put("protocols",Collections.emptyList());value.put("headers",Collections.emptyMap());value.put("timeout",10000);return value;}
    static final class Socket implements WebSocket {final Request request;int cancelled;boolean unknown;Socket(Request request){this.request=request;}public Request request(){return request;}public long queueSize(){return 0;}public boolean send(String text){return true;}public boolean send(ByteString bytes){return true;}public boolean close(int code,String reason){return true;}public void cancel(){cancelled++;if(unknown)throw new IllegalStateException("generated SDK fault");}}
    public static void main(String[] args){
        Socket[] created=new Socket[1];MizarSockets owner=new MizarSockets(false,(request,listener,timeout)->created[0]=new Socket(request),Runnable::run,event->{},true);check(!owner.invoke("socketConnect",connect()).containsKey("error"),"original SDK factory");check(owner.closeOwned(),"known close");check(created[0].cancelled==1&&owner.closeOwned(),"no duplicate cancel on known close");
        Socket[] uncertain=new Socket[1];MizarSockets unknown=new MizarSockets(false,(request,listener,timeout)->{uncertain[0]=new Socket(request);uncertain[0].unknown=true;return uncertain[0];},Runnable::run,event->{},true);unknown.invoke("socketConnect",connect());Map<String,Object> dispose=new LinkedHashMap<>();dispose.put("socketId","local-socket");unknown.invoke("socketDispose",dispose);check(unknown.activeCount()==1,"unknown dispose retains owned entry");check(!unknown.closeOwned()&&!unknown.closeOwned()&&uncertain[0].cancelled==1,"unknown cancel not repeated or refunded");
        MizarSockets dispatch=new MizarSockets(false,(request,listener,timeout)->{throw new IllegalStateException("generated creation fault");},Runnable::run,event->{},true);check(dispatch.invoke("socketConnect",connect()).containsKey("error")&&dispatch.activeCount()==1&&!dispatch.closeOwned(),"unknown SDK creation holds original entry");
        System.out.println("3 original socket retirement groups passed; SDK acknowledgements modeled, no network I/O");
    }
}
