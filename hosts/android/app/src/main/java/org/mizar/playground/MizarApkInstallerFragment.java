package org.mizar.playground;

import android.app.Fragment;
import android.content.Intent;
import android.os.Bundle;

/** Same Fragment mWho survives configuration recreation and receives the true installer return. */
public final class MizarApkInstallerFragment extends Fragment {
    static final int REQUEST=911;
    private MizarApkInstaller owner;
    void owner(MizarApkInstaller value) { owner=value; }
    @Override public void onCreate(Bundle state) { super.onCreate(state);setRetainInstance(true); }
    void launch(Intent intent) { startActivityForResult(intent,REQUEST); }
    @Override public void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        // Neither RESULT_OK nor EXTRA_INSTALL_RESULT is reported as installed by this facade.
        if(request==REQUEST && owner!=null)owner.installerReturned();
    }
    @Override public void onDestroy() {
        if(owner!=null && (getActivity()==null || !getActivity().isChangingConfigurations()))owner.hostDestroyed();
        super.onDestroy();
    }
}
