package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;
import java.io.EOFException;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import javax.net.ssl.SSLException;

public class DevBundleRetryTest {
    @Test public void firstConnectionEofRecoversWithoutRelaunchingApp() throws Exception {
        long[] now = {0}; int[] calls = {0};
        byte[] expected = {1, 2, 3};
        assertSame(expected, DevBundleRetry.load(deadline -> {
            assertEquals(15000, deadline);
            if (++calls[0] == 1) throw new IOException("unexpected end of stream", new EOFException());
            return expected;
        }, () -> now[0], millis -> now[0] += millis));
        assertEquals(2, calls[0]); assertEquals(150, now[0]);
    }

    @Test public void repeatedConnectionFailureStopsAfterThreeAttempts() throws Exception {
        long[] now = {0}; int[] calls = {0}; SocketException failure = new ConnectException("Unavailable");
        try {
            DevBundleRetry.load(deadline -> { calls[0]++; throw failure; }, () -> now[0], millis -> now[0] += millis);
            fail("Accepted unavailable server");
        } catch (IOException expected) { assertSame(failure, expected); }
        assertEquals(3, calls[0]); assertEquals(450, now[0]);
    }

    @Test public void httpPayloadAndTlsErrorsNeverRetry() throws Exception {
        for (IOException failure : new IOException[]{new IOException("Local dev server returned HTTP 404."),
                new IOException("Bundle exceeds 16 MiB."), new IOException("Bundle is empty."),
                new SSLException(new SocketException("Connection reset")), new InterruptedIOException("Cancelled")}) {
            int[] calls = {0};
            try {
                DevBundleRetry.load(deadline -> { calls[0]++; throw failure; }, () -> 0, millis -> fail("Unexpected retry"));
                fail("Ignored load failure");
            } catch (IOException expected) { assertSame(failure, expected); }
            assertEquals(1, calls[0]);
        }
    }

    @Test public void exhaustedDeadlineDoesNotStartAnotherRequest() throws Exception {
        long[] now = {0}; int[] calls = {0};
        try {
            DevBundleRetry.load(deadline -> { calls[0]++; now[0] = deadline; throw new SocketTimeoutException(); },
                    () -> now[0], millis -> fail("Unexpected retry"));
            fail("Accepted timeout");
        } catch (SocketTimeoutException expected) { }
        assertEquals(1, calls[0]);
    }

    @Test public void nestedTlsCauseNeverBecomesAConnectionRetry() {
        SocketException socket = new SocketException("Wrapped failure");
        socket.initCause(new SSLException("Certificate rejected"));
        assertFalse(DevBundleRetry.transientTransport(new IOException(socket)));
        InterruptedIOException cancelled = new InterruptedIOException("Cancelled");
        cancelled.initCause(new SocketException("Connection reset"));
        assertFalse(DevBundleRetry.transientTransport(new IOException(cancelled)));
    }

    @Test public void alreadyInterruptedThreadDoesNotStartRequest() throws Exception {
        Thread.currentThread().interrupt();
        try {
            DevBundleRetry.load(deadline -> { fail("Unexpected request"); return null; }, () -> 0, millis -> fail("Unexpected retry"));
            fail("Ignored interruption");
        } catch (InterruptedIOException expected) { assertTrue(Thread.currentThread().isInterrupted()); }
        finally { Thread.interrupted(); }
    }

    @Test public void successfulBodyAfterDeadlineIsRejected() throws Exception {
        long[] now = {0};
        try {
            DevBundleRetry.load(deadline -> { now[0] = deadline; return new byte[]{1}; }, () -> now[0], millis -> fail("Unexpected retry"));
            fail("Accepted late bundle");
        } catch (SocketTimeoutException expected) { }
    }

    @Test public void interruptionDuringBackoffStopsAndRestoresInterruptFlag() throws Exception {
        try {
            DevBundleRetry.load(deadline -> { throw new EOFException(); }, () -> 0, millis -> { throw new InterruptedException(); });
            fail("Ignored interruption");
        } catch (InterruptedIOException expected) { assertTrue(Thread.currentThread().isInterrupted()); }
        finally { Thread.interrupted(); }
    }
}
