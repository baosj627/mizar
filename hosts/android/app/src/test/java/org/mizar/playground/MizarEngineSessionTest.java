package org.mizar.playground;

import static org.junit.Assert.*;

import java.util.Map;
import org.junit.Test;

public class MizarEngineSessionTest {
    @Test public void onlyExplicitSupportedEnginesAreAccepted() {
        for (String invalid : new String[] {null, "", "auto", "V8", "quickjs", "v8 "}) {
            try { new MizarEngineSession(invalid); fail("Must reject unsupported engine"); }
            catch (IllegalArgumentException expected) { }
        }
    }

    @Test public void loadingV8IsNotEvidenceThatV8ActuallyRuns() {
        MizarEngineSession session = new MizarEngineSession("v8");
        session.requireBridge(true);
        assertEquals("unknown", session.snapshot("4.2.0").get("backgroundEngine"));
        assertEquals(false, session.snapshot("4.2.0").get("engineVerified"));
        assertTrue(session.attached("v8"));
        assertEquals("v8", session.snapshot("4.2.0").get("backgroundEngine"));
        assertEquals(true, session.snapshot("4.2.0").get("engineVerified"));
        assertEquals("primjs", session.snapshot("4.2.0").get("mainThreadEngine"));
    }

    @Test public void explicitPrimjsKeepsItsRealQuickjsIdentityMapping() {
        MizarEngineSession session = new MizarEngineSession("primjs");
        session.requireBridge(false);
        assertFalse(session.requestsV8());
        assertTrue(session.attached("quickjs"));
        assertTrue(session.attached("quickjs"));
        assertEquals("primjs", session.snapshot("4.2.0").get("backgroundEngine"));
        assertEquals(true, session.snapshot("4.2.0").get("engineVerified"));
    }

    @Test public void missingV8BridgeFailsAndCannotBeRepairedByAnAttachReceipt() {
        MizarEngineSession session = new MizarEngineSession("v8");
        try { session.requireBridge(false); fail("Missing V8 must fail"); }
        catch (MizarEngineSession.Failure expected) { assertEquals("MIZAR_ENGINE_LOAD_FAILED", expected.code); }
        assertTrue(session.failed());
        assertFalse(session.attached("v8"));
        assertEquals(false, session.snapshot("4.2.0").get("engineVerified"));
    }

    @Test public void silentFallbackAndUnknownSdkTypesAreRejected() {
        for (String observed : new String[] {"quickjs", "jsc", "jsvm", "", null, "primjs", "V8"}) {
            MizarEngineSession session = new MizarEngineSession("v8");
            session.requireBridge(true);
            assertFalse(session.attached(observed));
            assertEquals("MIZAR_ENGINE_MISMATCH", session.failureCode());
            assertFalse(session.attached("v8"));
            assertEquals(false, session.snapshot("4.2.0").get("engineVerified"));
        }
    }

    @Test public void anUnexpectedEngineChangeCannotKeepAStaleVerifiedFlag() {
        MizarEngineSession session = new MizarEngineSession("primjs");
        assertTrue(session.attached("quickjs"));
        assertFalse(session.attached("v8"));
        assertEquals("MIZAR_ENGINE_CHANGED", session.failureCode());
        assertEquals("v8", session.snapshot("4.2.0").get("backgroundEngine"));
        assertEquals(false, session.snapshot("4.2.0").get("engineVerified"));
    }

    @Test public void retiredViewsNeverPublishNewRuntimeEvidence() {
        MizarEngineSession old = new MizarEngineSession("v8");
        assertTrue(old.attached("v8"));
        Map<String, Object> beforeRetirement = old.snapshot("4.2.0");
        old.retire();
        assertFalse(old.attached("v8"));
        assertEquals("unknown", old.snapshot("4.2.0").get("backgroundEngine"));
        assertEquals(false, old.snapshot("4.2.0").get("engineVerified"));
        assertEquals(true, beforeRetirement.get("engineVerified"));
        MizarEngineSession replacement = new MizarEngineSession("v8");
        assertEquals(false, replacement.snapshot("4.2.0").get("engineVerified"));
    }

    @Test public void returnedSnapshotsCannotMutateSessionEvidence() {
        MizarEngineSession session = new MizarEngineSession("v8");
        try { session.snapshot("4.2.0").put("engineVerified", true); fail("Snapshot must be immutable"); }
        catch (UnsupportedOperationException expected) { }
        assertEquals(false, session.snapshot("4.2.0").get("engineVerified"));
    }
}

