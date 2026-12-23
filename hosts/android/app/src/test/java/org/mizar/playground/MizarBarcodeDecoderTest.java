package org.mizar.playground;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.NotFoundException;
import com.google.zxing.Result;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;
import static org.junit.Assert.*;

public class MizarBarcodeDecoderTest {
    // Generated synthetic test data, identical to scripts/scan-fixture.mjs.
    private static final String[] QR = {
        "11111110011001000110001111111",
        "10000010111010110110001000001",
        "10111010111111000011001011101",
        "10111010011100111100001011101",
        "10111010001010000001101011101",
        "10000010010111000111001000001",
        "11111110101010101010101111111",
        "00000000011110000001000000000",
        "01110110000001000010100000110",
        "10111101011111111111001111011",
        "11111110010101100100101000010",
        "01011101001101011010100100011",
        "00001111110000011100000100101",
        "01000000011001111101011100001",
        "10111011010110010001101010011",
        "00100101000001110000011011011",
        "10111110100010100100010011001",
        "00010001110001000110100101100",
        "10110011011010000000110011000",
        "00110100011000011110011001111",
        "01001010001010111110111110100",
        "00000000110000001110100010101",
        "11111110010011001011101010000",
        "10000010101001010100100010011",
        "10111010001101111000111110100",
        "10111010110001000101010010010",
        "10111010111111000001000101001",
        "10000010110101110000100111010",
        "11111110010110100010110101010",
    };
    private static int[] pixels(boolean invert) {
        int[] colors = new int[296 * 296];
        Arrays.fill(colors, invert ? 0xff000000 : 0xffffffff);
        for (int y = 0; y < 29; y++) for (int x = 0; x < 29; x++) if (QR[y].charAt(x) == '1') {
            for (int dy = 0; dy < 8; dy++) for (int dx = 0; dx < 8; dx++) colors[((y + 4) * 8 + dy) * 296 + (x + 4) * 8 + dx] = invert ? 0xffffffff : 0xff000000;
        }
        return colors;
    }
    @Test public void actualPixelsDecodeWithoutCameraOrNetwork() throws Exception {
        Result value = MizarBarcodeDecoder.decode(296, 296, pixels(false), Collections.singleton(BarcodeFormat.QR_CODE));
        assertEquals("mizar:scan-image:fixture-v1", value.getText()); assertEquals(BarcodeFormat.QR_CODE, value.getBarcodeFormat());
    }
    @Test public void immutableFormatCollectionsDoNotRequireNullLookupSupport() throws Exception {
        assertEquals("mizar:scan-image:fixture-v1", MizarBarcodeDecoder.decode(296, 296, pixels(false), java.util.List.of(BarcodeFormat.QR_CODE)).getText());
        assertEquals("mizar:scan-image:fixture-v1", MizarBarcodeDecoder.decode(296, 296, pixels(false), java.util.Set.of(BarcodeFormat.QR_CODE)).getText());
        try { MizarBarcodeDecoder.decode(296, 296, pixels(false), Arrays.asList(BarcodeFormat.QR_CODE, null)); fail("Null format accepted"); }
        catch (IllegalArgumentException expected) { /* explicit element validation */ }
    }
    @Test public void invertedAndRotatedQrPixelsDecode() throws Exception {
        Result inverted = MizarBarcodeDecoder.decode(296, 296, pixels(true), Collections.singleton(BarcodeFormat.QR_CODE));
        assertEquals("mizar:scan-image:fixture-v1", inverted.getText());
        int[] source = pixels(false), rotated = new int[source.length];
        for (int y = 0; y < 296; y++) for (int x = 0; x < 296; x++) rotated[x * 296 + 295 - y] = source[y * 296 + x];
        assertEquals("mizar:scan-image:fixture-v1", MizarBarcodeDecoder.decode(296, 296, rotated, Collections.singleton(BarcodeFormat.QR_CODE)).getText());
    }
    @Test public void wrongRequestedFormatIsNotFalseQrSuccess() throws Exception {
        try { MizarBarcodeDecoder.decode(296, 296, pixels(false), Collections.singleton(BarcodeFormat.CODE_128)); fail("Unrequested QR accepted"); }
        catch (NotFoundException expected) { /* no matching symbol */ }
    }
    @Test public void emptyPixelsAreNotAnEmptySuccess() throws Exception {
        int[] blank = new int[296 * 296]; Arrays.fill(blank, 0xffffffff);
        try { MizarBarcodeDecoder.decode(296, 296, blank, Collections.singleton(BarcodeFormat.QR_CODE)); fail("Empty image accepted"); }
        catch (NotFoundException expected) { /* no matching symbol */ }
    }
    @Test public void dimensionsAndFormatBudgetAreCheckedBeforeAllocation() throws Exception {
        for (int[] size : new int[][]{{0, 1}, {8193, 1}, {8192, 8192}, {2, 2}}) {
            try { MizarBarcodeDecoder.decode(size[0], size[1], new int[1], Collections.singleton(BarcodeFormat.QR_CODE)); fail("Invalid dimensions accepted"); }
            catch (IllegalArgumentException expected) { /* bounded input */ }
        }
        try { MizarBarcodeDecoder.decode(1, 1, new int[1], Collections.emptyList()); fail("Empty formats accepted"); }
        catch (IllegalArgumentException expected) { /* bounded formats */ }
    }
}
