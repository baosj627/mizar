package org.mizar.playground;

import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import org.mizar.tasks.TaskFailure;
import org.mizar.tasks.TaskPolicy;

/** New bounded OS crypto operations, using the host's existing IO executor.
 * The original NativeTask SHA256 protocol/queue is deliberately untouched.
 * Cancel marks a task; it never drops queued work before its owned cleanup. */
final class MizarCryptoTasks {
    static final List<String> OPERATIONS=Collections.unmodifiableList(Arrays.asList("getCryptoTaskCapabilities","cryptoDigest","cryptoHmac","cancelCryptoTask"));
    private static final Object LOCK=new Object();
    private static final Set<Job> PHYSICAL=new HashSet<>();
    private static final String MESSAGE="Owned cryptographic work or cleanup did not complete.";
    interface Clock { long milliseconds(); }
    interface Engine { void update(byte[] data,int offset,int length)throws Exception; byte[] finish()throws Exception; void clear()throws Exception; }
    interface Factory { boolean supports(String algorithm); Engine create(String algorithm,byte[] key)throws Exception; }
    private final Executor executor; private final Clock clock; private final Factory factory;
    private final Map<String,Job> owned=new LinkedHashMap<>(); private boolean disposed;
    MizarCryptoTasks(Executor executor){this(executor,()->System.nanoTime()/1000000L,new OsFactory());}
    MizarCryptoTasks(Executor executor,Clock clock,Factory factory){if(executor==null||clock==null||factory==null)throw new IllegalArgumentException();this.executor=executor;this.clock=clock;this.factory=factory;}
    private static final class RawKey implements SecretKey {
        private static final long serialVersionUID=1L;private final byte[] bytes;
        RawKey(byte[] bytes){this.bytes=bytes;}
        public String getAlgorithm(){return "HmacSHA256";}public String getFormat(){return "RAW";}
        public byte[] getEncoded(){return bytes;}
    }
    static final class OsFactory implements Factory {
        public boolean supports(String algorithm){try{if("HMAC-SHA256".equals(algorithm))Mac.getInstance("HmacSHA256");else MessageDigest.getInstance(algorithm);return true;}catch(Exception unavailable){return false;}}
        public Engine create(String algorithm,byte[] key)throws Exception {
            if("HMAC-SHA256".equals(algorithm)){
                final Mac mac=Mac.getInstance("HmacSHA256");mac.init(new RawKey(key));
                return new Engine(){public void update(byte[] data,int start,int size){mac.update(data,start,size);}public byte[] finish(){return mac.doFinal();}public void clear(){mac.reset();}};
            }
            final MessageDigest digest=MessageDigest.getInstance(algorithm);
            return new Engine(){public void update(byte[] data,int start,int size){digest.update(data,start,size);}public byte[] finish(){return digest.digest();}public void clear(){digest.reset();}};
        }
    }
    private final class Job {
        final String id,algorithm;final int size,keySize;final long deadline;
        String encoded,encodedKey,cancelled;byte[] input,key,output;Engine engine;
        Consumer<Map<String,Object>> callback;boolean unknown;
        Job(String id,String algorithm,int size,int keySize,String encoded,String key,long deadline,Consumer<Map<String,Object>> callback){this.id=id;this.algorithm=algorithm;this.size=size;this.keySize=keySize;this.encoded=encoded;this.encodedKey=key;this.deadline=deadline;this.callback=callback;}
        void check()throws TaskFailure {synchronized(LOCK){if(disposed)throw failure("CANCELLED");if(cancelled!=null)throw failure(cancelled);if(clock.milliseconds()>=deadline)throw failure("TIMEOUT");}}
    }
    static TaskFailure failure(String code){return new TaskFailure(code,MESSAGE);}
    private static int integer(Object value,int maximum,int minimum)throws TaskFailure {if(!(value instanceof Number))throw failure("INVALID_ARGUMENT");double count=((Number)value).doubleValue();if(Double.isNaN(count)||Double.isInfinite(count)||count!=Math.floor(count)||count<minimum||count>maximum)throw failure("INVALID_ARGUMENT");return (int)count;}
    private static String string(Object value)throws TaskFailure {if(!(value instanceof String))throw failure("INVALID_ARGUMENT");return (String)value;}
    private static String identifier(Object value)throws TaskFailure {String id=string(value);if(!id.matches("[A-Za-z0-9_.:-]{1,160}"))throw failure("INVALID_ARGUMENT");return id;}
    private static void fields(Map<String,?> args,String... names)throws TaskFailure {if(args==null||args.size()!=names.length)throw failure("INVALID_ARGUMENT");for(String name:names)if(!args.containsKey(name))throw failure("INVALID_ARGUMENT");}
    private static void base64(String value,int size,int maximum)throws TaskFailure {
        String alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        int length=value.length(),padding=length==0?0:value.endsWith("==")?2:value.endsWith("=")?1:0;
        if(length%4!=0||length!=4L*((size+2L)/3L)||length/4*3-padding!=size||size>maximum)throw failure("INVALID_ARGUMENT");
        for(int i=0;i<length-padding;i++)if(alphabet.indexOf(value.charAt(i))<0)throw failure("INVALID_ARGUMENT");
        if(length>0&&(padding==2&&(alphabet.indexOf(value.charAt(length-3))&15)!=0||padding==1&&(alphabet.indexOf(value.charAt(length-2))&3)!=0))throw failure("INVALID_ARGUMENT");
    }
    Map<String,Object> capabilities(){
        List<String> digest=new ArrayList<>(),hmac=new ArrayList<>();synchronized(LOCK){if(!disposed){for(String value:Arrays.asList("SHA-384","SHA-512"))if(factory.supports(value))digest.add(value);if(factory.supports("HMAC-SHA256"))hmac.add("HMAC-SHA256");}}
        Map<String,Object> result=new LinkedHashMap<>();result.put("digest",digest);result.put("hmac",hmac);result.put("source","android-security");result.put("maxMessageBytes",2097152);result.put("maxKeyBytes",4096);result.put("maxPhysicalTasks",4);return result;
    }
    void invoke(String action,Map<String,?> arguments,Consumer<Map<String,Object>> callback){
        Job job=null;long receivedAt=clock.milliseconds();
        try{
            if("getCryptoTaskCapabilities".equals(action)){fields(arguments);deliver(callback,BridgeResult.success(capabilities()));return;}
            if("cancelCryptoTask".equals(action)){fields(arguments,"requestId");String id=identifier(arguments.get("requestId"));boolean requested;
                synchronized(LOCK){Job current=owned.get(id);requested=current!=null&&!current.unknown;if(requested&&current.cancelled==null)current.cancelled="CANCELLED";}
                Map<String,Object> result=new LinkedHashMap<>();result.put("requested",requested);deliver(callback,BridgeResult.success(result));return;}
            boolean hmac="cryptoHmac".equals(action);if(!hmac&&!"cryptoDigest".equals(action))throw failure("UNSUPPORTED");
            if(hmac)fields(arguments,"algorithm","key","keySize","data","size","requestId","timeout");else fields(arguments,"algorithm","data","size","requestId","timeout");
            String algorithm=string(arguments.get("algorithm"));if(hmac?!"HMAC-SHA256".equals(algorithm):!Arrays.asList("SHA-384","SHA-512").contains(algorithm))throw failure("UNSUPPORTED");
            String data=string(arguments.get("data")),key=hmac?string(arguments.get("key")):null,id=identifier(arguments.get("requestId"));
            int size=integer(arguments.get("size"),2097152,0),keySize=hmac?integer(arguments.get("keySize"),4096,1):0,timeout=integer(arguments.get("timeout"),120000,1);base64(data,size,2097152);if(hmac)base64(key,keySize,4096);
            synchronized(LOCK){if(disposed)throw failure("CANCELLED");if(clock.milliseconds()>=receivedAt+timeout)throw failure("TIMEOUT");if(owned.containsKey(id))throw failure("INVALID_ARGUMENT");if(PHYSICAL.size()>=4)throw failure("RESOURCE_EXHAUSTED");if(!factory.supports(algorithm))throw failure("UNSUPPORTED");
                job=new Job(id,algorithm,size,keySize,data,key,receivedAt+timeout,callback);owned.put(id,job);PHYSICAL.add(job);}
            final Job accepted=job;try{executor.execute(()->work(accepted));}catch(RuntimeException rejected){finishAdmission(accepted);throw failure("RESOURCE_EXHAUSTED");}
        }catch(TaskFailure error){deliver(callback,BridgeResult.failure(error.code,MESSAGE));}
        catch(OutOfMemoryError error){if(job!=null)finishAdmission(job);deliver(callback,BridgeResult.failure("RESOURCE_EXHAUSTED",MESSAGE));}
        catch(RuntimeException error){if(job!=null)finishAdmission(job);deliver(callback,BridgeResult.failure("SYSTEM_ERROR",MESSAGE));}
    }
    private void finishAdmission(Job job){synchronized(LOCK){job.encoded=null;job.encodedKey=null;job.callback=null;if(owned.get(job.id)==job)owned.remove(job.id);PHYSICAL.remove(job);}}
    private void work(Job job){Map<String,Object> result=null;String code=null;
        try{
            job.check();job.input=TaskPolicy.decodeBase64(job.encoded,2097152);if(job.input.length!=job.size)throw failure("INVALID_ARGUMENT");job.encoded=null;
            if(job.keySize>0){job.key=TaskPolicy.decodeBase64(job.encodedKey,4096);if(job.key.length!=job.keySize)throw failure("INVALID_ARGUMENT");job.encodedKey=null;}
            job.check();job.engine=factory.create(job.algorithm,job.key);job.check();
            for(int offset=0;offset<job.input.length;offset+=16384){job.check();job.engine.update(job.input,offset,Math.min(16384,job.input.length-offset));}
            job.check();job.output=job.engine.finish();job.check();int expected="SHA-384".equals(job.algorithm)?48:"SHA-512".equals(job.algorithm)?64:32;
            if(job.output==null||job.output.length!=expected)throw failure("SYSTEM_ERROR");StringBuilder hex=new StringBuilder(expected*2);for(byte value:job.output){int number=value&255;hex.append("0123456789abcdef".charAt(number>>>4)).append("0123456789abcdef".charAt(number&15));}
            result=new LinkedHashMap<>();result.put("algorithm",job.algorithm);result.put("hash",hex.toString());result.put("size",job.size);result.put("source","android-security");
        }catch(TaskFailure failure){code=failure.code;}catch(OutOfMemoryError failure){code="RESOURCE_EXHAUSTED";}catch(Exception|LinkageError failure){code="SYSTEM_ERROR";}
        finally{
            try{if(job.engine!=null)job.engine.clear();job.engine=null;}catch(Exception|LinkageError|OutOfMemoryError failure){job.unknown=true;code="SYSTEM_ERROR";}
            if(job.input!=null)Arrays.fill(job.input,(byte)0);if(job.key!=null)Arrays.fill(job.key,(byte)0);if(job.output!=null)Arrays.fill(job.output,(byte)0);job.encoded=null;job.encodedKey=null;
            Consumer<Map<String,Object>> callback;
            synchronized(LOCK){if(disposed)code="CANCELLED";else if(job.cancelled!=null)code=job.cancelled;else if(clock.milliseconds()>=job.deadline)code="TIMEOUT";if(job.unknown)code="SYSTEM_ERROR";
                callback=job.callback;job.callback=null;if(!job.unknown){job.input=null;job.key=null;job.output=null;if(owned.get(job.id)==job)owned.remove(job.id);PHYSICAL.remove(job);}}
            deliver(callback,code==null?BridgeResult.success(result):BridgeResult.failure(code,MESSAGE));
        }
    }
    void dispose(){synchronized(LOCK){if(disposed)return;disposed=true;for(Job job:owned.values())if(job.cancelled==null)job.cancelled="CANCELLED";}}
    private static void deliver(Consumer<Map<String,Object>> callback,Map<String,Object> result){if(callback!=null)try{callback.accept(result);}catch(RuntimeException ignored){/* No payload logging or cleanup refund through consumer errors. */}}
}
