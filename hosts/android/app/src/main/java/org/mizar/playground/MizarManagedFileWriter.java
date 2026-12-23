package org.mizar.playground;
import java.io.*;
import java.util.*;
import org.mizar.tasks.TaskPolicy;
import org.mizar.tasks.TaskFailure;

/** Bounded bytes -> existing managed-media owner, never a second file store. */
final class MizarManagedFileWriter {
    static final int MAX_BYTES=2097152;
    private static final Set<Job> PHYSICAL=new HashSet<>();
    interface Files {
        boolean active();File directory();boolean reserve(String id,long bytes);boolean commit(String id,File file);
        void discard(String id,File file);OutputStream openExclusive(File file)throws Exception;String uri(File file);
    }
    static byte[] decode(Map<String,Object> args)throws TaskFailure{
        if(args==null||args.size()!=2||!args.containsKey("data")||!args.containsKey("encoding")||!"base64".equals(args.get("encoding"))||!(args.get("data") instanceof String))throw TaskFailure.invalid();
        return TaskPolicy.decodeBase64((String)args.get("data"),MAX_BYTES);
    }
    private static final class Job {
        final Files files;final File directory,output;final String id;
        OutputStream stream;boolean reserved,closeTaken,unknown;
        Job(Files files,File directory){this.files=files;this.directory=directory;id=UUID.randomUUID().toString();output=new File(directory,"mizar-document-"+id+".bin");}
        void closeOnce(){
            if(stream==null||closeTaken)return;
            closeTaken=true;
            try{stream.close();stream=null;}catch(Exception failure){unknown=true;}
        }
    }
    private static boolean acquire(Job job){synchronized(PHYSICAL){int same=0;for(Job existing:PHYSICAL)if(existing.directory.equals(job.directory))same++;if(same>=4||PHYSICAL.size()>=32)return false;return PHYSICAL.add(job);}}
    private static void release(Job job){synchronized(PHYSICAL){PHYSICAL.remove(job);}}
    static Map<String,Object> write(byte[] bytes,Files files)throws Failure{
        Job job=null;boolean success=false;
        try{
            if(bytes==null||bytes.length>MAX_BYTES)throw new Failure("INVALID_ARGUMENT");if(!files.active())throw new Failure("CANCELLED");
            File directory=files.directory();if(directory==null)throw new Failure("MEDIA_ERROR");job=new Job(files,directory);if(!acquire(job)){job=null;throw new Failure("RESOURCE_EXHAUSTED");}
            if(!files.reserve(job.id,bytes.length))throw new Failure(files.active()?"RESOURCE_EXHAUSTED":"CANCELLED");job.reserved=true;
            job.stream=files.openExclusive(job.output);if(job.stream==null)throw new Failure("MEDIA_ERROR");int offset=0;
            while(offset<bytes.length){if(!files.active())throw new Failure("CANCELLED");int count=Math.min(65536,bytes.length-offset);job.stream.write(bytes,offset,count);offset+=count;}job.stream.flush();
            job.closeOnce();if(job.unknown)throw new Failure("MEDIA_ERROR",true);
            if(!files.active())throw new Failure("CANCELLED");if(!job.output.isFile()||job.output.length()!=bytes.length||!files.commit(job.id,job.output))throw new Failure(files.active()?"MEDIA_ERROR":"CANCELLED");
            if(!files.active())throw new Failure("CANCELLED");Map<String,Object> result=new LinkedHashMap<>();result.put("id",job.id);result.put("path",files.uri(job.output));result.put("size",bytes.length);success=true;return result;
        }catch(Failure error){throw error;}catch(Exception error){throw new Failure(files.active()?"MEDIA_ERROR":"CANCELLED");}
        finally{
            Arrays.fill(bytes==null?new byte[0]:bytes,(byte)0);
            if(job!=null){
                job.closeOnce();
                // close can have physically applied before throwing. Retain the
                // exact stream/owner/reservation and do not unlink or retry it.
                if(!job.unknown&&job.reserved&&!success)try{files.discard(job.id,job.output);}catch(RuntimeException cleanup){job.unknown=true;}
                if(job.unknown)throw new Failure("MEDIA_ERROR",true);
                release(job);
            }
        }
    }
    static final class Failure extends Exception{final String code;final boolean physicalPending;Failure(String code){this(code,false);}Failure(String code,boolean physicalPending){super("Managed file bytes could not be retained.");this.code=code;this.physicalPending=physicalPending;}}
}
