package org.mizar.playground;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Bind development bytes to the installed native base, product and runtime namespace. */
final class DevBundleCacheIdentity {
    private DevBundleCacheIdentity() {}
    static byte[] digest(String appId, String environment, String profile, String packageId,
            String moduleFingerprint, long versionCode, long installedAt) throws IOException {
        if (appId == null || !appId.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,255}")
                || environment == null || !environment.matches("[a-z][a-z0-9-]{0,63}")
                || !("app".equals(profile) || "explorer".equals(profile))
                || packageId == null || !packageId.matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")
                || moduleFingerprint == null || !moduleFingerprint.matches("[a-f0-9]{64}")
                || versionCode < 0 || installedAt <= 0) throw new IOException("Invalid development cache identity.");
        String value = "Mizar-Android-Development-Cache-2\n" + appId + "\n" + environment + "\n"
                + profile + "\n" + packageId + "\n" + moduleFingerprint + "\n" + versionCode + "\n" + installedAt;
        try { return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)); }
        catch (NoSuchAlgorithmException unavailable) { throw new IOException("SHA-256 unavailable.", unavailable); }
    }
}
