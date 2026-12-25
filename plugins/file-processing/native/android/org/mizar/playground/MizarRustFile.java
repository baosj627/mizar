package org.mizar.playground;

import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.File;
import java.io.FileDescriptor;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Map;
import java.util.function.BooleanSupplier;

/** Background only. The caller keeps the transfer lease until this method returns. */
final class MizarRustFile implements MizarDeviceFragment.FileHasher {
    static { System.loadLibrary("mizar_file"); }
    private static final long LIMIT = 256L * 1024 * 1024;
    private native boolean start(ByteBuffer state);
    private native boolean startSha(ByteBuffer state);
    @Override public native int transformOwned(int op, String[] sources, String target, int maxBytes, BooleanSupplier cancelled);
    private native boolean update(ByteBuffer state, ByteBuffer bytes, int count);
    private native boolean finish(ByteBuffer state, byte[] result);

    // The coordinator owns read/close/sync and cancellation; never reopen its files.
    static java.security.MessageDigest checkpoint() {
        MizarRustFile bridge = new MizarRustFile();
        return new java.security.MessageDigest("SHA-256") {
            private final ByteBuffer state = ByteBuffer.allocateDirect(128);
            private final ByteBuffer block = ByteBuffer.allocateDirect(32768);
            { engineReset(); }
            protected void engineReset() {
                if (!bridge.startSha(state)) throw new java.security.ProviderException();
            }
            protected void engineUpdate(byte value) { engineUpdate(new byte[]{value}, 0, 1); }
            protected void engineUpdate(byte[] values, int offset, int count) {
                while (count > 0) {
                    int n = Math.min(count, block.capacity());
                    block.clear();
                    block.put(values, offset, n);
                    if (!bridge.update(state, block, n)) throw new java.security.ProviderException();
                    offset += n;
                    count -= n;
                }
            }
            protected byte[] engineDigest() {
                byte[] digest = new byte[36];
                if (!bridge.finish(state, digest)) throw new java.security.ProviderException();
                engineReset();
                return java.util.Arrays.copyOf(digest, 32);
            }
        };
    }

    private static boolean same(StructStat expected, StructStat open) {
        if (expected.st_dev != open.st_dev || expected.st_ino != open.st_ino ||
                expected.st_size != open.st_size || open.st_nlink != 1) return false;
        if (android.os.Build.VERSION.SDK_INT >= 27)
            return expected.st_mtim.equals(open.st_mtim) && expected.st_ctim.equals(open.st_ctim);
        return expected.st_mtime == open.st_mtime && expected.st_ctime == open.st_ctime;
    }

    private static String hex(byte[] data, int first, int end) {
        String digits = "0123456789abcdef";
        StringBuilder out = new StringBuilder((end - first) * 2);
        for (int i = first; i < end; i++)
            out.append(digits.charAt((data[i] & 255) >> 4)).append(digits.charAt(data[i] & 15));
        return out.toString();
    }

    @Override public Map<String,Object> hash(File file, BooleanSupplier cancelled) throws Exception {
        String path = file.getPath();
        StructStat original = Os.lstat(path);
        if (!OsConstants.S_ISREG(original.st_mode) || original.st_nlink != 1 || original.st_size < 0)
            throw new IOException("Not a regular owned file");
        if (original.st_size > LIMIT)
            return BridgeResult.failure("RESOURCE_EXHAUSTED", "Managed file exceeds the hash budget.");
        ByteBuffer state = ByteBuffer.allocateDirect(128);
        ByteBuffer bytes = ByteBuffer.allocateDirect(65536);
        FileDescriptor fd = Os.open(path, OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW | OsConstants.O_NONBLOCK, 0);
        try {
            if (!same(original, Os.fstat(fd)) || !start(state)) throw new IOException("Hash initialization failed");
            long size = 0;
            while (!cancelled.getAsBoolean()) {
                bytes.clear();
                int count = Os.read(fd, bytes);
                if (count == 0) {
                    if (size != original.st_size || !same(original, Os.fstat(fd)) || !same(original, Os.lstat(path)))
                        throw new IOException("File changed while hashing");
                    byte[] out = new byte[36];
                    if (!finish(state, out)) throw new IOException("Hash finalization failed");
                    return BridgeResult.success(MizarDeviceFragment.map("sha256", hex(out, 0, 32),
                            "crc32", hex(out, 32, 36), "size", size));
                }
                if (count < 0 || (size += count) > original.st_size || !update(state, bytes, count))
                    throw new IOException("Managed file hash failed");
            }
            return BridgeResult.failure("CANCELLED", "Managed file owner disposed.");
        } finally {
            try { Os.close(fd); }
            finally {
                bytes.clear();
                while (bytes.hasRemaining()) bytes.putLong(0L);
                while (state.hasRemaining()) state.putLong(0L);
            }
        }
    }
}
