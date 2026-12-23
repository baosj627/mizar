package org.mizar.playground;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import java.io.*;
import java.util.*;

/** No directory mapping: only exact random read grants registered by this process.
 * Image bytes and generic-file private copies survive chooser selection for up
 * to 24 hours in this process, not across process restart. Preview documents
 * keep their separate original Activity-return lease contract. */
public final class MizarHandoffProvider extends ContentProvider {
    private static final Map<String,Entry> ENTRIES=new HashMap<>();
    private static final long TTL=24L*60*60*1000;
    private static final int MAX_DOCUMENT_SNAPSHOTS=4;
    private static final long MAX_DOCUMENT_SNAPSHOT_BYTES=67108864;
    private static final Set<String> CLEANED_DIRECTORIES=new HashSet<>();
    static final class SnapshotFailure extends IOException {final boolean sourcePinned;SnapshotFailure(boolean sourcePinned,Throwable cause){super("Private handoff snapshot did not close.",cause);this.sourcePinned=sourcePinned;}}
    private static final class Entry {
        final File file; final byte[] bytes; final String mime,name; final long created=SystemClock.elapsedRealtime(); final long device,inode,size;final boolean snapshot;boolean preparing,retireRequested,pinned;
        Entry(File file,byte[] bytes,String mime,String name,StructStat stat){this(file,bytes,mime,name,stat,bytes==null?stat.st_size:bytes.length,false);}
        Entry(File file,byte[] bytes,String mime,String name,StructStat stat,long size,boolean snapshot){this.file=file;this.bytes=bytes;this.mime=mime;this.name=name;device=stat==null?0:stat.st_dev;inode=stat==null?0:stat.st_ino;this.size=size;this.snapshot=snapshot;}
    }
    static synchronized Uri document(String authority,File file,String mime,String suffix)throws Exception {
        prune();StructStat stat=Os.lstat(file.getPath());if(!OsConstants.S_ISREG(stat.st_mode)||stat.st_nlink!=1||stat.st_size<0||stat.st_size>52428800)throw new IOException();
        if(ENTRIES.size()>=16)throw new IllegalStateException("System handoff registry is full.");
        return put(authority,new Entry(file,null,mime,"document."+suffix,stat));
    }
    /** Only a worker calls this. Reserve physical copy bytes before any data
     * write; zero-byte files are genuine files, not synthesized image data. */
    static Uri documentSnapshot(String authority,File source,String mime,String suffix,File cache)throws Exception {
        if(cache==null||!cache.isAbsolute()||source==null)throw new IOException();
        StructStat before=Os.lstat(source.getPath());if(!OsConstants.S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<0||before.st_size>52428800||mime==null||suffix==null||!suffix.matches("[a-z0-9]{1,8}"))throw new IOException();
        File directory=new File(cache,"mizar-handoff-snapshots-v1");final Entry row;final Uri uri;
        synchronized(MizarHandoffProvider.class){prune();if(!directory.exists()&&!directory.mkdir())throw new IOException();StructStat folder=Os.lstat(directory.getPath());if(!OsConstants.S_ISDIR(folder.st_mode))throw new IOException();
            String own=directory.getCanonicalPath();if(!CLEANED_DIRECTORIES.contains(own)){File[] leftovers=directory.listFiles();if(leftovers==null)throw new IOException();for(File leftover:leftovers){if(!leftover.getName().matches("document-[A-Za-z0-9_-]{1,80}\\.snapshot"))throw new IOException();StructStat old=Os.lstat(leftover.getPath());if(!OsConstants.S_ISREG(old.st_mode)||old.st_nlink!=1||!leftover.delete())throw new IOException();}CLEANED_DIRECTORIES.add(own);}
            int count=0;long bytes=0;for(Entry entry:ENTRIES.values())if(entry.snapshot){count++;bytes+=entry.size;}
            if(ENTRIES.size()>=16||count>=MAX_DOCUMENT_SNAPSHOTS||before.st_size>MAX_DOCUMENT_SNAPSHOT_BYTES-bytes)throw new IllegalStateException("System file snapshot budget is full.");
            File copy=File.createTempFile("document-",".snapshot",directory);StructStat identity=Os.lstat(copy.getPath());if(!OsConstants.S_ISREG(identity.st_mode)||identity.st_nlink!=1||identity.st_size!=0)throw new IOException();row=new Entry(copy,null,mime,"document."+suffix,identity,before.st_size,true);row.preparing=true;uri=put(authority,row);}
        FileInputStream input=null;FileOutputStream output=null;Throwable failure=null;boolean inputClosed=true,outputClosed=true;
        try{input=new FileInputStream(Os.open(source.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0));inputClosed=false;StructStat opened=Os.fstat(input.getFD());if(!sameSource(before,opened))throw new IOException();
            output=new FileOutputStream(Os.open(row.file.getPath(),OsConstants.O_WRONLY|OsConstants.O_NOFOLLOW,0));outputClosed=false;StructStat destination=Os.fstat(output.getFD());if(destination.st_dev!=row.device||destination.st_ino!=row.inode||!OsConstants.S_ISREG(destination.st_mode)||destination.st_nlink!=1||destination.st_size!=0)throw new IOException();
            byte[] buffer=new byte[65536];long copied=0;int read;while((read=input.read(buffer))!=-1){if(read>row.size-copied)throw new IOException();output.write(buffer,0,read);copied+=read;}output.flush();Os.fsync(output.getFD());if(copied!=row.size||!sameSource(before,Os.fstat(input.getFD())))throw new IOException();StructStat complete=Os.fstat(output.getFD());if(complete.st_dev!=row.device||complete.st_ino!=row.inode||complete.st_size!=row.size||complete.st_nlink!=1)throw new IOException();Os.fchmod(output.getFD(),0400);
        }catch(Throwable error){failure=error;}finally{if(input!=null)try{input.close();inputClosed=true;}catch(IOException error){if(failure==null)failure=error;}if(output!=null)try{output.close();outputClosed=true;}catch(IOException error){if(failure==null)failure=error;}}
        synchronized(MizarHandoffProvider.class){row.preparing=false;if(failure!=null){row.pinned=!inputClosed||!outputClosed;row.retireRequested=true;retire(uri);}}
        if(!inputClosed||!outputClosed)throw new SnapshotFailure(!inputClosed,failure);if(failure!=null){if(failure instanceof Exception)throw (Exception)failure;throw new IOException(failure);}return uri;
    }
    private static boolean sameSource(StructStat before,StructStat after){return OsConstants.S_ISREG(after.st_mode)&&after.st_nlink==1&&before.st_dev==after.st_dev&&before.st_ino==after.st_ino&&before.st_size==after.st_size&&before.st_mtime==after.st_mtime&&before.st_ctime==after.st_ctime;}
    static synchronized Uri image(String authority,byte[] bytes,String mime)throws Exception {
        prune();int count=0;long size=0;for(Entry entry:ENTRIES.values())if(entry.bytes!=null){count++;size+=entry.bytes.length;}
        if(bytes==null||bytes.length<1||bytes.length>2097152||ENTRIES.size()>=16||count>=8||size+bytes.length>16777216)throw new IllegalStateException("System image snapshot budget is full.");
        return put(authority,new Entry(null,bytes.clone(),mime,mime.equals("image/png")?"image.png":"image.jpg",null));
    }
    private static Uri put(String authority,Entry entry){String token=UUID.randomUUID().toString();ENTRIES.put(token,entry);return new Uri.Builder().scheme("content").authority(authority).appendPath(token).appendPath(entry.name).build();}
    static synchronized void retire(Uri uri){if(uri==null||uri.getPathSegments().size()!=2)return;String token=uri.getPathSegments().get(0);Entry row=ENTRIES.get(token);if(row==null)return;row.retireRequested=true;if(cleanup(row))ENTRIES.remove(token);}
    private static boolean cleanup(Entry row){if(row.preparing||row.pinned)return false;if(!row.snapshot)return true;try{StructStat stat=Os.lstat(row.file.getPath());if(!OsConstants.S_ISREG(stat.st_mode)||stat.st_nlink!=1||stat.st_dev!=row.device||stat.st_ino!=row.inode)return false;return row.file.delete();}catch(android.system.ErrnoException error){return error.errno==OsConstants.ENOENT;}catch(RuntimeException error){return false;}}
    private static void prune(){long now=SystemClock.elapsedRealtime();for(Iterator<Map.Entry<String,Entry>> rows=ENTRIES.entrySet().iterator();rows.hasNext();){Entry row=rows.next().getValue();if(row.retireRequested||(row.bytes!=null||row.snapshot)&&now-row.created>=TTL){row.retireRequested=true;if(cleanup(row))rows.remove();}}}
    private static synchronized Entry entry(Uri uri)throws FileNotFoundException {prune();List<String> segments=uri.getPathSegments();Entry entry=segments.size()==2?ENTRIES.get(segments.get(0)):null;if(entry==null||entry.preparing||entry.retireRequested||!entry.name.equals(segments.get(1)))throw new FileNotFoundException("No live handoff grant.");return entry;}
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){try{return entry(uri).mime;}catch(FileNotFoundException error){return null;}}
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] selectionArgs,String sortOrder){try{Entry row=entry(uri);String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;MatrixCursor result=new MatrixCursor(columns);Object[] values=new Object[columns.length];for(int i=0;i<columns.length;i++)values[i]=OpenableColumns.DISPLAY_NAME.equals(columns[i])?row.name:OpenableColumns.SIZE.equals(columns[i])?row.size:null;result.addRow(values);return result;}catch(FileNotFoundException error){return null;}}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException {
        if(!"r".equals(mode))throw new FileNotFoundException("System handoff is read-only.");final Entry row=entry(uri);
        if(row.bytes!=null)return openPipeHelper(uri,row.mime,null,row.bytes,(output,ignored,mime,args,bytes)->{try(OutputStream stream=new ParcelFileDescriptor.AutoCloseOutputStream(output)){stream.write(bytes);}catch(IOException ignoredError){/* Receiver closed its pipe. */}});
        FileDescriptor fd=null;try{fd=Os.open(row.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);StructStat stat=Os.fstat(fd);if(!OsConstants.S_ISREG(stat.st_mode)||stat.st_dev!=row.device||stat.st_ino!=row.inode||stat.st_size!=row.size||stat.st_nlink!=1)throw new IOException();return ParcelFileDescriptor.dup(fd);}catch(Exception error){throw new FileNotFoundException("System handoff source is unavailable.");}finally{if(fd!=null)try{Os.close(fd);}catch(Exception ignored){}}
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new SecurityException("Read-only handoff.");}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] selectionArgs){throw new SecurityException("Read-only handoff.");}
    @Override public int delete(Uri uri,String selection,String[] selectionArgs){throw new SecurityException("Read-only handoff.");}
}
