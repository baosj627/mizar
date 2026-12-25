package org.mizar.playground;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Map;
import java.util.Random;
import java.util.function.BooleanSupplier;

// JVM-only Activity port. The plugin class and all JNI methods are production.
final class MizarDeviceFragment {
    interface FileHasher {
        Map<String, Object> hash(File file, BooleanSupplier cancelled) throws Exception;
        int transformOwned(int op, String[] sources, String target, int maxBytes, BooleanSupplier cancelled);
    }
    static Map<String, Object> map(Object... values) { throw new AssertionError(); }
}

public final class FileWorker {
    public static void main(String[] args) throws Exception {
        byte[] bytes = new byte[131075];
        new Random(47).nextBytes(bytes);
        byte[] expected = MessageDigest.getInstance("SHA-256").digest(bytes);
        MessageDigest actual = (MessageDigest)Class.forName("org.mizar.playground.MizarRustFile")
                .getDeclaredMethod("checkpoint").invoke(null);
        for (int i = 0; i < bytes.length; i += 32768)
            actual.update(bytes, i, Math.min(32768, bytes.length - i));
        if (!Arrays.equals(actual.digest(), expected)) throw new AssertionError("checkpoint digest");
        Path dir = Path.of(args[0]);
        String input = Files.write(dir.resolve("source.bin"), bytes).toString();
        String gz = dir.resolve("output.gz").toString();
        Path raw = dir.resolve("result.bin");
        MizarRustFile worker = new MizarRustFile();
        int size = worker.transformOwned(1, new String[]{input}, gz, 200000, () -> false);
        if (size <= 0 || worker.transformOwned(2, new String[]{gz}, raw.toString(), bytes.length, () -> false) != bytes.length
                || !Arrays.equals(bytes, Files.readAllBytes(raw))) throw new AssertionError("gzip round trip");
        String cancelled = dir.resolve("cancelled.bin").toString();
        if (worker.transformOwned(0, new String[]{input, input}, cancelled, 400000, () -> true) >= 0)
            throw new AssertionError("late output");
        System.out.println("JVM/JNI: checkpoint SHA-256, gzip round trip and cancellation passed (no Android device)");
    }
}
