package org.mizar.playground;
import org.junit.Test;
import static org.junit.Assert.*;
public final class BundleUpdatePolicyTest {
  @Test public void onlyNewerThanBothBuiltinAndPreviouslyAcceptedCanBeDownloaded() {
    for (Object invalid : new Object[]{null, true, "1700000000000", 0, -1, 1.5, Double.NaN, 9007199254740992L}) {
      assertEquals(0, MizarBundleUpdater.revision(invalid));
    }
    long builtin = MizarBundleUpdater.revision(1700000000000L);
    assertEquals(1700000000000L, builtin);
    assertFalse(MizarBundleUpdater.isNewer(builtin, 0, 0));
    assertFalse(MizarBundleUpdater.isNewer(0, builtin, builtin));
    assertFalse(MizarBundleUpdater.isNewer(builtin - 1, builtin, 0));
    assertFalse(MizarBundleUpdater.isNewer(builtin, builtin, 0));
    assertFalse(MizarBundleUpdater.isNewer(builtin + 1, builtin, builtin + 2));
    assertFalse(MizarBundleUpdater.isNewer(builtin + 2, builtin, builtin + 2));
    assertTrue(MizarBundleUpdater.isNewer(builtin + 3, builtin, builtin + 2));
  }

  @Test public void oneLaunchDeadlineSurvivesHostRecreationAndLateCompletion() {
    MizarStartupUpdateGate gate = new MizarStartupUpdateGate();
    assertTrue(gate.begin(100)); assertFalse(gate.begin(1000));
    assertEquals(5000, gate.remainingMillis(100)); assertEquals(1, gate.remainingMillis(5099));
    assertEquals(MizarStartupUpdateGate.Decision.USE_STARTUP_FALLBACK,gate.finish(5100));
    assertEquals(MizarStartupUpdateGate.Decision.IGNORE,gate.finish(5101)); assertFalse(gate.isWaiting());
    assertFalse(gate.claimFirstScreenCheck());
    assertFalse(gate.navigationOnly());
    gate.promotedAfterNavigation();
    assertFalse(gate.allowsPending());
    gate.returnedToForeground();
    assertTrue(gate.allowsPending());
    MizarStartupUpdateGate early = new MizarStartupUpdateGate(0);
    assertEquals(MizarStartupUpdateGate.Decision.USE_READY_BUNDLE,early.finish(4999));
  }
  @Test public void localFirstScreenCannotReopenColdStartOnRecreation() {
    MizarStartupUpdateGate gate = new MizarStartupUpdateGate();
    assertTrue(gate.needsLaunchCheck());
    gate.selectLocal();
    assertFalse(gate.needsLaunchCheck());
    assertFalse(gate.begin(100));
    assertFalse(gate.isWaiting());
    assertEquals(MizarStartupUpdateGate.Decision.IGNORE, gate.finish(120));
    gate.returnedToForeground();
    assertTrue(gate.awaitingPresentation());
    assertFalse(gate.allowsPending());
    assertFalse(gate.navigationOnly());
    assertTrue(gate.claimFirstScreenCheck());
    gate.selectLocal();
    assertFalse(gate.claimFirstScreenCheck());
    assertTrue(gate.navigationOnly());
    assertFalse(gate.allowsPending());
    gate.promotedAfterNavigation();
    assertTrue(gate.allowsPending());
    assertFalse(gate.navigationOnly());
    assertFalse(gate.claimFirstScreenCheck());
  }
  @Test public void foregroundCanReleaseTheFirstSessionOnlyAfterPresentation() {
    MizarStartupUpdateGate gate = new MizarStartupUpdateGate();
    gate.selectLocal();
    assertTrue(gate.claimFirstScreenCheck());
    gate.returnedToForeground();
    assertTrue(gate.allowsPending());
    assertFalse(gate.navigationOnly());
    assertFalse(gate.begin(5000));
    assertFalse(gate.claimFirstScreenCheck());
  }
  @Test public void waitingAndActivityRecreationNeverInflateCrashLoopCount() {
    MizarBundleBootAttempts attempts = new MizarBundleBootAttempts();
    assertFalse(attempts.claim("",true)); assertFalse(attempts.claim("sha",false));
    assertTrue(attempts.claim("sha",true)); assertFalse(attempts.claim("sha",true));
    assertTrue(attempts.claim("different",true));
    assertTrue(new MizarBundleBootAttempts().claim("sha",true));
  }
  @Test public void numericHostCompatibilityNeverStripsLettersOrOverflowsVersionSegments() {
    assertEquals(0,MizarBundleUpdater.compareVersions("1.2","1.2.0"));
    assertEquals(-1,MizarBundleUpdater.compareVersions("1.2.9","1.3.0"));
    assertEquals(1,MizarBundleUpdater.compareVersions("999999999999999999999.1","999999999999999999998.2"));
    assertEquals(0,MizarBundleUpdater.compareVersions("01.002","1.2"));
    for (String invalid : new String[]{"1x.2","1.2-beta","1..2","1.2.3.4.5","",null}) {
      try { MizarBundleUpdater.compareVersions(invalid,"1"); fail("Should reject invalid version"); }
      catch (IllegalArgumentException expected) { /* Exact validation, not guessed zero. */ }
    }
  }
}
