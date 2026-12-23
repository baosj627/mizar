package org.mizar.playground;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Native-base identity and SHA-256 prefix protect the one bounded cached bundle. */
final class DevBundleCacheEnvelope {
    static final int IDENTITY_BYTES = 32;
    static final int HEADER_BYTES = 64;
    static final long MAX_FILE_BYTES = (long) TemplateBundleReader.MAX_BUNDLE_BYTES + HEADER_BYTES;
    private DevBundleCacheEnvelope() {}
    static byte[] digest(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0 || bytes.length > TemplateBundleReader.MAX_BUNDLE_BYTES)
            throw new IOException("Invalid cached bundle length.");
        try { return MessageDigest.getInstance("SHA-256").digest(bytes); }
        catch (NoSuchAlgorithmException unavailable) { throw new IOException("SHA-256 unavailable.", unavailable); }
    }
    static boolean matchesIdentity(InputStream input, byte[] identity) throws IOException {
        if (identity == null || identity.length != IDENTITY_BYTES) throw new IOException("Invalid development cache identity.");
        byte[] stored = new byte[IDENTITY_BYTES];
        for (int index = 0; index < stored.length; index++) {
            int next = input.read();
            if (next < 0) throw new IOException("Incomplete cached bundle identity.");
            stored[index] = (byte) next;
        }
        return MessageDigest.isEqual(stored, identity);
    }
    static byte[] read(InputStream input, long length, byte[] identity) throws IOException {
        if (length <= HEADER_BYTES || length > MAX_FILE_BYTES) throw new IOException("Invalid cached bundle size.");
        if (!matchesIdentity(input, identity)) throw new IOException("Cached bundle belongs to another native base.");
        byte[] expected = new byte[32];
        for (int index = 0; index < expected.length; index++) {
            int next = input.read();
            if (next < 0) throw new IOException("Incomplete cached bundle header.");
            expected[index] = (byte) next;
        }
        byte[] bytes = TemplateBundleReader.read(input, length - HEADER_BYTES);
        if (bytes.length != length - HEADER_BYTES || !MessageDigest.isEqual(expected, digest(bytes)))
            throw new IOException("Cached bundle checksum mismatch.");
        return bytes;
    }
}
