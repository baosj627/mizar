package org.mizar.playground;

import java.io.IOException;

/** A downloaded file is only a candidate until this exact host is presented. */
final class DevBundleCacheSession {
    interface Candidate {
        void promote() throws IOException;
        void discard();
    }
    private Candidate candidate;
    private boolean loaded, drawn, presented, failed, retired, committed;

    synchronized void stage(Candidate value) throws IOException {
        if (value == null) return;
        if (failed || retired || committed) { value.discard(); return; }
        if (candidate != null) candidate.discard();
        candidate = value;
        confirm();
    }
    synchronized void loaded() throws IOException { loaded = true; confirm(); }
    synchronized void firstScreen() throws IOException { drawn = true; confirm(); }
    synchronized void presented() throws IOException { presented = true; confirm(); }
    synchronized void failed() { failed = true; discard(); }
    synchronized void retire() { retired = true; discard(); }
    private void discard() { if (candidate != null) candidate.discard(); candidate = null; }
    private void confirm() throws IOException {
        if (!failed && !retired && !committed && loaded && drawn && presented && candidate != null) {
            Candidate current = candidate;
            candidate = null;
            try { current.promote(); committed = true; }
            finally { current.discard(); }
        }
    }
}
