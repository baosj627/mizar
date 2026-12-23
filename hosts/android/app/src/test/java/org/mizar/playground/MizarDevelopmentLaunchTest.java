package org.mizar.playground;

import static org.junit.Assert.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class MizarDevelopmentLaunchTest {
    private static final String SESSION = "d8e07672-0193-427a-8649-c65569d7770f";
    private static final String URL = "http://127.0.0.1:4311/main.lynx.bundle?mizar_reload=" + SESSION + "-7";
    private MizarDevelopmentLaunch launch(List<String> receipts) {
        return MizarDevelopmentLaunch.create(true, URL, 12345, bytes -> receipts.add(new String(bytes, StandardCharsets.UTF_8)));
    }
    @Test public void releaseAssetAndNonCliUrlsNeverWrite() {
        MizarDevelopmentLaunch.Writer refuse = bytes -> { fail("Not a CLI-owned Debug bundle."); };
        assertNull(MizarDevelopmentLaunch.create(false, URL, 12345, refuse));
        String[] invalid = {null, "", "main.lynx.bundle", "http://localhost:4311/main.lynx.bundle?mizar_reload=" + SESSION + "-7",
                "http://192.168.1.1:4311/main.lynx.bundle?mizar_reload=" + SESSION + "-7",
                URL.replace("http:", "https:"), URL.replace(":4311/", ":65536/"), URL.replace(":4311/", ":0/"),
                URL + "&extra=1", URL + "#fragment", URL.replace(SESSION, "unknown"), URL.replace("-7", "-0"),
                URL.replace("-7", "-9007199254740992"), URL + "\n", URL.replace("-7", "-0007"), URL.replace("127.0.0.1", "user@127.0.0.1")};
        for (String url : invalid) assertNull("Accepted: " + url, MizarDevelopmentLaunch.create(true, url, 12345, refuse));
        assertNull(MizarDevelopmentLaunch.create(true, URL, 0, refuse));
        assertNull(MizarDevelopmentLaunch.create(true, URL, 12345, null));
    }
    private void signal(MizarDevelopmentLaunch launch, int signal) {
        if (signal == 0) launch.loaded(); else if (signal == 1) launch.firstScreen(); else launch.presented();
    }
    @Test public void readyRequiresLoadFirstScreenAndPresentedInEveryOrder() {
        int[][] orders = {{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}};
        for (int[] order : orders) {
            List<String> receipts = new ArrayList<>(); MizarDevelopmentLaunch launch = launch(receipts);
            assertNotNull(launch);
            for (int index = 0; index < order.length; index++) {
                signal(launch, order[index]);
                assertEquals(index == 2 ? 1 : 0, receipts.size());
            }
            assertEquals(1, receipts.size());
            assertEquals("{\"version\":1,\"session\":\"" + SESSION + "\",\"revision\":7,\"pid\":12345,\"bundleURL\":\"" + URL + "\",\"state\":\"ready\"}\n", receipts.get(0));
            assertTrue(receipts.get(0).getBytes(StandardCharsets.UTF_8).length <= MizarDevelopmentLaunch.MAX_BYTES);
            launch.loaded(); launch.firstScreen(); launch.presented(); assertEquals(1, receipts.size());
        }
    }
    @Test public void templateAndFirstScreenCannotClaimReadyWhileStartupLogoIsStillHeld() {
        List<String> receipts = new ArrayList<>(); MizarDevelopmentLaunch launch = launch(receipts);
        launch.loaded(); launch.firstScreen(); launch.loaded(); launch.firstScreen();
        assertTrue(receipts.isEmpty());
        launch.presented();
        assertEquals(1, receipts.size()); assertTrue(receipts.get(0).contains("\"state\":\"ready\""));
    }
    @Test public void failedIsTerminalEvenWhenCallbacksArriveLate() {
        List<String> receipts = new ArrayList<>(); MizarDevelopmentLaunch launch = launch(receipts);
        launch.loaded(); launch.firstScreen(); launch.failed(); launch.presented(); launch.firstScreen(); launch.loaded(); launch.failed();
        assertEquals(1, receipts.size()); assertTrue(receipts.get(0).contains("\"state\":\"failed\""));
    }
    @Test public void fatalAfterReadyReplacesSuccessAndRetirementSuppressesCallbacks() {
        List<String> receipts = new ArrayList<>(); MizarDevelopmentLaunch launch = launch(receipts);
        launch.loaded(); launch.firstScreen(); launch.presented(); launch.failed();
        assertEquals(2, receipts.size()); assertTrue(receipts.get(1).contains("\"state\":\"failed\""));
        List<String> retired = new ArrayList<>(); MizarDevelopmentLaunch old = launch(retired);
        old.loaded(); old.firstScreen(); old.retire(); old.presented(); old.failed();
        assertTrue(retired.isEmpty());
    }
    @Test public void fixtureReceiptUsesOnlyOneOwnedFileAndChangesWithTheSession() throws Exception {
        // The Writer seam exercises lifecycle -> exact receipt -> atomic filesystem publication.
        // Android's API-23 no-follow port is checked separately by the source contract test.
        Path directory = Files.createTempDirectory("mizar-launch-receipt-");
        Path receipt = directory.resolve(MizarDevelopmentLaunch.FILE_NAME), user = directory.resolve("user-data.txt");
        Files.write(user, "untouched".getBytes(StandardCharsets.UTF_8));
        MizarDevelopmentLaunch.Writer writer = bytes -> {
            Path temporary = Files.createTempFile(directory, "owned-", ".tmp");
            try { Files.write(temporary, bytes); Files.move(temporary, receipt, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); }
            finally { Files.deleteIfExists(temporary); }
        };
        try {
            MizarDevelopmentLaunch launch = MizarDevelopmentLaunch.create(true, URL, 12345, writer);
            launch.loaded(); launch.firstScreen(); launch.presented();
            assertTrue(new String(Files.readAllBytes(receipt), StandardCharsets.UTF_8).contains("\"state\":\"ready\""));
            String secondURL = URL.replace(SESSION, "92d7c1a9-3d94-4d27-827f-56b2056fc798").replace("-7", "-8");
            MizarDevelopmentLaunch second = MizarDevelopmentLaunch.create(true, secondURL, 12346, writer);
            second.failed();
            String current = new String(Files.readAllBytes(receipt), StandardCharsets.UTF_8);
            assertTrue(current.contains("\"pid\":12346")); assertTrue(current.contains("\"revision\":8"));
            assertFalse(current.contains(SESSION)); assertEquals("untouched", new String(Files.readAllBytes(user), StandardCharsets.UTF_8));
            try (java.util.stream.Stream<Path> paths = Files.list(directory)) { assertEquals(2, paths.count()); }
        } finally { Files.deleteIfExists(receipt); Files.deleteIfExists(user); Files.deleteIfExists(directory); }
    }
}
