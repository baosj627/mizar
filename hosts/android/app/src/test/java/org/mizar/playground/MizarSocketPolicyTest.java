package org.mizar.playground;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class MizarSocketPolicyTest {
    static Map<String,Object> connect(String id,String url){Map<String,Object> args=new LinkedHashMap<>();args.put("socketId",id);args.put("url",url);args.put("protocols",Collections.emptyList());args.put("headers",Collections.emptyMap());args.put("timeout",2000);return args;}
    static Map<String,Object> send(String id,String kind,String data){Map<String,Object> args=new LinkedHashMap<>();args.put("socketId",id);args.put("dataType",kind);args.put("data",data);return args;}
    static Map<String,Object> close(String id,int code,String reason){Map<String,Object> args=new LinkedHashMap<>();args.put("socketId",id);args.put("code",code);args.put("reason",reason);return args;}
    static Map<String,Object> dispose(String id){return Collections.singletonMap("socketId",id);}
    private static void invalid(String action,Map<String,Object> input,boolean debug){MizarSocketPolicy.Failure error=assertThrows(MizarSocketPolicy.Failure.class,()->MizarSocketPolicy.arguments(action,input,debug));assertEquals("INVALID_ARGUMENT",error.code);}
    @Test public void releaseOnlyWssDebugOnlyExactWsLoopback()throws Exception{
        MizarSocketPolicy.arguments("socketConnect",connect("s","wss://fixture.invalid/path?q=1"),false);
        for(String host:new String[]{"localhost","127.0.0.1","[::1]"}){MizarSocketPolicy.arguments("socketConnect",connect("s","ws://"+host+":3001/path"),true);invalid("socketConnect",connect("s","ws://"+host+":3001/path"),false);}
        for(String host:new String[]{"example.com","localhost.evil","127.0.0.2","127.1","0.0.0.0","[0:0:0:0:0:0:0:1]"})invalid("socketConnect",connect("s","ws://"+host+"/"),true);
    }
    @Test public void rejectsOtherSchemesCredentialsFragmentsAndCoerciveAuthorities(){
        for(String url:new String[]{"https://fixture.invalid","ftp://fixture.invalid","WSS://fixture.invalid","wss://a:b@fixture.invalid","wss://fixture.invalid/#x","wss://fixture.invalid:0","wss://fixture.invalid:65536","wss://fixture.invalid.","wss://fixture..invalid","wss://999.1.1.1","wss://fixture.invalid/\\x","wss://fixture.invalid/%0a","wss://fixture.invalid/\n","wss://fixture.invalid/ x","wss://[fe80::1%25en0]"})invalid("socketConnect",connect("s",url),true);
    }
    @Test public void ignoresNoWireDebugOverrideOrUnknownFields(){Map<String,Object> args=connect("s","ws://localhost");args.put("debug",true);invalid("socketConnect",args,false);args=connect("s","wss://fixture.invalid");args.remove("headers");invalid("socketConnect",args,false);}
    @Test public void protocolsAreUniqueBoundedTokensAndCopied()throws Exception{
        Map<String,Object> args=connect("s","wss://fixture.invalid");List<String> protocols=new ArrayList<>(Arrays.asList("chat.v1","mqtt"));args.put("protocols",protocols);
        MizarSocketPolicy.Input input=MizarSocketPolicy.arguments("socketConnect",args,false);protocols.clear();assertEquals(Arrays.asList("chat.v1","mqtt"),input.protocols);assertThrows(UnsupportedOperationException.class,()->input.protocols.add("x"));
        for(List<String> bad:Arrays.asList(Arrays.asList("a","a"),Arrays.asList("comma,b"),Arrays.asList("a b"),Arrays.asList(""),Arrays.asList("中国"),Collections.nCopies(9,"a"),Arrays.asList("x".repeat(129)))){args.put("protocols",bad);invalid("socketConnect",args,false);}
    }
    @Test public void headersAreBoundedAsciiUniqueAndSnapshot()throws Exception{
        Map<String,Object> args=connect("s","wss://fixture.invalid");Map<String,String> headers=new LinkedHashMap<>();headers.put("X-Fixture","one\t two");args.put("headers",headers);
        MizarSocketPolicy.Input input=MizarSocketPolicy.arguments("socketConnect",args,false);headers.clear();assertEquals("one\t two",input.headers.get("X-Fixture"));assertThrows(UnsupportedOperationException.class,()->input.headers.put("x","y"));
        headers.put("X-A","1");headers.put("x-a","2");invalid("socketConnect",args,false);
        headers.clear();for(int i=0;i<33;i++)headers.put("X-"+i,"1");invalid("socketConnect",args,false);
        headers.clear();headers.put("x","a".repeat(16384));invalid("socketConnect",args,false);
    }
    @Test public void cannotOverrideHandshakeOrInjectHeaderLines(){
        Map<String,Object> args=connect("s","wss://fixture.invalid");
        for(String name:new String[]{"Host","CONNECTION","Upgrade","content-length","Sec-WebSocket-Key","sec-Websocket-protocol","SEC-WebSocket-Extensions","x bad"}){args.put("headers",Collections.singletonMap(name,"value"));invalid("socketConnect",args,false);}
        for(String value:new String[]{"a\r\nb","a\nb","\u0000","中文","\u007f"}){args.put("headers",Collections.singletonMap("X-Fixture",value));invalid("socketConnect",args,false);}
    }
    @Test public void timeoutAndIdentityAreStrictNumbersAndIdentifiers(){
        Map<String,Object> args=connect("s","wss://fixture.invalid");
        for(Object value:new Object[]{0,120001,-1,1.5,Double.NaN,Double.POSITIVE_INFINITY,"10",null}){args.put("timeout",value);invalid("socketConnect",args,false);}
        for(String id:new String[]{""," x","../x","x".repeat(161),"中"})invalid("socketDispose",dispose(id),false);
    }
    @Test public void textUsesUtf8ByteBudgetWithoutUnicodeReplacement()throws Exception{
        MizarSocketPolicy.Input input=MizarSocketPolicy.arguments("socketSend",send("s","text","😀中文"),false);assertEquals(10,input.byteSize);
        assertEquals(0,MizarSocketPolicy.arguments("socketSend",send("s","text",""),false).byteSize);
        invalid("socketSend",send("s","text","\ud800"),false);
        MizarSocketPolicy.Failure large=assertThrows(MizarSocketPolicy.Failure.class,()->MizarSocketPolicy.arguments("socketSend",send("s","text","中".repeat(400000)),false));assertEquals("RESOURCE_EXHAUSTED",large.code);
    }
    @Test public void binaryUsesCanonicalBase64AndActualDecodedBytes()throws Exception{
        MizarSocketPolicy.Input input=MizarSocketPolicy.arguments("socketSend",send("s","base64","AAH/"),false);assertArrayEquals(new byte[]{0,1,(byte)255},input.bytes.toByteArray());assertEquals(3,input.byteSize);
        assertEquals(0,MizarSocketPolicy.arguments("socketSend",send("s","base64",""),false).byteSize);
        for(String bad:new String[]{"A","AA","AA===","AB==","AA-_","AA==\n","a a="})invalid("socketSend",send("s","base64",bad),false);
        invalid("socketSend",send("s","arraybuffer",""),false);
    }
    @Test public void closeCodesAndReasonUseRfcByteBudget()throws Exception{
        for(int code:new int[]{1000,3000,4999})MizarSocketPolicy.arguments("socketClose",close("s",code,""),false);
        for(int code:new int[]{999,1001,1005,1006,1015,2999,5000})invalid("socketClose",close("s",code,""),false);
        MizarSocketPolicy.arguments("socketClose",close("s",1000,"中".repeat(41)),false);invalid("socketClose",close("s",1000,"中".repeat(42)),false);invalid("socketClose",close("s",1000,"\udc00"),false);
    }
}
