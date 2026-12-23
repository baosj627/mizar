package org.mizar.playground;

import android.content.Context;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Private Debug-only last-ready bundle. Never participates in Release or OTA state. */
final class MizarDevelopmentCache {
    private static final String DIRECTORY = "mizar-development-v1";
    private static final String READY = "last-ready.bundle";
    private static final String PENDING = "pending.bundle";
    private static final String WRITING = "writing.bundle";
    private final Context context;
    private byte[] identity;
    MizarDevelopmentCache(Context context) { this.context = context.getApplicationContext(); }

    static boolean hasReady(Context context) {
        if (!BuildConfig.DEBUG) return false;
        try {
            MizarDevelopmentCache cache = new MizarDevelopmentCache(context);
            File directory = cache.directory(false);
            if (directory == null) return false;
            File file = new File(directory, READY);
            StructStat before = optionalStat(file);
            if (!regular(before)) return false;
            FileDescriptor descriptor = Os.open(file.getPath(), OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW, 0);
            try (FileInputStream input = new FileInputStream(descriptor)) {
                if (!same(before, Os.fstat(descriptor))) return false;
                return DevBundleCacheEnvelope.matchesIdentity(input, cache.identity());
            }
        } catch (IOException | ErrnoException | RuntimeException unavailable) { return false; }
    }
    byte[] read() throws IOException {
        if (!BuildConfig.DEBUG) throw new IOException("Development cache is disabled in Release.");
        FileDescriptor descriptor = null;
        try {
            File directory = directory(false);
            if (directory == null) throw new IOException("No development bundle is cached.");
            File file = new File(directory, READY);
            descriptor = Os.open(file.getPath(), OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW, 0);
            StructStat before = Os.fstat(descriptor);
            if (!regular(before) || !same(before, Os.lstat(file.getPath()))) throw new IOException("Unsafe development cache.");
            // FileInputStream owns the descriptor from here, including exceptional close.
            FileDescriptor inputDescriptor = descriptor; descriptor = null;
            try (FileInputStream input = new FileInputStream(inputDescriptor)) {
                byte[] bytes = DevBundleCacheEnvelope.read(input, before.st_size, identity());
                StructStat after = Os.fstat(inputDescriptor);
                if (!same(before, after) || before.st_size != after.st_size
                        || !same(after, Os.lstat(file.getPath()))) throw new IOException("Development cache changed while reading.");
                return bytes;
            }
        } catch (ErrnoException failure) { throw new IOException("Development cache read failed.", failure); }
        finally { if (descriptor != null) try { Os.close(descriptor); } catch (ErrnoException ignored) {} }
    }
    DevBundleCacheSession.Candidate stage(byte[] bytes) throws IOException {
        if (!BuildConfig.DEBUG) throw new IOException("Development cache is disabled in Release.");
        byte[] digest = DevBundleCacheEnvelope.digest(bytes);
        byte[] scope = identity();
        FileDescriptor descriptor = null;
        File temporary = null; StructStat owned = null;
        try {
            File directory = directory(true);
            StructStat root = Os.lstat(directory.getPath());
            // One serial native bundle I/O worker owns these fixed staging files.
            // A process killed mid-write leaves at most one temporary + one candidate.
            temporary = new File(directory, WRITING);
            removeOwnedFile(temporary);
            descriptor = Os.open(temporary.getPath(), OsConstants.O_WRONLY | OsConstants.O_CREAT
                    | OsConstants.O_EXCL | OsConstants.O_NOFOLLOW, 0600);
            owned = Os.fstat(descriptor);
            write(descriptor, scope); write(descriptor, digest); write(descriptor, bytes); Os.fsync(descriptor);
            StructStat written = Os.fstat(descriptor);
            if (!regular(written) || !same(owned, written) || written.st_size != bytes.length + DevBundleCacheEnvelope.HEADER_BYTES)
                throw new IOException("Incomplete development cache write.");
            FileDescriptor closing = descriptor; descriptor = null; Os.close(closing);
            if (!same(root, Os.lstat(directory.getPath())) || !same(written, Os.lstat(temporary.getPath())))
                throw new IOException("Development cache path changed.");
            File candidate = new File(directory, PENDING);
            requireReplacement(candidate);
            Os.rename(temporary.getPath(), candidate.getPath());
            temporary = null;
            return new DevBundleCacheSession.Candidate() {
                @Override public void promote() throws IOException {
                    try {
                        if (!same(root, Os.lstat(directory.getPath())) || !same(written, Os.lstat(candidate.getPath())))
                            throw new IOException("Development candidate is no longer current.");
                        File destination = new File(directory, READY);
                        requireReplacement(destination);
                        Os.rename(candidate.getPath(), destination.getPath());
                        syncDirectory(directory);
                    } catch (ErrnoException failure) { throw new IOException("Development cache promotion failed.", failure); }
                }
                @Override public void discard() {
                    try {
                        StructStat current = optionalStat(candidate);
                        if (regular(current) && same(written, current)) Os.remove(candidate.getPath());
                    } catch (ErrnoException ignored) {}
                }
            };
        } catch (ErrnoException failure) { throw new IOException("Development cache write failed.", failure); }
        finally {
            if (descriptor != null) try { Os.close(descriptor); } catch (ErrnoException ignored) {}
            if (temporary != null && owned != null) try {
                StructStat current = optionalStat(temporary);
                if (current != null && same(owned, current) && ownedFile(current)) Os.remove(temporary.getPath());
            } catch (ErrnoException ignored) {}
        }
    }
    private byte[] identity() throws IOException {
        if (identity != null) return identity;
        try {
            MizarHostConfig config = MizarHostConfig.read(context);
            String modules;
            try (java.io.InputStream input = context.getAssets().open("mizar-modules.json");
                 java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream()) {
                byte[] bytes = new byte[1024]; int count;
                while ((count = input.read(bytes)) != -1) {
                    if (buffer.size() + count > 16384) throw new IOException("Invalid module identity.");
                    buffer.write(bytes, 0, count);
                }
                modules = new JSONObject(new String(buffer.toByteArray(), StandardCharsets.UTF_8)).optString("fingerprint", "");
            }
            android.content.pm.PackageInfo installed = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            long version = android.os.Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
            // Updating the native base intentionally invalidates old development
            // JavaScript. A plain app restart leaves lastUpdateTime unchanged.
            identity = DevBundleCacheIdentity.digest(config.appId, config.environment,
                    BuildConfig.FLAVOR, context.getPackageName(), modules, version, installed.lastUpdateTime);
            return identity;
        } catch (IOException invalid) { throw invalid; }
        catch (Exception unavailable) { throw new IOException("Native development cache identity unavailable.", unavailable); }
    }
    private File directory(boolean create) throws IOException, ErrnoException {
        File parent = context.getNoBackupFilesDir();
        StructStat parentStat = Os.lstat(parent.getPath());
        if (!OsConstants.S_ISDIR(parentStat.st_mode) || parentStat.st_uid != Os.getuid()
                || !same(parentStat, Os.lstat(parent.getCanonicalPath()))) throw new IOException("Unsafe private cache directory.");
        parent = parent.getCanonicalFile();
        File directory = new File(parent, DIRECTORY);
        StructStat existing = optionalStat(directory);
        if (existing == null && create) {
            try { Os.mkdir(directory.getPath(), 0700); }
            catch (ErrnoException race) { if (race.errno != OsConstants.EEXIST) throw race; }
            existing = Os.lstat(directory.getPath());
        }
        if (existing == null) return null;
        if (!OsConstants.S_ISDIR(existing.st_mode) || existing.st_uid != Os.getuid()
                || !same(existing, Os.lstat(directory.getCanonicalPath()))) throw new IOException("Unsafe development cache directory.");
        return directory;
    }
    private static void write(FileDescriptor descriptor, byte[] bytes) throws ErrnoException, IOException {
        for (int offset = 0; offset < bytes.length;) {
            int count = Os.write(descriptor, bytes, offset, Math.min(65536, bytes.length - offset));
            if (count <= 0) throw new IOException("Incomplete development cache write.");
            offset += count;
        }
    }
    private static void requireReplacement(File file) throws ErrnoException, IOException {
        StructStat existing = optionalStat(file);
        if (existing != null && !ownedFile(existing)) throw new IOException("Unsafe development cache replacement.");
    }
    private static void removeOwnedFile(File file) throws ErrnoException, IOException {
        requireReplacement(file);
        if (optionalStat(file) != null) Os.remove(file.getPath());
    }
    private static void syncDirectory(File directory) throws ErrnoException, IOException {
        FileDescriptor descriptor = Os.open(directory.getPath(), OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW, 0);
        try {
            StructStat opened = Os.fstat(descriptor);
            if (!OsConstants.S_ISDIR(opened.st_mode) || !same(opened, Os.lstat(directory.getPath())))
                throw new IOException("Development cache directory changed.");
            Os.fsync(descriptor);
        } finally { Os.close(descriptor); }
    }
    private static StructStat optionalStat(File file) throws ErrnoException {
        try { return Os.lstat(file.getPath()); }
        catch (ErrnoException missing) { if (missing.errno == OsConstants.ENOENT) return null; throw missing; }
    }
    private static boolean ownedFile(StructStat value) {
        return value != null && OsConstants.S_ISREG(value.st_mode) && value.st_uid == Os.getuid()
                && value.st_nlink == 1 && value.st_size >= 0 && value.st_size <= DevBundleCacheEnvelope.MAX_FILE_BYTES;
    }
    private static boolean regular(StructStat value) { return ownedFile(value) && value.st_size > DevBundleCacheEnvelope.HEADER_BYTES; }
    private static boolean same(StructStat left, StructStat right) {
        return left != null && right != null && left.st_dev == right.st_dev && left.st_ino == right.st_ino;
    }
}
