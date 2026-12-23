package org.mizar.playground;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import okio.ByteString;

/** WebSocket bridge policy. No transport substitution, URL credentials or handshake override. */
final class MizarSocketPolicy {
    static final int MAX_ACTIVE=4, MAX_MESSAGE_BYTES=1024*1024;
    static final long MAX_QUEUE_BYTES=4L*1024*1024;
    static final Set<String> OPERATIONS=Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "socketConnect","socketSend","socketClose","socketDispose")));
    static final class Failure extends Exception {
        final String code;
        Failure(String code,String message){super(message);this.code=code;}
    }
    static final class Input {
        final String socketId,url,dataType,data,reason;
        final List<String> protocols;
        final Map<String,String> headers;
        final int timeout,code,byteSize;
        final ByteString bytes;
        Input(String id,String url,List<String> protocols,Map<String,String> headers,int timeout,
                String dataType,String data,ByteString bytes,int size,int code,String reason){
            socketId=id;this.url=url;this.protocols=protocols;this.headers=headers;this.timeout=timeout;
            this.dataType=dataType;this.data=data;this.bytes=bytes;byteSize=size;this.code=code;this.reason=reason;
        }
    }
    static Input arguments(String action,Map<String,Object> args,boolean debug) throws Failure {
        if(args==null || !OPERATIONS.contains(action))throw invalid();
        String[] keys="socketConnect".equals(action)?new String[]{"socketId","url","protocols","headers","timeout"}:
                "socketSend".equals(action)?new String[]{"socketId","dataType","data"}:
                "socketClose".equals(action)?new String[]{"socketId","code","reason"}:new String[]{"socketId"};
        if(args.size()!=keys.length || !args.keySet().equals(new HashSet<>(Arrays.asList(keys))))throw invalid();
        String id=string(args.get("socketId"),160,false);
        if(!id.matches("[A-Za-z0-9_.:-]+"))throw invalid();
        if("socketDispose".equals(action))return new Input(id,null,null,null,0,null,null,null,0,0,null);
        if("socketClose".equals(action)){
            int code=integer(args.get("code"),1000,4999);
            if(code!=1000 && code<3000)throw invalid();
            String reason=string(args.get("reason"),123,true);if(utf8Size(reason)>123)throw invalid();
            return new Input(id,null,null,null,0,null,null,null,0,code,reason);
        }
        if("socketSend".equals(action)){
            String kind=string(args.get("dataType"),6,false);
            String data=string(args.get("data"),2*MAX_MESSAGE_BYTES,true);
            ByteString bytes=null;int size;
            if("text".equals(kind))size=utf8Size(data);
            else if("base64".equals(kind)){
                if(data.length()>4*((MAX_MESSAGE_BYTES+2)/3) || data.length()%4!=0 || !data.matches("[A-Za-z0-9+/]*={0,2}"))throw invalid();
                bytes=ByteString.decodeBase64(data);
                if(bytes==null || !bytes.base64().equals(data))throw invalid();
                size=bytes.size();
            }else throw invalid();
            if(size>MAX_MESSAGE_BYTES)throw new Failure("RESOURCE_EXHAUSTED","Socket message exceeds its byte budget.");
            return new Input(id,null,null,null,0,kind,data,bytes,size,0,null);
        }
        String url=string(args.get("url"),8192,false);
        if(utf8Size(url)>8192 || url.matches("(?s).*[\\s\\p{Z}\\x00-\\x1f\\x7f-\\x9f\\\\].*") ||
                url.matches("(?is).*%(?:0[0-9a-f]|1[0-9a-f]|7f).*") || !url.matches("(?s)^wss?://.*"))throw invalid();
        try{
            URI parsed=new URI(url);String host=parsed.getHost();
            if(host==null || parsed.getRawUserInfo()!=null || parsed.getRawFragment()!=null ||
                    (parsed.getPort()!=-1 && (parsed.getPort()<1 || parsed.getPort()>65535)))throw invalid();
            if(host.endsWith(".") || host.indexOf('%')>=0)throw invalid();
            if("ws".equals(parsed.getScheme()) && (!debug || !Arrays.asList("localhost","127.0.0.1","[::1]").contains(host.toLowerCase(Locale.US))))throw invalid();
        }catch(java.net.URISyntaxException error){throw invalid();}
        Object rawProtocols=args.get("protocols");
        if(!(rawProtocols instanceof List) || ((List<?>)rawProtocols).size()>8)throw invalid();
        List<String> protocols=new ArrayList<>();
        for(Object raw:(List<?>)rawProtocols){String value=string(raw,128,false);if(!token(value) || protocols.contains(value))throw invalid();protocols.add(value);}
        Object rawHeaders=args.get("headers");
        if(!(rawHeaders instanceof Map) || ((Map<?,?>)rawHeaders).size()>32)throw invalid();
        Map<String,String> headers=new LinkedHashMap<>();Set<String> lowerNames=new HashSet<>();int headerBytes=0;
        for(Map.Entry<?,?> entry:((Map<?,?>)rawHeaders).entrySet()){
            String name=string(entry.getKey(),128,false),value=string(entry.getValue(),16384,true),lower=name.toLowerCase(Locale.US);
            if(!token(name) || !value.matches("[\\x20-\\x7e\\t]*") || !lowerNames.add(lower) ||
                    lower.startsWith("sec-websocket-") || Arrays.asList("host","connection","upgrade","content-length").contains(lower))throw invalid();
            headerBytes+=name.length()+value.length()+4;if(headerBytes>16384)throw invalid();headers.put(name,value);
        }
        int timeout=integer(args.get("timeout"),1,120000);
        return new Input(id,url,Collections.unmodifiableList(protocols),Collections.unmodifiableMap(headers),timeout,null,null,null,0,0,null);
    }
    static boolean token(String value){return value.matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+");}
    static int utf8Size(String value){return value.getBytes(StandardCharsets.UTF_8).length;}
    private static int integer(Object value,int min,int max)throws Failure{
        if(!(value instanceof Number))throw invalid();double number=((Number)value).doubleValue();
        if(Double.isNaN(number) || Double.isInfinite(number) || number!=Math.floor(number) || number<min || number>max)throw invalid();return(int)number;
    }
    private static String string(Object value,int max,boolean empty)throws Failure{
        if(!(value instanceof String))throw invalid();String text=(String)value;
        if(text.length()>max || (!empty && text.isEmpty()))throw invalid();
        for(int i=0;i<text.length();i++){char c=text.charAt(i);if(Character.isHighSurrogate(c)){if(++i>=text.length() || !Character.isLowSurrogate(text.charAt(i)))throw invalid();}else if(Character.isLowSurrogate(c))throw invalid();}
        return text;
    }
    private static Failure invalid(){return new Failure("INVALID_ARGUMENT","Invalid WebSocket arguments.");}
}
