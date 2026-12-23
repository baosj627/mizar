package org.mizar.playground;

/** Bounded local image recognition; selected originals are never copied into ManagedFiles or changed. */
final class CaptureScanAlbumPolicy {
    static final int ENCODED_LIMIT = 16 * 1024 * 1024;
    static final int PIXEL_LIMIT = 2_000_000;
    private CaptureScanAlbumPolicy() {}
    static int sample(int width, int height) {
        if (width < 1 || height < 1 || width > 8192 || height > 8192 || (long)width * height > 24_000_000)
            throw new IllegalArgumentException("Selected image dimensions exceed the scanner budget.");
        int sample = 1;
        while (((width + sample - 1L) / sample) * ((height + sample - 1L) / sample) > PIXEL_LIMIT
                || (width + sample - 1L) / sample > 2048 || (height + sample - 1L) / sample > 2048) sample *= 2;
        return sample;
    }
    static void pixels(int width, int height, int allocationBytes, int encodedBytes, long maximumHeap) {
        if (width < 1 || height < 1 || (long)width * height > PIXEL_LIMIT || allocationBytes < 0
                || allocationBytes > 4L * PIXEL_LIMIT || encodedBytes < 1 || encodedBytes > ENCODED_LIMIT
                || 2L * encodedBytes + 16L * width * height + 8L * 1024 * 1024 > Math.min(128L * 1024 * 1024, maximumHeap / 2))
            throw new IllegalArgumentException("Selected image exceeds the scanner working memory budget.");
    }
    static int[] rotate90(int width, int height, int[] pixels) {
        if (pixels == null || width < 1 || height < 1 || (long)width * height > PIXEL_LIMIT || pixels.length != (long)width * height)
            throw new IllegalArgumentException("Invalid scanner image pixels.");
        int[] rotated = new int[pixels.length];
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) rotated[x * height + height - 1 - y] = pixels[y * width + x];
        return rotated;
    }
}
