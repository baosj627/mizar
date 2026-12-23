package org.mizar.playground;

import static org.junit.Assert.*;
import java.io.IOException;
import org.junit.Test;

public class DevBundleCacheSessionTest {
    private static final class Candidate implements DevBundleCacheSession.Candidate {
        int promotes, discards; boolean reject;
        @Override public void promote() throws IOException { promotes++; if (reject) throw new IOException("disk full"); }
        @Override public void discard() { discards++; }
    }
    @Test public void downloadedAndDrawnIsNotYetLastGood() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate file = new Candidate();
        session.stage(file); session.loaded(); session.firstScreen();
        assertEquals(0, file.promotes);
        session.presented();
        assertEquals(1, file.promotes); assertEquals(1, file.discards);
        session.loaded(); session.firstScreen(); session.presented();
        assertEquals(1, file.promotes);
    }
    @Test public void readinessOrderDoesNotMatter() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate file = new Candidate();
        session.firstScreen(); session.presented(); session.stage(file);
        assertEquals(0, file.promotes); session.loaded(); assertEquals(1, file.promotes);
    }
    @Test public void failedCandidateNeverReplacesLastReady() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate file = new Candidate();
        session.stage(file); session.loaded(); session.failed(); session.firstScreen(); session.presented();
        assertEquals(0, file.promotes); assertEquals(1, file.discards);
        Candidate late = new Candidate(); session.stage(late);
        assertEquals(0, late.promotes); assertEquals(1, late.discards);
    }
    @Test public void retiredHostCannotCommitLateCallbacksOrDownload() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate file = new Candidate();
        session.stage(file); session.retire(); session.loaded(); session.firstScreen(); session.presented();
        assertEquals(0, file.promotes); assertEquals(1, file.discards);
        Candidate late = new Candidate(); session.stage(late); assertEquals(1, late.discards);
    }
    @Test public void candidateReplacementDiscardsOnlyUnpresentedCandidate() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate old = new Candidate(), current = new Candidate();
        session.stage(old); session.stage(current); session.loaded(); session.firstScreen(); session.presented();
        assertEquals(0, old.promotes); assertEquals(1, old.discards);
        assertEquals(1, current.promotes); assertEquals(1, current.discards);
    }
    @Test public void promotionFailureDiscardsCandidateAndCannotManufactureSuccess() throws Exception {
        DevBundleCacheSession session = new DevBundleCacheSession(); Candidate file = new Candidate(); file.reject = true;
        session.stage(file); session.loaded(); session.firstScreen();
        try { session.presented(); fail("Expected failed durable write"); } catch (IOException expected) {}
        assertEquals(1, file.promotes); assertEquals(1, file.discards);
        session.presented(); assertEquals(1, file.promotes);
    }
}
