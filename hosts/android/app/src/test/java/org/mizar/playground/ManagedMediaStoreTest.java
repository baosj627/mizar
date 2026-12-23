package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.util.*;

/** Actual production journal/GC/quota policy with real filesystem and OS locks.
 * The port only exposes fault injection and desktop equivalents of Android Os. */
public final class ManagedMediaStoreTest {
    static final class Disk implements ManagedMediaStore.Fs {
        String unlinkFailure;int replacements;int failReplacement=-1;boolean directorySyncFailure;
        public boolean directory(File f){return Files.isDirectory(f.toPath(),LinkOption.NOFOLLOW_LINKS);}
        public boolean regular(File f){try{return Files.isRegularFile(f.toPath(),LinkOption.NOFOLLOW_LINKS)&&((Number)Files.getAttribute(f.toPath(),"unix:nlink",LinkOption.NOFOLLOW_LINKS)).longValue()==1;}catch(IOException failure){return false;}}
        public void syncFile(File f)throws IOException{try(FileOutputStream output=new FileOutputStream(f,true)){output.getFD().sync();}}
        public void syncDirectory(File f)throws IOException{if(directorySyncFailure)throw new IOException("injected sync");try(FileChannel channel=FileChannel.open(f.toPath(),StandardOpenOption.READ)){channel.force(true);}}
        public void replace(File a,File b)throws IOException{if(++replacements==failReplacement)throw new IOException("injected journal");Files.move(a.toPath(),b.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}
        public boolean delete(File f)throws IOException{if(f.getName().equals(unlinkFailure))return false;return Files.deleteIfExists(f.toPath())||!Files.exists(f.toPath(),LinkOption.NOFOLLOW_LINKS);}
        public Closeable lock(File f)throws IOException{
            FileChannel channel=FileChannel.open(f.toPath(),StandardOpenOption.CREATE,StandardOpenOption.WRITE);
            try{FileLock lock=channel.tryLock();if(lock==null){channel.close();return null;}return ()->{try{lock.release();}finally{channel.close();}};}
            catch(OverlappingFileLockException held){channel.close();throw new IOException("locked");}
        }
    }
    static File cache()throws IOException{return Files.createTempDirectory("mizar-managed-test-").toRealPath().toFile();}
    static String id(){return UUID.randomUUID().toString();}
    static File file(ManagedMediaStore.Owner o,String id,String ext,int size)throws IOException{
        File f=new File(o.directory(),"mizar-transfer-"+id+"."+ext);try(FileOutputStream output=new FileOutputStream(f)){output.write(new byte[size]);}return f;
    }
    @Test public void globalBudgetIncludesEveryLiveContextAndReleasesOnlyItsOwn()throws Exception{
        Disk fs=new Disk();ManagedMediaStore store=new ManagedMediaStore(cache(),fs);ManagedMediaStore.Owner a=store.owner(),b=store.owner();String one=id(),two=id();
        assertTrue(a.reserve(one,200L*1024*1024));assertFalse(b.reserve(two,60L*1024*1024));assertTrue(b.reserve(two,50L*1024*1024));
        File aa=file(a,one,"bin",3),bb=file(b,two,"bin",5);assertTrue(a.commit(one,aa));assertTrue(b.commit(two,bb));
        assertTrue(a.release(one));assertFalse(aa.exists());assertTrue(bb.exists());assertArrayEquals(new long[]{5,1},store.usage());store.closeProcess();
    }
    @Test public void streamingDownloadsExceedLegacyQuotaWithoutRelaxingOtherResources()throws Exception{
        ManagedMediaStore store=new ManagedMediaStore(cache(),new Disk());
        try{
            ManagedMediaStore.Owner owner=store.owner();String download=id(),image=id(),extra=id();long size=300L*1024*1024;
            assertTrue(owner.reserveStreaming(download,size));assertFalse(owner.reserve(download,size));
            File payload=new File(owner.directory(),"mizar-transfer-"+download+".bin");try(RandomAccessFile file=new RandomAccessFile(payload,"rw")){file.setLength(size);}
            assertTrue(owner.commit(download,payload));assertArrayEquals(new long[]{size,1},store.usage());
            assertTrue(owner.reserve(image,ManagedMediaStore.MAX_BYTES));assertFalse(owner.reserve(extra,1));
            assertFalse(owner.reserve(extra,ManagedMediaStore.MAX_BYTES+1));assertFalse(owner.reserveStreaming(extra,-1));assertFalse(owner.reserveStreaming(extra,ManagedMediaStore.MAX_SAFE_BYTES+1));
            assertTrue(owner.release(download));assertFalse(payload.exists());assertArrayEquals(new long[]{ManagedMediaStore.MAX_BYTES,1},store.usage());
        }finally{store.closeProcess();}
    }
    @Test public void streamingJournalSurvivesCrashCleanupAndRetainsResourceCountLimit()throws Exception{
        File cache=cache();ManagedMediaStore first=new ManagedMediaStore(cache,new Disk());ManagedMediaStore.Owner owner=first.owner();String download=id();
        assertTrue(owner.reserveStreaming(download,300L*1024*1024));File partial=file(owner,download,"part",7);
        for(int i=1;i<ManagedMediaStore.MAX_RESOURCES;i++)assertTrue(owner.reserveStreaming(id(),0));
        assertFalse(owner.reserveStreaming(id(),0));first.closeProcess();
        ManagedMediaStore next=new ManagedMediaStore(cache,new Disk());
        try{assertFalse(partial.exists());assertFalse(owner.directory().exists());assertArrayEquals(new long[]{0,0},next.usage());}
        finally{next.closeProcess();}
    }
    @Test public void realExclusiveOsLockPreventsConcurrentProcessStore()throws Exception{
        File cache=cache();ManagedMediaStore store=new ManagedMediaStore(cache,new Disk());
        try{new ManagedMediaStore(cache,new Disk());fail("second lock acquired");}catch(IOException expected){}
        // Gradle workers use isolated classloaders, not the command-line class
        // path. Include the actual compiled production/test origins explicitly.
        String cp=System.getProperty("java.class.path")+File.pathSeparator+new File(getClass().getProtectionDomain().getCodeSource().getLocation().toURI()).getPath()+File.pathSeparator+new File(ManagedMediaStore.class.getProtectionDomain().getCodeSource().getLocation().toURI()).getPath();
        Process process=new ProcessBuilder(new File(System.getProperty("java.home"),"bin/java").getPath(),"-cp",cp,getClass().getName(),cache.getPath()).redirectErrorStream(true).start();
        assertEquals(0,process.waitFor());store.closeProcess();
    }
    public static void main(String[] args)throws Exception{try{new ManagedMediaStore(new File(args[0]),new Disk());System.exit(2);}catch(IOException held){System.exit(0);}}
    @Test public void restartSweepsPriorMarkedOwnerButNotApkOtaSandboxOrLegacy()throws Exception{
        File cache=cache();Disk fs=new Disk();ManagedMediaStore first=new ManagedMediaStore(cache,fs);ManagedMediaStore.Owner old=first.owner();String resource=id();assertTrue(old.reserve(resource,50));File payload=file(old,resource,"part",11);
        File apk=new File(cache,"mizar-apk-staging"),ota=new File(cache,"mizar-bundles"),sandbox=new File(cache,"mizar-sandbox-v1");assertTrue(apk.mkdir());assertTrue(ota.mkdir());assertTrue(sandbox.mkdir());
        String legacyId=id();File legacy=new File(cache,"mizar-camera-"+legacyId+".jpg");try(FileOutputStream output=new FileOutputStream(legacy)){output.write(4);}first.closeProcess();
        ManagedMediaStore next=new ManagedMediaStore(cache,new Disk());assertFalse(payload.exists());assertFalse(old.directory().exists());assertTrue(legacy.exists());assertTrue(apk.isDirectory());assertTrue(ota.isDirectory());assertTrue(sandbox.isDirectory());assertArrayEquals(new long[]{1,1},next.usage());next.closeProcess();
    }
    @Test public void failedStaleUnlinkRetainsMaxReservationAndRealPartialSum()throws Exception{
        File cache=cache();Disk fs=new Disk();ManagedMediaStore first=new ManagedMediaStore(cache,fs);ManagedMediaStore.Owner old=first.owner();String resource=id();assertTrue(old.reserve(resource,100));File partial=file(old,resource,"part",80);file(old,resource,"bin",80);first.closeProcess();
        Disk fault=new Disk();fault.unlinkFailure=partial.getName();ManagedMediaStore next=new ManagedMediaStore(cache,fault);assertTrue(partial.exists());assertArrayEquals(new long[]{100,1},next.usage());assertTrue(next.owner().reserve(id(),ManagedMediaStore.MAX_BYTES-100));next.closeProcess();
    }
    @Test public void actualPartAndFinalBytesAreCountedTogetherWithoutDoubleResource()throws Exception{
        ManagedMediaStore store=new ManagedMediaStore(cache(),new Disk());ManagedMediaStore.Owner owner=store.owner();String resource=id();assertTrue(owner.reserve(resource,10));file(owner,resource,"part",7);file(owner,resource,"bin",8);assertArrayEquals(new long[]{15,1},store.usage());assertTrue(owner.release(resource));assertArrayEquals(new long[]{0,0},store.usage());store.closeProcess();
    }
    @Test public void unlinkFailureAndPostUnlinkJournalFailureBothKeepBudgetUntilRetry()throws Exception{
        Disk fs=new Disk();ManagedMediaStore store=new ManagedMediaStore(cache(),fs);ManagedMediaStore.Owner owner=store.owner();String resource=id();assertTrue(owner.reserve(resource,100));File f=file(owner,resource,"bin",7);assertTrue(owner.commit(resource,f));
        fs.unlinkFailure=f.getName();assertFalse(owner.release(resource));assertArrayEquals(new long[]{7,1},store.usage());assertTrue(f.exists());
        fs.unlinkFailure=null;fs.failReplacement=fs.replacements+2;assertFalse(owner.release(resource));assertFalse(f.exists());assertArrayEquals(new long[]{7,1},store.usage());
        fs.failReplacement=-1;assertTrue(owner.release(resource));assertArrayEquals(new long[]{0,0},store.usage());store.closeProcess();
    }
    @Test public void reserveMustDurablyJournalBeforeCallerMayWriteAndCommitMustSync()throws Exception{
        Disk fs=new Disk();ManagedMediaStore store=new ManagedMediaStore(cache(),fs);ManagedMediaStore.Owner owner=store.owner();String resource=id();fs.failReplacement=fs.replacements+1;assertFalse(owner.reserve(resource,20));assertArrayEquals(new long[]{0,0},store.usage());
        fs.failReplacement=-1;assertTrue(owner.reserve(resource,20));File f=file(owner,resource,"bin",5);fs.failReplacement=fs.replacements+1;assertFalse(owner.commit(resource,f));assertArrayEquals(new long[]{20,1},store.usage());fs.failReplacement=-1;assertTrue(owner.commit(resource,f));assertArrayEquals(new long[]{5,1},store.usage());store.closeProcess();
    }
    @Test public void ownerAndResourceIdentityRejectCrossContextPathAndTraversal()throws Exception{
        ManagedMediaStore store=new ManagedMediaStore(cache(),new Disk());ManagedMediaStore.Owner a=store.owner(),b=store.owner();String resource=id();assertTrue(a.reserve(resource,20));assertTrue(b.reserve(resource,20));File other=file(b,resource,"bin",2);assertFalse(a.commit(resource,other));assertFalse(a.safeFile(resource,other));assertFalse(a.reserve("../escape",1));assertFalse(a.reserve(id(),-1));assertFalse(a.reserve(id(),ManagedMediaStore.MAX_BYTES+1));store.closeProcess();
    }
    @Test public void symlinkAndHardlinkPayloadAreNeverRegisteredOrSwept()throws Exception{
        File cache=cache();ManagedMediaStore store=new ManagedMediaStore(cache,new Disk());ManagedMediaStore.Owner owner=store.owner();String resource=id();assertTrue(owner.reserve(resource,20));File outside=new File(cache,"outside.txt");try(FileOutputStream output=new FileOutputStream(outside)){output.write(3);}
        File payload=new File(owner.directory(),"mizar-camera-"+resource+".jpg");Files.createSymbolicLink(payload.toPath(),outside.toPath());assertFalse(owner.commit(resource,payload));assertFalse(owner.release(resource));store.closeProcess();try{new ManagedMediaStore(cache,new Disk());fail("unsafe link swept");}catch(IOException expected){}assertTrue(outside.exists());assertTrue(Files.isSymbolicLink(payload.toPath()));
        Files.delete(payload.toPath());ManagedMediaStore next=new ManagedMediaStore(cache,new Disk());ManagedMediaStore.Owner o=next.owner();String hard=id();assertTrue(o.reserve(hard,20));File h=new File(o.directory(),"mizar-camera-"+hard+".jpg");Files.createLink(h.toPath(),outside.toPath());assertFalse(o.commit(hard,h));assertFalse(o.release(hard));next.closeProcess();
    }
    @Test public void corruptedMarkerAndUnknownRootDirectoryFailClosedWithoutDeletion()throws Exception{
        File cache=cache();ManagedMediaStore store=new ManagedMediaStore(cache,new Disk());ManagedMediaStore.Owner owner=store.owner();File payload=file(owner,id(),"part",3);store.closeProcess();try(FileOutputStream output=new FileOutputStream(new File(owner.directory(),".owner-v1"))){output.write("not-owner".getBytes());}
        try{new ManagedMediaStore(cache,new Disk());fail("corrupt marker accepted");}catch(IOException expected){}assertTrue(payload.exists());
    }
    @Test public void cleanupReceiptSurvivesMetadataUnlinkAndDirectoryDeleteFailure()throws Exception{
        File cache=cache();ManagedMediaStore first=new ManagedMediaStore(cache,new Disk());ManagedMediaStore.Owner old=first.owner();assertTrue(old.reserve(id(),10));first.closeProcess();Disk fault=new Disk();fault.unlinkFailure=old.directory().getName();ManagedMediaStore second=new ManagedMediaStore(cache,fault);
        File receipt=new File(old.directory().getParentFile(),".retired-"+old.id);assertTrue(receipt.exists());assertFalse(new File(old.directory(),".owner-v1").exists());second.closeProcess();ManagedMediaStore third=new ManagedMediaStore(cache,new Disk());assertFalse(old.directory().exists());assertFalse(receipt.exists());assertArrayEquals(new long[]{0,0},third.usage());third.closeProcess();
    }
    @Test public void countQuotaIsProcessWideAndNoWeakOwnerCollectionReleasesIt()throws Exception{
        ManagedMediaStore store=new ManagedMediaStore(cache(),new Disk());ManagedMediaStore.Owner a=store.owner(),b=store.owner();for(int i=0;i<128;i++)assertTrue((i%2==0?a:b).reserve(id(),0));assertFalse(store.owner().reserve(id(),0));assertArrayEquals(new long[]{0,128},store.usage());store.closeProcess();
    }
}
