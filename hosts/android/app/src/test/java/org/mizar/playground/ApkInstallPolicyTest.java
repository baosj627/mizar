package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;
import java.io.*;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;

/** Real production signer, staging stream and physical-lifetime helpers; no fake install completion. */
public class ApkInstallPolicyTest {
    /** 仅模拟桌面文件系统端口；路径策略仍执行真实生产代码。 */
    private static ApkInstallStaging.Kind desktopKind(File file) throws IOException {
        try {
            BasicFileAttributes attributes=Files.readAttributes(file.toPath(),BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
            if(attributes.isSymbolicLink() || attributes.isOther())return ApkInstallStaging.Kind.OTHER;
            if(attributes.isDirectory())return ApkInstallStaging.Kind.DIRECTORY;
            if(attributes.isRegularFile())return ApkInstallStaging.Kind.REGULAR;
            return ApkInstallStaging.Kind.OTHER;
        } catch(NoSuchFileException missing) {
            return ApkInstallStaging.Kind.MISSING;
        }
    }
    private static ApkInstallStaging staging(File directory) throws IOException {
        return new ApkInstallStaging(directory,ApkInstallPolicyTest::desktopKind);
    }
    private interface IoAction { void run() throws Exception; }
    private static void rejectsIo(IoAction action) throws Exception {
        try { action.run();fail("应拒绝不安全或不可读的暂存路径"); } catch(IOException expected) {}
    }
    private static void rejectsOwnership(ApkInstallStaging store,File file) throws Exception {
        try { assertFalse(store.owned(file)); } catch(IOException expected) {}
    }
    private static final String A="a".repeat(64),B="b".repeat(64),C="c".repeat(64),D="d".repeat(64);
    private static ApkInstallPolicy.Identity one(long version,String... history)throws Exception {
        return new ApkInstallPolicy.Identity("test.actual.package",null,version,List.of(history[history.length-1]),List.of(history),false);
    }
    private static ApkInstallPolicy.Identity many(long version,String... certs)throws Exception {
        return new ApkInstallPolicy.Identity("test.actual.package",null,version,List.of(certs),List.of(),true);
    }
    private static void rejected(ApkInstallPolicy.Identity current,ApkInstallPolicy.Identity candidate)throws Exception {
        try{ApkInstallPolicy.validate(current,candidate);fail();}catch(ApkInstallPolicy.Failure error){assertEquals("INVALID_ARGUMENT",error.code);}
    }
    private static Map<String,Object> args(){return new HashMap<>(Map.of("requestId","r-1","fileId","owned-1","timeout",30000));}
    private static void invalid(String action,Map<String,Object> args)throws Exception {
        try{ApkInstallPolicy.arguments(action,args);fail();}catch(ApkInstallPolicy.Failure error){assertEquals("INVALID_ARGUMENT",error.code);}
    }
    @Test public void packageAndMonotonicInstalledVersionAreActualRequiredFacts()throws Exception {
        assertEquals("exact",ApkInstallPolicy.validate(one(1,A),one(2,A)));
        rejected(one(2,A),one(2,A));rejected(one(2,A),one(1,A));
        rejected(one(1,A),new ApkInstallPolicy.Identity("test.other.package","1",2,List.of(A),List.of(A),false));
        assertEquals("9223372036854775807",ApkInstallPolicy.result(one(Long.MAX_VALUE,A),1,A,"exact").get("versionCode"));
        assertNull(ApkInstallPolicy.result(one(2,A),1,A,"exact").get("versionName"));
    }
    @Test public void multipleSignersMustMatchAsAnEntireSetNeverOnlyIntersect()throws Exception {
        assertEquals("exact",ApkInstallPolicy.validate(many(1,A,B),many(2,B,A)));
        rejected(many(1,A,B),many(2,A,C));rejected(many(1,A,B),one(2,A));rejected(one(1,A),many(2,A,B));
    }
    @Test public void singleSignerOnlyAcceptsVerifiedChronologicalForwardExtension()throws Exception {
        assertEquals("forward-lineage",ApkInstallPolicy.validate(one(1,A),one(2,A,B)));
        assertEquals("forward-lineage",ApkInstallPolicy.validate(one(1,A,B),one(2,A,B,C)));
        rejected(one(1,A,B),one(2,A));rejected(one(1,A,B),one(2,A,C));
        rejected(one(1,A,B),one(2,D,B,C));rejected(one(1,A,B),one(2,B,C));
    }
    @Test public void malformedOrMissingSignerSnapshotsCannotBeAssumedTrusted()throws Exception {
        for(List<String> history:List.of(List.<String>of(),List.of(A,C),List.of(A,A))) {
            try{new ApkInstallPolicy.Identity("p",null,1,List.of(A),history,false);fail();}catch(ApkInstallPolicy.Failure expected){}
        }
        try{new ApkInstallPolicy.Identity("p",null,1,List.of(A,A),List.of(),true);fail();}catch(ApkInstallPolicy.Failure expected){}
        try{new ApkInstallPolicy.Identity("p",null,1,List.of("not-certificate"),List.of("not-certificate"),false);fail();}catch(ApkInstallPolicy.Failure expected){}
    }
    @Test public void onlyStrictBoundedOwnedHandleInputsReachTheWorker()throws Exception {
        assertEquals("owned-1",ApkInstallPolicy.arguments("verifyAppPackage",args()).fileId);
        Map<String,Object> values=args();values.put("path","/private/example.apk");invalid("installAppPackage",values);
        values=args();values.put("fileId","../package.apk");invalid("verifyAppPackage",values);
        for(Object timeout:Arrays.asList("30000",null,0,600001,1.5,Double.NaN,Double.POSITIVE_INFINITY)){values=args();values.put("timeout",timeout);invalid("verifyAppPackage",values);}
        values=args();values.remove("timeout");invalid("verifyAppPackage",values);
        values=args();values.put("sha256",null);invalid("verifyAppPackage",values);
        values=args();values.put("sha256",A.toUpperCase(Locale.US));assertEquals(A,ApkInstallPolicy.arguments("installAppPackage",values).sha256);
        invalid("getAppInstallCapabilities",Map.of("requestId","r"));invalid("openAppInstallSettings",Map.of("install",true));
        assertNull(ApkInstallPolicy.arguments("cancelAppInstall",Map.of("requestId","r")).fileId);
    }
    @Test public void zeroNegativeAndOversizedApksAreNeverCopied()throws Exception {
        for(long bytes:new long[]{0,-1,ApkInstallPolicy.MAX_BYTES+1}){try{ApkInstallPolicy.size(bytes);fail();}catch(ApkInstallPolicy.Failure expected){}}
        ApkInstallPolicy.size(ApkInstallPolicy.MAX_BYTES);
    }
    @Test public void cancellationWhileCopyingDoesNotEndThePhysicalLease() {
        ApkInstallLease slot=new ApkInstallLease();ApkInstallLease.Work work=new ApkInstallLease.Work();assertTrue(slot.acquire(work));work.cancel();
        assertFalse(work.canCleanup());assertFalse(work.settled());assertFalse(slot.finish(work,work.settled()));assertFalse(slot.acquire(new Object()));
        work.ioFinished();assertFalse(work.handoff());work.cleanupFinished(false);assertFalse(slot.finish(work,work.settled()));
        work.cleanupFinished(true);assertTrue(slot.finish(work,work.settled()));assertTrue(slot.acquire(new Object()));
    }
    @Test public void handedOffIsNotInstalledAndLogicalDisposeCannotDeleteAnOsRead() {
        ApkInstallLease slot=new ApkInstallLease();ApkInstallLease.Work work=new ApkInstallLease.Work();slot.acquire(work);work.ioFinished();assertTrue(work.handoff());work.cancel();
        assertTrue(work.handedOff());assertFalse(work.canCleanup());assertFalse(slot.finish(work,work.settled()));assertFalse(slot.acquire(new Object()));
        work.osFinished();assertTrue(work.canCleanup());work.cleanupFinished(false);assertFalse(slot.finish(work,work.settled()));
        work.cleanupFinished(true);assertTrue(slot.finish(work,work.settled()));
    }
    @Test public void actualStagingStreamHashesAndFreezesTheExactPrivateCopy()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);
        byte[] bytes=new byte[130000];new Random(42).nextBytes(bytes);File file=store.create(bytes.length);
        String hash=store.copy(file,new ByteArrayInputStream(bytes),bytes.length,()->{});
        assertArrayEquals(bytes,Files.readAllBytes(file.toPath()));
        StringBuilder expected=new StringBuilder();for(byte value:MessageDigest.getInstance("SHA-256").digest(bytes))expected.append(String.format(Locale.US,"%02x",value&255));
        assertEquals(expected.toString(),hash);assertTrue(store.owned(file));assertTrue(store.discard(file));assertFalse(file.exists());
    }
    @Test public void actualStreamCancellationAndChangingLengthKeepPartialUntilExplicitCleanup()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);
        byte[] bytes=new byte[130000];File file=store.create(bytes.length);int[] checks={0};
        try{store.copy(file,new ByteArrayInputStream(bytes),bytes.length,()->{if(++checks[0]==2)throw new ApkInstallPolicy.Failure("CANCELLED","cancel");});fail();}catch(ApkInstallPolicy.Failure error){assertEquals("CANCELLED",error.code);}
        assertEquals(65536,file.length());assertTrue(file.exists());assertTrue(store.discard(file));
        file=store.create(5);try{store.copy(file,new ByteArrayInputStream(new byte[6]),5,()->{});fail();}catch(ApkInstallPolicy.Failure expected){}assertTrue(store.discard(file));
        file=store.create(5);try{store.copy(file,new ByteArrayInputStream(new byte[4]),5,()->{});fail();}catch(ApkInstallPolicy.Failure expected){}assertTrue(store.discard(file));
    }
    @Test public void actualReservationsAndSurvivingFilesBothCountAgainstStagingQuota()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);File held=store.create(ApkInstallPolicy.MAX_BYTES);
        try{store.create(1);fail();}catch(ApkInstallPolicy.Failure error){assertEquals("RESOURCE_EXHAUSTED",error.code);}assertTrue(store.discard(held));
        File one=store.create(1);store.copy(one,new ByteArrayInputStream(new byte[1]),1,()->{});File two=store.create(1);store.copy(two,new ByteArrayInputStream(new byte[1]),1,()->{});
        ApkInstallStaging restarted=staging(directory);try{restarted.create(1);fail();}catch(ApkInstallPolicy.Failure expected){}
        assertTrue(restarted.discard(one));assertTrue(restarted.discard(two));
    }
    @Test public void aFailedPhysicalDeleteKeepsTheReservationRatherThanFalseAcknowledgement()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);File held=store.create(ApkInstallPolicy.MAX_BYTES);
        File refused=new File(held.getAbsolutePath()){@Override public boolean delete(){return false;}};
        assertFalse(store.discard(refused));try{store.create(1);fail();}catch(ApkInstallPolicy.Failure expected){}assertTrue(store.discard(held));
    }
    @Test public void arbitraryFilesCannotEnterTheDedicatedProviderTree()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);
        assertFalse(store.owned(new File(directory,"arbitrary.apk")));assertFalse(store.discard(new File(directory,"arbitrary.apk")));
    }
    @Test public void symlinkRootsCannotEnterTheDedicatedProviderTree()throws Exception {
        File elsewhere=Files.createTempDirectory("mizar-apk-other-").toFile();File linked=Files.createTempDirectory("mizar-apk-link-").toFile();TestFileSystem.createSymbolicLink(new File(linked,"mizar-apk-staging").toPath(),elsewhere.toPath());
        try{staging(linked);fail();}catch(IOException expected){}
    }
    @Test public void onlyWindowsSymlinkPrivilegeFailuresAreOptional() {
        java.nio.file.FileSystemException privilege=new java.nio.file.FileSystemException("link",null,"A required privilege is not held by the client");
        assertTrue(TestFileSystem.isSymlinkPrivilegeFailure(true,privilege));assertFalse(TestFileSystem.isSymlinkPrivilegeFailure(false,privilege));
        assertTrue(TestFileSystem.isSymlinkPrivilegeFailure(true,new java.nio.file.FileSystemException("link",null,"客户端没有所需的特权")));
        assertFalse(TestFileSystem.isSymlinkPrivilegeFailure(true,new java.nio.file.AccessDeniedException("link")));
        assertFalse(TestFileSystem.isSymlinkPrivilegeFailure(true,new java.nio.file.FileSystemException("link",null,"The system cannot find the path specified")));
    }

    @Test public void danglingSymlinkRootsAreNotMistakenForMissingDirectories()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-dangling-root-").toFile();
        File root=new File(directory,"mizar-apk-staging"),missing=new File(directory,"missing-target");
        TestFileSystem.createSymbolicLink(root.toPath(),missing.toPath());
        assertEquals(ApkInstallStaging.Kind.OTHER,desktopKind(root));
        rejectsIo(()->staging(directory));assertTrue(Files.isSymbolicLink(root.toPath()));assertFalse(missing.exists());
    }
    @Test public void metadataRejectsAliasedRootEvenWhenCanonicalPathsCompareEqual()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-metadata-root-").toRealPath().toFile();
        File root=new File(directory,"mizar-apk-staging");assertTrue(root.mkdir());
        assertEquals(root.getAbsoluteFile(),root.getCanonicalFile());
        // 不依赖 Windows 的建链接权限：元数据必须优先于旧的 canonical 相等判断。
        rejectsIo(()->new ApkInstallStaging(directory,file->root.equals(file)?ApkInstallStaging.Kind.OTHER:desktopKind(file)));
        assertTrue(root.isDirectory());
    }
    @Test public void realAndDanglingApkSymlinksCannotBeReadWrittenOrDiscarded()throws Exception {
        for(boolean dangling:new boolean[]{false,true}) {
            File directory=Files.createTempDirectory("mizar-apk-linked-file-").toFile();
            ApkInstallStaging store=staging(directory);File file=store.create(3);
            File external=new File(Files.createTempDirectory("mizar-apk-external-").toFile(),"target.apk");
            byte[] sentinel=new byte[]{7,8,9};if(!dangling)Files.write(external.toPath(),sentinel);
            Files.delete(file.toPath());TestFileSystem.createSymbolicLink(file.toPath(),external.toPath());
            assertEquals(ApkInstallStaging.Kind.OTHER,desktopKind(file));
            rejectsOwnership(store,file);rejectsIo(()->store.create(1));
            rejectsIo(()->store.copy(file,new ByteArrayInputStream(new byte[]{1,2,3}),3,()->{}));
            rejectsIo(()->store.archiveBudget(file,()->{}));assertFalse(store.discard(file));
            assertTrue(Files.isSymbolicLink(file.toPath()));
            if(dangling)assertFalse(external.exists());else assertArrayEquals(sentinel,Files.readAllBytes(external.toPath()));
        }
    }
    @Test public void replacingRootAfterConstructionCannotReachExternalFiles()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-replaced-root-").toFile();
        ApkInstallStaging store=staging(directory);File file=store.create(ApkInstallPolicy.MAX_BYTES);
        File root=file.getParentFile(),saved=new File(root.getParentFile(),"original-staging");
        File outside=Files.createTempDirectory("mizar-apk-outside-root-").toFile();
        File external=new File(outside,file.getName());byte[] sentinel=zip("AndroidManifest.xml","classes.dex");
        Files.write(external.toPath(),sentinel);Files.move(root.toPath(),saved.toPath());
        try {
            TestFileSystem.createSymbolicLink(root.toPath(),outside.toPath());
            rejectsOwnership(store,file);rejectsIo(()->store.create(1));
            rejectsIo(()->store.copy(file,new ByteArrayInputStream(new byte[]{1}),1,()->{}));
            rejectsIo(()->store.archiveBudget(file,()->{}));assertFalse(store.discard(file));
            assertArrayEquals(sentinel,Files.readAllBytes(external.toPath()));assertEquals(1,outside.listFiles().length);
        } finally {
            // 只恢复本测试刚创建的链接与目录，不触碰外部哨兵文件。
            if(Files.isSymbolicLink(root.toPath()))Files.delete(root.toPath());
            Files.move(saved.toPath(),root.toPath());assertTrue(store.discard(file));
        }
    }
    @Test public void repeatedDiscardOfMissingOwnedFileReleasesItsReservation()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-missing-owned-").toFile();
        ApkInstallStaging store=staging(directory);File file=store.create(ApkInstallPolicy.MAX_BYTES);
        Files.delete(file.toPath());assertTrue(store.discard(file));assertTrue(store.discard(file));
        // 重新放入同名普通文件；残留的旧预留额度不能把这一个字节按整个 APK 上限计算。
        Files.write(file.toPath(),new byte[]{1});File next=store.create(ApkInstallPolicy.MAX_BYTES-1);
        assertTrue(store.discard(next));assertTrue(store.discard(file));
    }
    @Test public void metadataErrorsAreNotMissingPathsAndDoNotReleaseReservations()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-metadata-errors-").toFile();
        rejectsIo(()->new ApkInstallStaging(directory,file->{throw new java.nio.file.AccessDeniedException(file.getPath());}));
        assertFalse(new File(directory,"mizar-apk-staging").exists());
        boolean[] unreadable={false};
        ApkInstallStaging store=new ApkInstallStaging(directory,file->{
            if(unreadable[0])throw new java.nio.file.AccessDeniedException(file.getPath());
            return desktopKind(file);
        });
        File file=store.create(ApkInstallPolicy.MAX_BYTES);Files.delete(file.toPath());unreadable[0]=true;
        rejectsIo(()->store.create(1));
        rejectsIo(()->store.copy(file,new ByteArrayInputStream(new byte[]{1}),1,()->{}));
        rejectsIo(()->store.archiveBudget(file,()->{}));assertFalse(store.discard(file));assertFalse(file.exists());
        Files.write(file.toPath(),new byte[]{1});unreadable[0]=false;
        try { store.create(1);fail("读取元数据失败不能释放原预留额度"); }
        catch(ApkInstallPolicy.Failure expected) { assertEquals("RESOURCE_EXHAUSTED",expected.code); }
        assertTrue(store.discard(file));File next=store.create(1);assertTrue(store.discard(next));
    }
    private static byte[] zip(String... names)throws Exception {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();try(ZipOutputStream zip=new ZipOutputStream(bytes)){
            for(String name:names){zip.putNextEntry(new ZipEntry(name));zip.write(new byte[]{1,2,3});zip.closeEntry();}
        }return bytes.toByteArray();
    }
    @Test public void productionArchiveBudgetRejectsNonApkOrTraversalBeforePlatformPackageParsing()throws Exception {
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);
        byte[] bytes=zip("AndroidManifest.xml","classes.dex");File file=store.create(bytes.length);store.copy(file,new ByteArrayInputStream(bytes),bytes.length,()->{});store.archiveBudget(file,()->{});assertTrue(store.discard(file));
        for(String[] names:List.of(new String[]{"classes.dex"},new String[]{"AndroidManifest.xml","../outside"})){
            bytes=zip(names);file=store.create(bytes.length);store.copy(file,new ByteArrayInputStream(bytes),bytes.length,()->{});
            try{store.archiveBudget(file,()->{});fail();}catch(ApkInstallPolicy.Failure expected){}assertTrue(store.discard(file));
        }
    }
    @Test public void compressedOversizedManifestIsRejectedFromRealZipMetadataWithoutExtraction()throws Exception {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();try(ZipOutputStream zip=new ZipOutputStream(bytes)){
            zip.putNextEntry(new ZipEntry("AndroidManifest.xml"));zip.write(new byte[4*1024*1024+1]);zip.closeEntry();
        }
        File directory=Files.createTempDirectory("mizar-apk-test-").toFile();ApkInstallStaging store=staging(directory);
        byte[] compressed=bytes.toByteArray();assertTrue(compressed.length<10000);File file=store.create(compressed.length);
        store.copy(file,new ByteArrayInputStream(compressed),compressed.length,()->{});
        try{store.archiveBudget(file,()->{});fail();}catch(ApkInstallPolicy.Failure expected){}assertTrue(store.discard(file));
    }
}
