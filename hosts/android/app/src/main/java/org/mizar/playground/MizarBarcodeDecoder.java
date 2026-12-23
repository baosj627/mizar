package org.mizar.playground;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.NotFoundException;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumMap;
import java.util.Map;

/** Pure local decoding. The image owner handles EXIF, cancellation and leases. */
final class MizarBarcodeDecoder {
    private MizarBarcodeDecoder() {}

    static Result decode(int width, int height, int[] colors, Collection<BarcodeFormat> formats) throws NotFoundException {
        if (width < 1 || height < 1 || width > 8192 || height > 8192 || (long) width * height > 24000000 ||
            colors == null || colors.length != (long) width * height || formats == null || formats.isEmpty()) {
            throw new IllegalArgumentException("Invalid bounded barcode pixels or formats");
        }
        for (BarcodeFormat format : formats) {
            if (format == null) throw new IllegalArgumentException("Barcode formats cannot contain null");
        }
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, new ArrayList<>(formats));
        MultiFormatReader reader = new MultiFormatReader();
        RGBLuminanceSource luminance = new RGBLuminanceSource(width, height, colors);
        try {
            try { return reader.decode(new BinaryBitmap(new HybridBinarizer(luminance)), hints); }
            catch (NotFoundException missing) {
                // Light-on-dark codes are still data, not a different requested format.
                reader.reset();
                return reader.decode(new BinaryBitmap(new HybridBinarizer(luminance.invert())), hints);
            }
        } finally { reader.reset(); }
    }
}
