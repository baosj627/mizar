package org.mizar.playground;

/** Decodes only the bounded visual protobuf, not audio or rendering state. */
final class MizarRustSvga implements MizarSvgaUI.Decoder {
    static { System.loadLibrary("mizar_svga"); }
    @Override public native byte[] decode(String encoded);
}
