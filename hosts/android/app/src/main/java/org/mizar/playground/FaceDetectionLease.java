package org.mizar.playground;

/** Real single-inference process lease. Cancel/timeout cannot end SDK/decoder/file ownership. */
final class FaceDetectionLease {
    static final FaceDetectionLease PROCESS=new FaceDetectionLease();
    private Object owner;
    synchronized boolean acquire(Object value) { if (value==null || owner!=null) return false;owner=value;return true; }
    synchronized boolean owns(Object value) { return value!=null && owner==value; }
    synchronized boolean finish(Object value,boolean physicallyReleased) { if (!owns(value) || !physicallyReleased) return false;owner=null;return true; }
}
