package org.mizar.playground;

import java.io.File;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.LinkedHashMap;
import java.util.Map;

/** Executes production locator policy against actual JVM filesystem metadata.
 * Android OS metadata itself is SDK-compiled, not claimed as a device run.
 */
public final class MizarFileLocationsTests {
    private static void check(boolean ok){if(!ok)throw new AssertionError("File location policy failed");}
    private static Map<String,Object> arg(String key,Object value){Map<String,Object> result=new LinkedHashMap<>();result.put(key,value);return result;}
    private static String code(Map<String,Object> receipt){return receipt.get("error") instanceof Map?(String)((Map<?,?>)receipt.get("error")).get("code"):null;}
    private static final class Owner implements MizarFileLocations.Files {
        File root,source;boolean alive=true,releaseFailure=false;int borrowed,released;
        public boolean active(){return alive;}
        public File acquire(String id){if(!"owned".equals(id)||source==null)return null;borrowed++;return source;}
        public void release(String id){borrowed--;released++;if(releaseFailure)throw new IllegalStateException("private diagnostic");}
        public File directory(){return root;}
    }
    private static class Metadata implements MizarFileLocations.Metadata {
        public MizarFileLocations.Info stat(File file)throws Exception{
            BasicFileAttributes info=Files.readAttributes(file.toPath(),BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
            Map<String,Object> unix=Files.readAttributes(file.toPath(),"unix:dev,ino,nlink",LinkOption.NOFOLLOW_LINKS);
            return new MizarFileLocations.Info(((Number)unix.get("dev")).longValue(),((Number)unix.get("ino")).longValue(),info.size(),((Number)unix.get("nlink")).longValue(),info.isRegularFile(),info.isDirectory());
        }
        public String uri(File file){return file.toURI().toASCIIString().replaceFirst("^file:/","file:///");}
    }
    public static void main(String[] ignored)throws Exception{
        Path temp=Files.createTempDirectory("mizar-locations-java-");try{
            File data=Files.createDirectory(temp.resolve("files")).toFile(),cache=Files.createDirectory(temp.resolve("cache")).toFile();Owner owner=new Owner();owner.root=Files.createDirectory(temp.resolve("owned")).toFile();owner.source=owner.root.toPath().resolve("source.bin").toFile();Files.write(owner.source.toPath(),new byte[]{1,2,3});Metadata fs=new Metadata();
            Map<String,Object> directories=MizarFileLocations.perform("getAppDirectories",arg("namespace","mizar:test:development:"),data,cache,owner,fs);check(code(directories)==null);Map<?,?> described=(Map<?,?>)directories.get("data");check(((Map<?,?>)described.get("sandbox")).get("rootPath")==null);check(((Map<?,?>)described.get("cache")).get("rootPath")==null);check(data.list().length==0&&cache.list().length==0&&owner.borrowed==0);
            check(code(MizarFileLocations.perform("getAppDirectories",arg("namespace","invalid\n"),data,cache,owner,fs)).equals("INVALID_ARGUMENT"));Map<String,Object> extra=arg("namespace","ok");extra.put("rootPath",temp.toString());check(code(MizarFileLocations.perform("getAppDirectories",extra,data,cache,owner,fs)).equals("INVALID_ARGUMENT"));
            Map<String,Object> resolved=MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs);check(code(resolved)==null);Map<?,?> file=(Map<?,?>)resolved.get("data");check(file.size()==3&&file.get("id").equals("owned")&&((Number)file.get("size")).longValue()==3&&((String)file.get("path")).startsWith("file://"));check(owner.borrowed==0&&owner.released==1);
            check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","foreign"),data,cache,owner,fs)).equals("INVALID_ARGUMENT"));check(owner.released==1);
            File old=owner.source;owner.source=Files.write(temp.resolve("outside"),new byte[]{4}).toFile();check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("MEDIA_ERROR"));owner.source=old;check(owner.borrowed==0);
            Path link=owner.root.toPath().resolve("link");Files.createSymbolicLink(link,old.toPath());owner.source=link.toFile();check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("MEDIA_ERROR"));Files.delete(link);owner.source=old;
            Path hard=owner.root.toPath().resolve("hard");Files.createLink(hard,old.toPath());check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("MEDIA_ERROR"));Files.delete(hard);
            File large=owner.root.toPath().resolve("large").toFile();try(RandomAccessFile sparse=new RandomAccessFile(large,"rw")){sparse.setLength(256L*1024*1024+1);}owner.source=large;check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("RESOURCE_EXHAUSTED"));owner.source=old;
            Metadata changing=new Metadata(){int calls;public MizarFileLocations.Info stat(File value)throws Exception{if(value.equals(old)&&++calls==2){Files.move(old.toPath(),owner.root.toPath().resolve("original"));Files.write(old.toPath(),new byte[]{9,9,9});}return super.stat(value);}};check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,changing)).equals("MEDIA_ERROR"));check(owner.borrowed==0&&Files.readAllBytes(owner.root.toPath().resolve("original"))[0]==1);
            owner.releaseFailure=true;check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("MEDIA_ERROR"));check(owner.borrowed==0);owner.releaseFailure=false;owner.alive=false;int previous=owner.released;check(code(MizarFileLocations.perform("resolveManagedFile",arg("fileId","owned"),data,cache,owner,fs)).equals("CANCELLED"));check(owner.released==previous);
            System.out.println("File locations: 10 groups passed; production Java policy with actual filesystem, not Android device proof");
        }finally{try(java.util.stream.Stream<Path> stream=Files.walk(temp)){for(Path entry:(Iterable<Path>)stream.sorted(java.util.Comparator.reverseOrder())::iterator)Files.delete(entry);}}
    }
}
