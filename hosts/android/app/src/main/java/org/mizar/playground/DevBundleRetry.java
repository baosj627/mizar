package org.mizar.playground;

import java.io.EOFException;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import javax.net.ssl.SSLException;

/** Bounded transport recovery for the same already-validated Debug bundle URL. */
final class DevBundleRetry {
    static final int MAX_ATTEMPTS = 3;
    static final long BUDGET_MS = 15000;
    interface Loader { byte[] load(long deadline) throws IOException; }
    interface Clock { long now(); }
    interface Pause { void sleep(long millis) throws InterruptedException; }

    private DevBundleRetry() {}

    static byte[] load(Loader loader, Clock clock, Pause pause) throws IOException {
        long deadline = clock.now() + BUDGET_MS;
        for (int attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException("Debug bundle load interrupted.");
            if (clock.now() >= deadline) throw new SocketTimeoutException("Debug bundle load timed out.");
            try {
                byte[] bytes = loader.load(deadline);
                if (clock.now() >= deadline) throw new SocketTimeoutException("Debug bundle load timed out.");
                return bytes;
            } catch (IOException error) {
                long backoff = 150L * (attempt + 1);
                if (attempt + 1 == MAX_ATTEMPTS || !transientTransport(error)
                        || Thread.currentThread().isInterrupted() || clock.now() + backoff >= deadline) throw error;
                try { pause.sleep(backoff); }
                catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    InterruptedIOException failure = new InterruptedIOException("Debug bundle load interrupted.");
                    failure.initCause(interrupted); throw failure;
                }
            }
        }
        throw new IOException("Debug bundle load failed.");
    }

    static boolean transientTransport(IOException error) {
        Throwable current = error;
        boolean transientFailure = false;
        for (int depth = 0; current != null && depth < 8; depth++, current = current.getCause()) {
            // Certificate/policy errors and actual cancellation are not connection warm-up.
            if (current instanceof SSLException || current instanceof InterruptedIOException && !(current instanceof SocketTimeoutException)) return false;
            if (current instanceof EOFException || current instanceof SocketException || current instanceof SocketTimeoutException) transientFailure = true;
        }
        // An uninspected tail is not evidence of a safe transport-only failure.
        return current == null && transientFailure;
    }
}
