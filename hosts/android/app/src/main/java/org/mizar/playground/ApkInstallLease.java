package org.mizar.playground;

/** Physical process slot: business cancellation never releases ongoing I/O or OS reads. */
final class ApkInstallLease {
    static final ApkInstallLease PROCESS=new ApkInstallLease();
    private Object owner;
    synchronized boolean acquire(Object value) { if(value==null || owner!=null)return false;owner=value;return true; }
    synchronized boolean owns(Object value) { return value!=null && owner==value; }
    synchronized boolean finish(Object value,boolean physicallySettled) {
        if(!owns(value) || !physicallySettled)return false;owner=null;return true;
    }
    static final class Work {
        private boolean cancelled, ioFinished, handedOff, osFinished, cleanupFinished;
        synchronized void cancel() { cancelled=true; }
        synchronized boolean cancelled() { return cancelled; }
        synchronized void ioFinished() { ioFinished=true; }
        synchronized boolean handoff() { if(cancelled || !ioFinished || handedOff)return false;handedOff=true;return true; }
        synchronized boolean handedOff() { return handedOff; }
        synchronized void osFinished() { if(handedOff)osFinished=true; }
        synchronized void cleanupFinished(boolean success) { cleanupFinished=success; }
        synchronized boolean canCleanup() { return ioFinished && (!handedOff || osFinished); }
        synchronized boolean settled() { return canCleanup() && cleanupFinished; }
    }
}
