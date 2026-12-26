package org.mizar.playground;

/** Optional pure policy kernels; hosts own all I/O and publication. */
public final class MizarPolicy {
  private MizarPolicy() {}
  private static final boolean AVAILABLE = load();
  private static boolean load() {
    try {
      System.loadLibrary("mizar_policy");
      return true;
    } catch (UnsatisfiedLinkError | SecurityException absent) {
      return false;
    }
  }

  public static int network(int flags, int timeoutMs) {
    return AVAILABLE ? plan(flags, timeoutMs) : -1;
  }

  static boolean available() { return AVAILABLE; }
  static boolean fastStorageJson(String text) {
    return AVAILABLE && text != null && text.length() >= 4096 && text.length() <= 1048576 && storageJson(text) == 1;
  }
  private static native int storageJson(String text);
  static int compare(String a, String b) { return AVAILABLE ? versions(a, b) : -2; }
  static native int segments(int[] ranges, int limit);
  static native int cache(double[] records, double ttl, double skew, int maximum);
  private static native int plan(int flags, int timeoutMs);
  private static native int versions(String a, String b);
}
