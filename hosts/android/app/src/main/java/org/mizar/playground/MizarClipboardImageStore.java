package org.mizar.playground;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.system.*;
import java.io.*;
import java.security.SecureRandom;
import java.util.*;

/** Installation-owned immutable clipboard snapshots, independent of JS media teardown.
 * Two linked snapshots / 4 MiB maximum. Unknown/crashed publication is retained,
 * never guessed away to make another copy succeed. No clipboard listener/read.
 */
final class MizarClipboardImageStore {
    static final int LIMIT=2097152;
    private static final Map<String,Ticket> LIVE=new HashMap<>();
    private static final Map<String,FileOutputStream> UNKNOWN=new HashMap<>();
    static final class Ticket {final File file;final String token;final long device,inode;boolean uncertain,uncertainClose;FileOutputStream retainedStream;Ticket(File file,String token,StructStat stat){this.file=file;this.token=token;device=stat.st_dev;inode=stat.st_ino;}}
    private static File root(Context context)throws Exception{
        File root=new File(context.getFilesDir(),"mizar-clipboard-images-v1");if(!root.exists()&&!root.mkdir())throw new IOException();StructStat info=Os.lstat(root.getPath());if(!OsConstants.S_ISDIR(info.st_mode)||!root.getCanonicalFile().equals(root.getAbsoluteFile()))throw new IOException();return root;
    }
    private static StructStat regular(File file)throws Exception{StructStat info=Os.lstat(file.getPath());if(!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<8||info.st_size>LIMIT)throw new IOException();return info;}
    static boolean token(String value){return value!=null&&value.matches("[0-9a-f]{64}");}
    static Uri uri(Context context,Ticket ticket){return new Uri.Builder().scheme("content").authority(context.getPackageName()+".mizar.clipboard.images").appendPath("image").appendPath(ticket.token).build();}
    static synchronized Ticket prepare(Context context,byte[] png)throws Exception{
        if(png==null||png.length<8||png.length>LIMIT||png[0]!=(byte)137||png[1]!=80||png[2]!=78||png[3]!=71||png[4]!=13||png[5]!=10||png[6]!=26||png[7]!=10)throw new IOException();
        File root=root(context);File[] files=root.listFiles();if(files==null)throw new IOException();int count=0;long total=0;
        for(File file:files){if(!file.getName().matches("[0-9a-f]{64}\\.png"))throw new IOException();StructStat info=regular(file);count++;total+=info.st_size;}if(count>=2||total+png.length>2L*LIMIT)throw new Full();
        byte[] random=new byte[32];new SecureRandom().nextBytes(random);StringBuilder name=new StringBuilder();for(byte value:random)name.append(String.format(Locale.ROOT,"%02x",value&255));Arrays.fill(random,(byte)0);String token=name.toString();File file=new File(root,token+".png");FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_WRONLY|OsConstants.O_NOFOLLOW,0600);Ticket ticket=null;boolean success=false;
        // The stream owns the descriptor before the first fstat can throw. Close
        // it exactly once; if identity cannot be established the private leaf is
        // retained and later preparation fails closed, never guessed away.
        FileOutputStream output=new FileOutputStream(fd);
        try{try{StructStat identity=Os.fstat(fd);if(!OsConstants.S_ISREG(identity.st_mode)||identity.st_nlink!=1||identity.st_size!=0)throw new IOException();ticket=new Ticket(file,token,identity);output.write(png);output.flush();output.getFD().sync();}finally{try{output.close();}catch(IOException close){UNKNOWN.put(file.getAbsolutePath(),output);if(ticket!=null){ticket.uncertainClose=true;ticket.retainedStream=output;LIVE.put(file.getAbsolutePath(),ticket);}throw close;}}StructStat after=regular(file);if(after.st_dev!=ticket.device||after.st_ino!=ticket.inode||after.st_size!=png.length)throw new IOException();syncDirectory(root);LIVE.put(file.getAbsolutePath(),ticket);success=true;return ticket;}
        finally{Arrays.fill(png,(byte)0);if(!success&&ticket!=null&&!ticket.uncertainClose)remove(ticket);}
    }
    static synchronized void uncertain(Ticket ticket){ticket.uncertain=true;LIVE.remove(ticket.file.getAbsolutePath());}
    static synchronized void abort(Ticket ticket)throws Exception{remove(ticket);LIVE.remove(ticket.file.getAbsolutePath());}
    static synchronized void published(Context context,Ticket newest)throws Exception{
        LIVE.remove(newest.file.getAbsolutePath());File[] files=root(context).listFiles();if(files==null)throw new IOException();
        for(File file:files){if(file.equals(newest.file)||LIVE.containsKey(file.getAbsolutePath())||UNKNOWN.containsKey(file.getAbsolutePath()))continue;if(!file.getName().matches("[0-9a-f]{64}\\.png"))throw new IOException();StructStat info=regular(file);remove(new Ticket(file,file.getName().substring(0,64),info));}
        syncDirectory(newest.file.getParentFile());
    }
    private static void remove(Ticket ticket)throws Exception{if(ticket.uncertainClose)throw new IOException();try{StructStat info=Os.lstat(ticket.file.getPath());if(!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_dev!=ticket.device||info.st_ino!=ticket.inode)throw new IOException();Os.remove(ticket.file.getPath());}catch(ErrnoException error){if(error.errno!=OsConstants.ENOENT)throw error;}syncDirectory(ticket.file.getParentFile());}
    private static void syncDirectory(File directory)throws Exception{FileDescriptor fd=Os.open(directory.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{if(!OsConstants.S_ISDIR(Os.fstat(fd).st_mode))throw new IOException();Os.fsync(fd);}finally{Os.close(fd);}}
    static synchronized File selected(Context context,String token)throws Exception{if(!token(token))throw new IOException();File file=new File(root(context),token+".png");regular(file);return file;}
    static synchronized ParcelFileDescriptor open(Context context,String token)throws Exception{
        File file=selected(context,token);StructStat before=regular(file);FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);
        try{StructStat actual=Os.fstat(fd);if(actual.st_dev!=before.st_dev||actual.st_ino!=before.st_ino||actual.st_size!=before.st_size||actual.st_nlink!=1)throw new IOException();return ParcelFileDescriptor.dup(fd);}finally{Os.close(fd);}
    }
    static final class Full extends IOException {Full(){super("Clipboard snapshots remain owned or publication is unknown.");}}
}
