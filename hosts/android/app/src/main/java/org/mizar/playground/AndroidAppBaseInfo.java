package org.mizar.playground;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

/** Installed host metadata, not the framework storage namespace or configured demo version. */
final class AndroidAppBaseInfo {
    private AndroidAppBaseInfo() {}

    @SuppressWarnings("deprecation")
    static AppBaseInfo.Snapshot read(Context source) throws PackageManager.NameNotFoundException {
        Context context = source.getApplicationContext();
        PackageManager manager = context.getPackageManager();
        String packageName = context.getPackageName();
        PackageInfo installed = manager.getPackageInfo(packageName, 0);
        if (installed == null) return null;
        ApplicationInfo application = installed.applicationInfo;
        if (application == null) application = manager.getApplicationInfo(packageName, 0);
        CharSequence label = application == null ? null : application.loadLabel(manager);
        long versionCode = AppBaseInfo.versionCode(Build.VERSION.SDK_INT,
                () -> installed.versionCode, installed::getLongVersionCode);
        return new AppBaseInfo.Snapshot(packageName, label == null ? null : label.toString(),
                installed.versionName, versionCode);
    }
}
