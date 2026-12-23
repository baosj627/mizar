package org.mizar.playground;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.os.Build;

/** Android 14+ OS UIDT service. A notification is tied to each real OS job,
 * not synthesized from a JS promise. Returning false never asks for replay. */
public final class MizarBackgroundDownloadJob extends JobService {
    private static final String CHANNEL="mizar-owned-download-v1";
    @Override public boolean onStartJob(JobParameters params){
        if(Build.VERSION.SDK_INT<34||!params.isUserInitiatedJob())return false;
        NotificationManager notifications=(NotificationManager)getSystemService(Context.NOTIFICATION_SERVICE);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL,"文件下载",NotificationManager.IMPORTANCE_LOW));
        String id=params.getExtras().getString("taskId"),epoch=params.getExtras().getString("epoch");
        Intent cancel=new Intent(this,MizarBackgroundDownloadCancel.class).setAction("org.mizar.background.CANCEL").setData(android.net.Uri.parse("mizar-background://cancel/"+id)).putExtra("taskId",id).putExtra("epoch",epoch);
        PendingIntent pending=PendingIntent.getBroadcast(this,params.getJobId(),cancel,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification notification=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle("正在下载文件").setContentText("可返回应用查看进度").setOngoing(true).addAction(new Notification.Action.Builder(null,"取消",pending).build()).build();
        setNotification(params,params.getJobId(),notification,JOB_END_NOTIFICATION_POLICY_REMOVE);
        MizarBackgroundDownload.instance(this).onStart(this,params);return true;
    }
    @Override public boolean onStopJob(JobParameters params){MizarBackgroundDownload.instance(this).onStop(params);return false;}
}
