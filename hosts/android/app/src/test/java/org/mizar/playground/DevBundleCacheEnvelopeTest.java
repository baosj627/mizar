package org.mizar.playground;

import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import org.junit.Test;

public class DevBundleCacheEnvelopeTest {
    private static final byte[] IDENTITY = new byte[32];
    private static byte[] envelope(byte[] bytes) throws Exception {
        ByteArrayOutputStream stream = new ByteArrayOutputStream();
        stream.write(IDENTITY); stream.write(DevBundleCacheEnvelope.digest(bytes)); stream.write(bytes);
        return stream.toByteArray();
    }
    @Test public void completeBytesRoundTripWithChecksum() throws Exception {
        byte[] bytes = {7, 4, 1, 5}, file = envelope(bytes);
        assertArrayEquals(bytes, DevBundleCacheEnvelope.read(new ByteArrayInputStream(file), file.length, IDENTITY));
    }
    @Test public void corruptBytesAreRejected() throws Exception {
        byte[] file = envelope(new byte[] {7, 4, 1, 5}); file[66] ^= 1;
        try { DevBundleCacheEnvelope.read(new ByteArrayInputStream(file), file.length, IDENTITY); fail(); } catch (IOException expected) {}
    }
    @Test public void truncatedOrExtendedFilesAreRejected() throws Exception {
        byte[] file = envelope(new byte[] {7, 4, 1, 5});
        for (long length : new long[] {file.length - 1, file.length + 1, 0, 32, DevBundleCacheEnvelope.MAX_FILE_BYTES + 1}) {
            try { DevBundleCacheEnvelope.read(new ByteArrayInputStream(file), length, IDENTITY); fail("Accepted " + length); } catch (IOException expected) {}
        }
        try { DevBundleCacheEnvelope.read(new ByteArrayInputStream(new byte[4]), file.length, IDENTITY); fail(); } catch (IOException expected) {}
    }
    @Test public void invalidCandidatesAreRejectedBeforeWriting() throws Exception {
        for (byte[] bytes : new byte[][] { null, new byte[0] }) {
            try { DevBundleCacheEnvelope.digest(bytes); fail(); } catch (IOException expected) {}
        }
    }
    @Test public void cacheRetainsTheSame64MiBBundleBoundary() {
        assertEquals(64L * 1024 * 1024 + 64, DevBundleCacheEnvelope.MAX_FILE_BYTES);
    }
    @Test public void aHealthyBundleFromAnotherBaseIsRejectedBeforeReadingItsBody() throws Exception {
        byte[] file = envelope(new byte[] {7, 4, 1, 5}), anotherBase = new byte[32]; anotherBase[0] = 1;
        assertFalse(DevBundleCacheEnvelope.matchesIdentity(new ByteArrayInputStream(file), anotherBase));
        try { DevBundleCacheEnvelope.read(new ByteArrayInputStream(file), file.length, anotherBase); fail(); }
        catch (IOException expected) { assertTrue(expected.getMessage().contains("another native base")); }
    }
}
