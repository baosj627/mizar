package org.mizar.playground;

/** No player ownership. A preparation miss defers to the portable normalizer. */
final class MizarRustSvga implements MizarSvgaUI.Decoder {
    static { System.loadLibrary("mizar_svga"); }
    @Override public native byte[] decode(String encoded);
    @Override public native byte[] prepare(String encoded);
}
