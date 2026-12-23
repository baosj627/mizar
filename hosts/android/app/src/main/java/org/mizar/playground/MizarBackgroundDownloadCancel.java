package org.mizar.playground;
import android.content.*;

/** Explicit non-exported PendingIntent target; no remote token or URL input. */
public final class MizarBackgroundDownloadCancel extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){if(intent==null||!"org.mizar.background.CANCEL".equals(intent.getAction()))return;String id=intent.getStringExtra("taskId"),epoch=intent.getStringExtra("epoch");if(id==null||epoch==null||!id.matches(MizarBackgroundDownloadPolicy.UUID)||!epoch.matches(MizarBackgroundDownloadPolicy.UUID))return;PendingResult pending=goAsync();MizarBackgroundDownload.instance(context).cancelFromNotification(id,epoch,pending::finish);}
}
