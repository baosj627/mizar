package org.mizar.playground;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** Bounded template bytes for packaged assets, local updates and Debug HTTP bodies. */
final class TemplateBundleReader {
    static final int MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
    private static final int READ_CHUNK_BYTES = 8192;
    private static final int UNKNOWN_LENGTH_CAPACITY = 32 * 1024;

    private TemplateBundleReader() {}

    static void requireDeclaredLength(long declaredLength) throws IOException {
        if (declaredLength < -1) throw new IOException("Invalid bundle length.");
        if (declaredLength > MAX_BUNDLE_BYTES) throw tooLarge();
    }

    static byte[] readLocal(InputStream input) throws IOException {
        if (input == null) throw new IOException("Bundle is empty.");
        // 热更新文件从打开的同一描述符取真实长度，交给 read 在分配前校验。
        if (input instanceof FileInputStream) {
            return read(input, ((FileInputStream) input).getChannel().size());
        }
        // APK 压缩资产没有独立文件描述符，available 只用作容量提示。
        int hint;
        try {
            hint = input.available();
        } catch (IOException noHint) {
            hint = -1;
        }
        return read(input, hint > 0 && hint <= MAX_BUNDLE_BYTES ? hint : -1);
    }

    /**
     * A bounded positive length avoids the second full-size copy for the usual
     * local file or HTTP response. It is only an allocation hint: EOF and every actual byte
     * still determine the result and the 64 MiB limit. The caller owns closing.
     */
    static byte[] read(InputStream input, long declaredLength) throws IOException {
        requireDeclaredLength(declaredLength);
        if (input == null) throw new IOException("Bundle is empty.");
        int capacity = declaredLength > 0 ? (int) declaredLength : UNKNOWN_LENGTH_CAPACITY;
        byte[] bytes = new byte[capacity];
        int size = 0;
        while (true) {
            if (size == bytes.length) {
                // Probe at most one byte beyond the current buffer, including
                // exactly MAX_BUNDLE_BYTES. Never allocate an over-limit array.
                int next = input.read();
                if (next == -1) break;
                if (size == MAX_BUNDLE_BYTES) throw tooLarge();
                int grown = Math.min(MAX_BUNDLE_BYTES, Math.max(size + 1, bytes.length * 2));
                bytes = Arrays.copyOf(bytes, grown);
                bytes[size++] = (byte) next;
                continue;
            }
            int count = input.read(bytes, size, Math.min(READ_CHUNK_BYTES, bytes.length - size));
            if (count == -1) break;
            if (count == 0) {
                // A stream returning zero must not create an unbounded spin.
                int next = input.read();
                if (next == -1) break;
                bytes[size++] = (byte) next;
            } else size += count;
        }
        if (size == 0) throw new IOException("Bundle is empty.");
        return size == bytes.length ? bytes : Arrays.copyOf(bytes, size);
    }

    private static IOException tooLarge() { return new IOException("Bundle exceeds 64 MiB."); }
}
