package org.mizar.playground;

import java.util.Map;

/** Logical callback cancellation is separate from the OS permission lifetime. */
final class CapturePermissionLease {
    private static Request activeOsRequest;
    private int pending;

    boolean pending() { return pending != 0; }
    Request begin(BridgeResult.Once logical, Runnable released) {
        pending++;
        return new Request(logical, () -> { pending--; released.run(); });
    }

    static final class Request {
        final BridgeResult.Once logical;
        private final Runnable released;
        private boolean ended;

        Request(BridgeResult.Once logical, Runnable released) { this.logical = logical; this.released = released; }
        boolean pending() { return !ended; }
        boolean claimOs() {
            synchronized (CapturePermissionLease.class) {
                if (ended || activeOsRequest != null) return false;
                activeOsRequest = this; return true;
            }
        }
        void cancel() {
            try { logical.complete(BridgeResult.failure("CANCELLED", "Permission owner was disposed.")); }
            catch (RuntimeException ignored) { /* A dead consumer must not interrupt owner cleanup or end the OS lease. */ }
        }
        void hostDestroyed(boolean changingConfigurations, boolean finishing, boolean destroyed) {
            cancel();
            if (CapturePermissionHostPolicy.finalDestruction(changingConfigurations, finishing, destroyed))
                nativeResult(BridgeResult.failure("CANCELLED", "Permission Activity was finally destroyed."));
        }
        void nativeResult(Map<String, Object> result) {
            synchronized (CapturePermissionLease.class) {
                if (ended) return;
                ended = true;
                // This is the true OS callback/final Activity destruction, not logical cancellation.
                // Release before delivery so a live camera->microphone sequence may claim its next dialog.
                if (activeOsRequest == this) activeOsRequest = null;
            }
            try { logical.complete(result); } finally { released.run(); }
        }
    }
}
