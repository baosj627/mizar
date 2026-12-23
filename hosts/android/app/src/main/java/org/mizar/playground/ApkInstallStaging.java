package org.mizar.playground;

import java.io.*;
import java.util.*;
import java.security.MessageDigest;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Private immutable copies only. Surviving OS handoffs count against the actual disk budget. */
final class ApkInstallStaging {
    interface Check { void run() throws ApkInstallPolicy.Failure; }
    enum Kind { MISSING, DIRECTORY, REGULAR, OTHER }
    // 必须读取节点本身，不能跟随符号链接；权限和 I/O 错误不能当作节点不存在。
    interface Metadata { Kind kind(File file) throws IOException; }
    private static final Map<String,Long> RESERVATIONS=new HashMap<>();
    private final File root;
    private final Metadata metadata;
    ApkInstallStaging(File privateFiles,Metadata metadata) throws IOException {
        this.metadata=Objects.requireNonNull(metadata,"metadata");
        // 系统可信父目录允许 /data/user、/var 等别名；其下的 staging 节点必须是真实目录。
        // Windows 部分 JDK 的 canonical 路径不展开符号链接，不能仅靠路径相等判断安全。
        root=new File(privateFiles.getCanonicalFile(),"mizar-apk-staging");
        if(metadata.kind(root)==Kind.MISSING && !root.mkdirs())throw new IOException("staging");
        if(!safeRoot())throw new IOException("staging");
    }
    private boolean safeRoot() throws IOException {
        return metadata.kind(root)==Kind.DIRECTORY && root.getAbsoluteFile().equals(root.getCanonicalFile());
    }
    File create(long bytes) throws IOException,ApkInstallPolicy.Failure {
        ApkInstallPolicy.size(bytes);
        synchronized(RESERVATIONS) {
            if(!safeRoot())throw new IOException("staging");
            File[] existing=root.listFiles(); if(existing==null)throw new IOException("staging");
            long total=bytes; int count=0;
            for(File file:existing) {
                if(!owned(file) || metadata.kind(file)!=Kind.REGULAR)throw new IOException("staging");
                total+=RESERVATIONS.containsKey(file.getAbsolutePath())?RESERVATIONS.get(file.getAbsolutePath()):file.length(); count++;
            }
            if(count>=2 || total>ApkInstallPolicy.MAX_BYTES)throw new ApkInstallPolicy.Failure("RESOURCE_EXHAUSTED","APK staging quota is occupied by existing installer copies.");
            File file=new File(root,"mizar-apk-"+UUID.randomUUID()+".apk");
            if(!file.createNewFile() || !owned(file) || metadata.kind(file)!=Kind.REGULAR)throw new IOException("staging"); RESERVATIONS.put(file.getAbsolutePath(),bytes);return file;
        }
    }
    boolean owned(File file) throws IOException {
        if(file==null || !root.equals(file.getParentFile()) || !file.getName().matches("mizar-apk-[a-f0-9-]{36}\\.apk")
                || !safeRoot() || !file.getAbsoluteFile().equals(file.getCanonicalFile()))return false;
        Kind kind=metadata.kind(file);
        // 已删除的合法路径仍可释放预留；悬空链接和其他类型绝不能冒充“已删除”。
        return kind==Kind.REGULAR || kind==Kind.MISSING;
    }
    void copied(File file,long bytes) throws IOException {
        synchronized(RESERVATIONS) {
            if(!owned(file) || !RESERVATIONS.containsKey(file.getAbsolutePath()) || file.length()!=bytes)throw new IOException("staging");
            RESERVATIONS.remove(file.getAbsolutePath());
        }
        if(!file.setWritable(false,false))throw new IOException("staging");
    }
    /** Same bounded production stream used by the real worker and JVM ports; no whole-APK buffer. */
    String copy(File file,InputStream input,long expected,Check check) throws Exception {
        ApkInstallPolicy.size(expected); if(!owned(file))throw new IOException("staging");
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(FileOutputStream output=new FileOutputStream(file)) {
            byte[] buffer=new byte[64*1024];int length;long total=0;
            while((length=input.read(buffer))!=-1) {
                check.run(); if((total+=length)>expected || total>ApkInstallPolicy.MAX_BYTES)throw ApkInstallPolicy.invalidPackage();
                digest.update(buffer,0,length);output.write(buffer,0,length);
            }
            if(total!=expected)throw ApkInstallPolicy.invalidPackage();
            check.run();output.flush();output.getFD().sync();
        }
        copied(file,expected);StringBuilder hash=new StringBuilder();
        for(byte value:digest.digest())hash.append(String.format(Locale.US,"%02x",value&255));return hash.toString();
    }
    void archiveBudget(File file,Check check) throws Exception {
        if(!owned(file))throw new IOException("staging");
        // No extraction. Bound hostile central-directory/manifest/resource metadata before platform parsing.
        try(ZipFile zip=new ZipFile(file)) {
            Enumeration<? extends ZipEntry> entries=zip.entries();long expanded=0;int count=0;boolean manifest=false;
            Set<String> names=new HashSet<>();
            while(entries.hasMoreElements()) {
                check.run();ZipEntry entry=entries.nextElement();String name=entry.getName();
                if(++count>16384 || name.length()>512 || !names.add(name) || name.startsWith("/") || name.indexOf('\\')>=0
                        || Arrays.asList(name.split("/")).contains("..") || entry.getSize()<0 || entry.getCompressedSize()<0)throw ApkInstallPolicy.invalidPackage();
                if(entry.getSize()>1024L*1024*1024-expanded)throw new ApkInstallPolicy.Failure("RESOURCE_EXHAUSTED","APK expanded archive metadata exceeds its budget.");expanded+=entry.getSize();
                if("AndroidManifest.xml".equals(name)){manifest=true;if(entry.getSize()>4L*1024*1024)throw ApkInstallPolicy.invalidPackage();}
                if("resources.arsc".equals(name) && entry.getSize()>64L*1024*1024)throw ApkInstallPolicy.invalidPackage();
            }
            if(!manifest)throw ApkInstallPolicy.invalidPackage();
        }
    }
    boolean discard(File file) {
        if(file==null)return true;
        synchronized(RESERVATIONS) {
            try {
                if(!owned(file))return false;
                Kind kind=metadata.kind(file);
                if(kind!=Kind.MISSING && (kind!=Kind.REGULAR || !file.delete()))return false;
                RESERVATIONS.remove(file.getAbsolutePath());return true;
            } catch(IOException error) { return false; }
        }
    }
}
