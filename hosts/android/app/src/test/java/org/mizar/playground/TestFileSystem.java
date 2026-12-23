package org.mizar.playground;

import java.io.IOException;
import java.nio.file.FileSystemException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import org.junit.Assume;

/** 只适配桌面 JVM 的测试夹具，不参与 Android 生产文件系统实现。 */
final class TestFileSystem {
    private TestFileSystem() {}

    static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).startsWith("windows");
    }

    static boolean isSymlinkPrivilegeFailure(boolean windows, FileSystemException failure) {
        if (!windows || failure.getReason() == null) return false;
        String reason = failure.getReason().toLowerCase(Locale.ROOT);
        // Windows 错误 1314；仅缺少创建链接特权可跳过该项，不能掩盖路径、磁盘等错误。
        return reason.contains("privilege") || reason.contains("特权") || reason.contains("1314");
    }

    static void createSymbolicLink(Path link, Path target) throws IOException {
        try {
            Files.createSymbolicLink(link, target);
        } catch (FileSystemException failure) {
            if (!isSymlinkPrivilegeFailure(isWindows(), failure)) throw failure;
            Assume.assumeNoException("当前 Windows 用户没有创建符号链接的特权；其他文件系统与安全策略测试照常执行", failure);
        }
    }
}
