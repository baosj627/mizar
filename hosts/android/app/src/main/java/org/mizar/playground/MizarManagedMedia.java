package org.mizar.playground;

import android.system.Os;
import android.system.OsConstants;
import java.io.*;
import java.nio.channels.*;
import java.util.*;

/** API 23-safe lstat/O_NOFOLLOW and process-held FileChannel lock adapter. */
final class MizarManagedMedia {
    private static final Map<String,ManagedMediaStore> STORES=new HashMap<>();
    static synchronized ManagedMediaStore.Owner owner(File cache)throws IOException{
        String key=cache.getCanonicalPath();ManagedMediaStore store=STORES.get(key);
        if(store==null){store=new ManagedMediaStore(cache,new AndroidFs());STORES.put(key,store);}return store.owner();
    }
    static synchronized ManagedMediaStore checkpointStore(File cache)throws IOException{String key=cache.getCanonicalPath();ManagedMediaStore store=STORES.get(key);if(store==null){store=new ManagedMediaStore(cache,new AndroidFs());STORES.put(key,store);}return store;}
    private static final class AndroidFs implements ManagedMediaStore.Fs {
        public boolean supportsIdentity(){return true;}
        public String[] identity(File file)throws IOException{try{android.system.StructStat info=Os.lstat(file.getPath());if(!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<0)throw new IOException("Unsafe checkpoint file");return new String[]{ManagedMediaStore.unsignedDecimal(info.st_ino),ManagedMediaStore.unsignedDecimal(info.st_dev)};}catch(Exception error){throw new IOException("Checkpoint identity unavailable");}}
        public boolean directory(File file){try{return OsConstants.S_ISDIR(Os.lstat(file.getPath()).st_mode);}catch(Exception failure){return false;}}
        public boolean regular(File file){try{android.system.StructStat stat=Os.lstat(file.getPath());return OsConstants.S_ISREG(stat.st_mode)&&stat.st_nlink==1;}catch(Exception failure){return false;}}
        public void syncFile(File file)throws IOException{try{FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{Os.fsync(fd);}finally{Os.close(fd);}}catch(Exception error){throw new IOException("Media file sync failed");}}
        public void syncDirectory(File file)throws IOException{try{FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{if(!OsConstants.S_ISDIR(Os.fstat(fd).st_mode))throw new IOException("Not a directory");Os.fsync(fd);}finally{Os.close(fd);}}catch(Exception error){throw new IOException("Media directory sync failed");}}
        public void replace(File from,File to)throws IOException{try{Os.rename(from.getPath(),to.getPath());}catch(Exception error){throw new IOException("Media journal replace failed");}}
        public boolean delete(File file)throws IOException{return file.delete()||!file.exists();}
        public Closeable lock(File file)throws IOException{
            FileOutputStream stream=null;try{
                FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_RDWR|OsConstants.O_CREAT|OsConstants.O_NOFOLLOW,0600);stream=new FileOutputStream(fd);
                final FileOutputStream held=stream;final FileLock lock=stream.getChannel().tryLock();
                if(lock==null){held.close();return null;}return ()->{try{lock.release();}finally{held.close();}};
            }catch(Exception failure){if(stream!=null)stream.close();throw new IOException("Media process lock unavailable");}
        }
    }
}
