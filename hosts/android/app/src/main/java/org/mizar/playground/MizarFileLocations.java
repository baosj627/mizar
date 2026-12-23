package org.mizar.playground;

import android.net.Uri;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import org.json.JSONObject;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Controlled locations, not an arbitrary filesystem or a JSON-envelope byte URL.
 * Resolution borrows the current runtime registry synchronously, reads metadata
 * only, and ends that borrow before replying. Consumers must validate again.
 */
final class MizarFileLocations {
    static final List<String> OPERATIONS = Arrays.asList("getAppDirectories", "resolveManagedFile");
    private static final long LIMIT = 256L * 1024 * 1024;
    interface Files {
        boolean active();
        File acquire(String id);
        void release(String id);
        File directory();
    }
    interface Metadata {
        Info stat(File file) throws Exception;
        String uri(File file);
    }
    static final class Info {
        final long device, inode, size, links;
        final boolean regular, directory;
        Info(long device, long inode, long size, long links, boolean regular, boolean directory) {
            this.device=device;this.inode=inode;this.size=size;this.links=links;this.regular=regular;this.directory=directory;
        }
        boolean same(Info other) { return other!=null && device==other.device && inode==other.inode && size==other.size && links==other.links && regular==other.regular && directory==other.directory; }
    }
    private static final Metadata ANDROID = new Metadata() {
        public Info stat(File file) throws Exception {
            StructStat stat=Os.lstat(file.getPath());
            return new Info(stat.st_dev,stat.st_ino,stat.st_size,stat.st_nlink,OsConstants.S_ISREG(stat.st_mode),OsConstants.S_ISDIR(stat.st_mode));
        }
        public String uri(File file) { return Uri.fromFile(file).toString(); }
    };
    private static final class Failure extends Exception {
        final String code;
        Failure(String code) { this.code=code; }
    }
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    static Map<String,Object> perform(String action, JSONObject args, File appFiles, File cache, Files files) {
        Map<String,Object> input=new LinkedHashMap<>();
        if(args!=null)for(java.util.Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();input.put(key,args.opt(key));}
        return perform(action,input,appFiles,cache,files,ANDROID);
    }
    // Production policy is separately executable with real filesystem metadata;
    // the application adapter above always uses Android lstat, never byte I/O.
    static Map<String,Object> perform(String action, Map<String,Object> args, File appFiles, File cache, Files files, Metadata metadata) {
        String leased=null;Map<String,Object> value=null;String failure=null;
        try {
            if(!handles(action))throw new Failure("UNSUPPORTED");
            if(args==null||args.size()!=1)throw new Failure("INVALID_ARGUMENT");
            if(files==null||!files.active())throw new Failure("CANCELLED");
            if("getAppDirectories".equals(action)) {
                if(!args.containsKey("namespace")||!MizarSandboxFiles.validNamespace(args.get("namespace")))throw new Failure("INVALID_ARGUMENT");
                if(!base(appFiles,metadata)||!base(cache,metadata))throw new Failure("STORAGE_ERROR");
                value=directories();
            } else {
                Object raw=args.get("fileId");
                if(!args.containsKey("fileId")||!identifier(raw))throw new Failure("INVALID_ARGUMENT");
                String id=(String)raw;File file=files.acquire(id);
                if(file==null)throw new Failure("INVALID_ARGUMENT");
                leased=id;File owner=files.directory();
                if(owner==null||!owner.isAbsolute()||owner.getParentFile()==null||!owner.equals(file.getParentFile())||!file.isAbsolute())throw new Failure("MEDIA_ERROR");
                Info parent=metadata.stat(owner),before=metadata.stat(file);
                if(!parent.directory||!before.regular||before.links!=1||before.size<0)throw new Failure("MEDIA_ERROR");
                if(before.size>LIMIT)throw new Failure("RESOURCE_EXHAUSTED");
                String uri=metadata.uri(file);
                if(uri==null||!uri.startsWith("file://"))throw new Failure("MEDIA_ERROR");
                if(!before.same(metadata.stat(file))||!parent.same(metadata.stat(owner)))throw new Failure("MEDIA_ERROR");
                if(!files.active())throw new Failure("CANCELLED");
                value=map("id",id,"path",uri,"size",before.size);
            }
        } catch(Failure error) { failure=error.code; }
        catch(Exception error) { failure="getAppDirectories".equals(action)?"STORAGE_ERROR":"MEDIA_ERROR"; }
        finally {
            if(leased!=null)try{files.release(leased);}catch(RuntimeException error){failure="MEDIA_ERROR";}
        }
        // A failed release is never presented as a successfully resolved file.
        return failure==null?BridgeResult.success(value):BridgeResult.failure(failure,"Controlled application location is unavailable.");
    }
    private static boolean identifier(Object value) {
        if(!(value instanceof String))return false;String id=(String)value;byte[] bytes=id.getBytes(StandardCharsets.UTF_8);
        if(id.isEmpty()||bytes.length>256||!new String(bytes,StandardCharsets.UTF_8).equals(id))return false;
        for(int i=0;i<id.length();i++)if(id.charAt(i)<32||id.charAt(i)==127)return false;
        return true;
    }
    private static boolean base(File file,Metadata metadata)throws Exception { return file!=null&&file.isAbsolute()&&file.getParentFile()!=null&&metadata.stat(file).directory; }
    private static Map<String,Object> directories(){return map("sandbox",map("directory","sandbox","representation","logical-records","scope","namespace","persistent",true,"rootPath",null),"cache",map("directory","cache","representation","managed-files","scope","runtime","persistent",false,"rootPath",null));}
    private static Map<String,Object> map(Object...pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
}
