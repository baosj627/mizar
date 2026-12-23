package org.mizar.playground;

/** 只处理按钮下的 24×24 像素，不接触整张照片的像素数组。 */
final class MizarPhotoBlur {
    static final int SIDE = 24, PIXELS = SIDE * SIDE;
    private static final int RADIUS = 3, WIDTH = RADIUS * 2 + 1;
    private MizarPhotoBlur() {}

    static void apply(int[] pixels, int[] scratch) {
        pass(pixels, scratch, 1, SIDE);
        pass(scratch, pixels, SIDE, 1);
    }
    private static void pass(int[] in, int[] out, int step, int line) {
        for (int row = 0; row < SIDE; row++) {
            int base = row * line, r = 0, g = 0, b = 0;
            for (int j = -RADIUS; j <= RADIUS; j++) {
                int c = in[base + Math.max(0, j) * step];
                r += (c >> 16) & 255; g += (c >> 8) & 255; b += c & 255;
            }
            for (int x = 0; x < SIDE; x++) {
                out[base + x * step] = 0xff000000 | (r / WIDTH << 16) | (g / WIDTH << 8) | (b / WIDTH);
                int old = in[base + Math.max(0, x - RADIUS) * step];
                int next = in[base + Math.min(SIDE - 1, x + RADIUS + 1) * step];
                r += ((next >> 16) & 255) - ((old >> 16) & 255);
                g += ((next >> 8) & 255) - ((old >> 8) & 255); b += (next & 255) - (old & 255);
            }
        }
    }
}
