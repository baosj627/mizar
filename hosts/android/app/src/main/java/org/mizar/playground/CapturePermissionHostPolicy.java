package org.mizar.playground;

/** performDestroy sets isDestroyed even during recreation; only a final host end settles OS work. */
final class CapturePermissionHostPolicy {
    private CapturePermissionHostPolicy() {}
    static boolean finalDestruction(boolean changingConfigurations, boolean finishing, boolean destroyed) {
        return !changingConfigurations && (finishing || destroyed);
    }
}
