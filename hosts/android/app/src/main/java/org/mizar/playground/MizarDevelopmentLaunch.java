package org.mizar.playground;

import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.io.FileDescriptor;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A private Debug CLI receipt; it is not a public plugin or a runtime setting. */
final class MizarDevelopmentLaunch {
    static final String FILE_NAME = "mizar-cli-launch.json";
    static final int MAX_BYTES = 1024;
    private static final long MAX_REVISION = 9007199254740991L;
    private static final Pattern URL = Pattern.compile("^http://127\\.0\\.0\\.1:([1-9][0-9]{0,4})/main\\.lynx\\.bundle\\?mizar_reload=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([1-9][0-9]{0,15})$");
    interface Writer { void write(byte[] receipt) throws IOException; }
    private final String session, bundleURL;
    private final long revision;
    private final int pid;
    private final Writer writer;
    private boolean loaded, drawn, presented, ready, failed, retired;

    private MizarDevelopmentLaunch(String session, long revision, int pid, String bundleURL, Writer writer) {
        this.session = session; this.revision = revision; this.pid = pid;
        this.bundleURL = bundleURL; this.writer = writer;
    }
    static MizarDevelopmentLaunch create(boolean debug, String bundleURL, int pid, Writer writer) {
        if (!debug || bundleURL == null || bundleURL.length() > MAX_BYTES || pid <= 0 || writer == null) return null;
        Matcher match = URL.matcher(bundleURL);
        if (!match.matches()) return null;
        try {
            int port = Integer.parseInt(match.group(1)); long revision = Long.parseLong(match.group(3));
            if (port > 65535 || revision > MAX_REVISION) return null;
            return new MizarDevelopmentLaunch(match.group(2), revision, pid, bundleURL, writer);
        } catch (NumberFormatException invalid) { return null; }
    }
    synchronized void loaded() { if (!retired && !failed) { loaded = true; confirmReady(); } }
    synchronized void firstScreen() { if (!retired && !failed) { drawn = true; confirmReady(); } }
    // Only the current startup host calls this after its real cover/OS removal.
    // A loaded template and the SDK's first-screen event can precede business JS.
    synchronized void presented() { if (!retired && !failed) { presented = true; confirmReady(); } }
    synchronized void failed() {
        if (retired || failed) return;
        failed = true; publish("failed");
    }
    synchronized void retire() { retired = true; }
    private void confirmReady() {
        if (loaded && drawn && presented && !ready) { ready = true; publish("ready"); }
    }
    private void publish(String state) {
        // The accepted URL contains only the fixed ASCII grammar above: no JSON escapes.
        String json = "{\"version\":1,\"session\":\"" + session + "\",\"revision\":" + revision
                + ",\"pid\":" + pid + ",\"bundleURL\":\"" + bundleURL + "\",\"state\":\"" + state + "\"}\n";
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) return;
        try { writer.write(bytes); }
        catch (IOException failure) { android.util.Log.w("MizarDevLaunch", "Development launch receipt could not be written."); }
    }

    /** API 23-safe, bounded, no-follow atomic replacement of this one private file. */
    static void writeAndroid(File cache, byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_BYTES) throw new IOException("Invalid launch receipt size.");
        File temporary = null; StructStat owned = null; FileDescriptor descriptor = null; boolean closeUncertain = false;
        try {
            StructStat supplied = Os.lstat(cache.getPath());
            if (!OsConstants.S_ISDIR(supplied.st_mode)) throw new IOException("Invalid launch receipt directory.");
            File directory = cache.getCanonicalFile();
            StructStat root = Os.lstat(directory.getPath());
            if (!same(root, supplied) || !OsConstants.S_ISDIR(root.st_mode) || root.st_uid != Os.getuid()) throw new IOException("Launch receipt directory changed.");
            File destination = new File(directory, FILE_NAME);
            StructStat existing = optionalStat(destination);
            if (existing != null && !regular(existing, MAX_BYTES)) throw new IOException("Unsafe launch receipt target.");
            temporary = new File(directory, FILE_NAME + ".tmp-" + UUID.randomUUID());
            descriptor = Os.open(temporary.getPath(), OsConstants.O_WRONLY | OsConstants.O_CREAT | OsConstants.O_EXCL | OsConstants.O_NOFOLLOW, 0600);
            owned = Os.fstat(descriptor);
            if (!regular(owned, 0) || owned.st_size != 0) throw new IOException("Invalid launch receipt temporary file.");
            int offset = 0;
            while (offset < bytes.length) {
                int count = Os.write(descriptor, bytes, offset, bytes.length - offset);
                if (count <= 0) throw new IOException("Incomplete launch receipt write.");
                offset += count;
            }
            Os.fsync(descriptor);
            StructStat written = Os.fstat(descriptor);
            if (!same(owned, written) || !regular(written, MAX_BYTES) || written.st_size != bytes.length) throw new IOException("Launch receipt write changed.");
            FileDescriptor closing = descriptor; descriptor = null;
            try { Os.close(closing); } catch (ErrnoException failure) { closeUncertain = true; throw failure; }
            StructStat candidate = Os.lstat(temporary.getPath());
            if (!same(root, Os.lstat(directory.getPath())) || !same(written, candidate) || !regular(candidate, MAX_BYTES) || candidate.st_size != bytes.length) throw new IOException("Launch receipt path changed.");
            StructStat target = optionalStat(destination);
            if (target != null && !regular(target, MAX_BYTES)) throw new IOException("Unsafe launch receipt replacement.");
            Os.rename(temporary.getPath(), destination.getPath());
            temporary = null; // Published file is retained; no cache or user-data cleanup.
        } catch (ErrnoException failure) { throw new IOException("Launch receipt file operation failed.", failure); }
        finally {
            if (descriptor != null) try { Os.close(descriptor); } catch (ErrnoException ignored) { closeUncertain = true; }
            // Only remove the unique file created by this write, and only if its inode matches.
            if (!closeUncertain && temporary != null && owned != null) try {
                StructStat current = optionalStat(temporary);
                if (current != null && same(owned, current) && regular(current, MAX_BYTES)) Os.remove(temporary.getPath());
            } catch (ErrnoException ignored) { }
        }
    }
    private static StructStat optionalStat(File file) throws ErrnoException {
        try { return Os.lstat(file.getPath()); }
        catch (ErrnoException missing) { if (missing.errno == OsConstants.ENOENT) return null; throw missing; }
    }
    private static boolean regular(StructStat value, long maximum) {
        return OsConstants.S_ISREG(value.st_mode) && value.st_nlink == 1 && value.st_uid == Os.getuid() && value.st_size >= 0 && value.st_size <= maximum;
    }
    private static boolean same(StructStat a, StructStat b) { return a.st_dev == b.st_dev && a.st_ino == b.st_ino; }
}
