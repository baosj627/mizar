package org.mizar.playground;

/** Strict identity-owned process slot shared by embedded cameras and system capture/pickers. */
final class CameraResourceGate {
    static final CameraResourceGate PROCESS = new CameraResourceGate();
    private Object owner;
    synchronized boolean acquire(Object value) {
        if (value == null || owner != null) return false;
        owner = value; return true;
    }
    synchronized boolean owns(Object value) { return value != null && owner == value; }
    synchronized boolean release(Object value) {
        if (!owns(value)) return false;
        owner = null; return true;
    }
}
