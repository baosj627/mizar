package org.mizar.playground;

import android.net.Uri;
import android.os.ParcelFileDescriptor;
import androidx.core.content.FileProvider;
import java.io.FileNotFoundException;

/** Dedicated provider exposes only the manifest's APK staging root and read-only URI grants. */
public final class MizarApkFileProvider extends FileProvider {
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if(!"r".equals(mode))throw new FileNotFoundException("APK installer access is read-only.");
        return super.openFile(uri,mode);
    }
    @Override public int delete(Uri uri,String selection,String[] args) {
        throw new SecurityException("APK installer copies are owned by the host.");
    }
}
