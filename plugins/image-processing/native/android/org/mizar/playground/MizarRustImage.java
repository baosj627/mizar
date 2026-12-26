package org.mizar.playground;

import android.graphics.Bitmap;

/** Compiled into the app only when the Rust image backend is selected. */
final class MizarRustImage implements MizarImageProcessor.Resizer, MizarImagePixels.Filter {
    static { System.loadLibrary("mizar_image"); }

    @Override public native boolean resize(Bitmap source, Bitmap output);
    @Override public native int qr(Bitmap output, String cells, int modules, int x, int y, int size);
    @Override public native int blit(Bitmap source, Bitmap output, double x, double y, double width,
            double height, double opacity, double[] transform, boolean crop, boolean opaque);
    @Override public native boolean filter(byte[] pixels, int kind, double amount);
}
