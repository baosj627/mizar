package org.mizar.playground;

import java.util.Set;
import java.util.Arrays;
import java.util.HashSet;

/** Production limits/metadata checks, kept independent of Android for deterministic tests. */
final class CaptureVideoPolicy {
    static final long FILE_LIMIT = 50L * 1024 * 1024;
    static final int DEFAULT_DURATION = 10;
    // Recorder limits sample timestamps. Container metadata can include the final muxed frame.
    static final long MUXER_ALLOWANCE_MS = 1000;

    static final class Failure extends Exception {
        private static final long serialVersionUID = 1L;
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }

    static final class Metadata {
        final String mimeType;
        final long durationMs;
        final int width, height;
        Metadata(String mimeType, long durationMs, int width, int height) {
            this.mimeType = mimeType; this.durationMs = durationMs; this.width = width; this.height = height;
        }
    }

    private CaptureVideoPolicy() {}

    static void keys(Set<String> keys, boolean video) throws Failure {
        Set<String> allowed = new HashSet<>(Arrays.asList("sourceType", "mediaType", "count", "timeout", "requestId"));
        if (video) { allowed.add("maxDuration"); allowed.add("maxVideoBytes"); }
        if (!allowed.containsAll(keys)) throw new Failure("INVALID_ARGUMENT", "Unknown capture arguments.");
    }

    static long budget(Object value) throws Failure {
        if (!(value instanceof Number) || ((Number)value).doubleValue() != ((Number)value).longValue()
            || ((Number)value).longValue() < 1 || ((Number)value).longValue() > 100L * 1024 * 1024)
            throw new Failure("INVALID_ARGUMENT", "Invalid video byte budget.");
        return ((Number)value).longValue();
    }
    static int duration(Object value, boolean present) throws Failure {
        if (!present) return DEFAULT_DURATION;
        if (!(value instanceof Number)) throw new Failure("INVALID_ARGUMENT", "maxDuration must be an integer from 3 to 60 seconds.");
        double number = ((Number)value).doubleValue();
        if (!Double.isFinite(number) || number != ((Number)value).longValue() || number < 3 || number > 60)
            throw new Failure("INVALID_ARGUMENT", "maxDuration must be an integer from 3 to 60 seconds.");
        return (int)number;
    }

    static Metadata metadata(long size, int maximumSeconds, String mime, String duration, String width, String height, String audio) throws Failure {
        return metadata(size, FILE_LIMIT, maximumSeconds, mime, duration, width, height, audio);
    }
    static Metadata metadata(long size, long budget, int maximumSeconds, String mime, String duration, String width, String height, String audio) throws Failure {
        if (size <= 0) throw new Failure("MEDIA_ERROR", "Recorded video is empty.");
        if (size > budget) throw new Failure("RESOURCE_EXHAUSTED", "Recorded video exceeds its byte budget.");
        long milliseconds = positive(duration); long w = positive(width), h = positive(height);
        if (mime == null || !mime.matches("video/[A-Za-z0-9][A-Za-z0-9.+_-]*") || !"yes".equals(audio)
                || milliseconds <= 0 || w <= 0 || h <= 0 || w > 8192 || h > 8192 || w * h > 24000000)
            throw new Failure("MEDIA_ERROR", "Recorded video tracks or container metadata are invalid.");
        if (milliseconds > maximumSeconds * 1000L + MUXER_ALLOWANCE_MS)
            throw new Failure("RESOURCE_EXHAUSTED", "Recorded video exceeds its duration budget.");
        return new Metadata(mime, milliseconds, (int)w, (int)h);
    }

    private static long positive(String value) {
        if (value == null || !value.matches("[0-9]{1,18}")) return -1;
        try { return Long.parseLong(value); } catch (NumberFormatException error) { return -1; }
    }
}
