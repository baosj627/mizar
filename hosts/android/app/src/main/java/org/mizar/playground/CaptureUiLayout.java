package org.mizar.playground;

/** Pure logical-pixel geometry; camera buffers and decoding never use this visual frame. */
final class CaptureUiLayout {
    static final class Plan {
        final int header, footer, rail, frame;
        final boolean sideRail;
        Plan(int header, int footer, int rail, int frame, boolean sideRail) {
            this.header = header; this.footer = footer; this.rail = rail;
            this.frame = frame; this.sideRail = sideRail;
        }
        int previewWidth(int width) { return Math.max(0, width - rail); }
        int previewHeight(int height) { return Math.max(0, height - header - footer); }
    }
    static Plan calculate(int width, int height, boolean scan, boolean video) {
        if (width <= 0 || height <= 0) throw new IllegalArgumentException("Capture viewport must be positive.");
        boolean sideRail = !scan && width >= 560 && width > height * 1.2 && height < 540;
        int header = video ? 72 : 56;
        int footer = sideRail ? 0 : scan ? (height < 540 ? 144 : 180) : (height < 540 ? 108 : 172);
        int rail = sideRail ? 156 : 0;
        // Tiny multi-window heights still leave the preview useful. In normal
        // windows the shutter has its 76dp visual and at least 44dp tap target.
        header = Math.min(header, Math.max(32, height / 4));
        footer = Math.min(footer, Math.max(0, height - header - 80));
        int previewWidth = width - rail, previewHeight = height - header - footer;
        int frame = scan ? Math.max(0, Math.min(248, Math.min(previewWidth, previewHeight) - 40)) : 0;
        return new Plan(header, footer, rail, frame, sideRail);
    }
    static String recordingTime(long durationNanos) {
        long seconds = Math.max(0, durationNanos) / 1_000_000_000L;
        return String.format(java.util.Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60);
    }
    static boolean canFlip(boolean scan, boolean ready, boolean stopped, boolean switching, boolean photoPending, boolean videoPending) {
        return !scan && ready && !stopped && !switching && !photoPending && !videoPending;
    }
}
