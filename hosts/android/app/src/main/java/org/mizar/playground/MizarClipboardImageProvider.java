package org.mizar.playground;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.*;

/** Register only ${applicationId}.mizar.clipboard.images, exported=false,
 * grantUriPermissions=true. Never shares the APK provider or arbitrary paths.
 */
public final class MizarClipboardImageProvider extends ContentProvider {
    @Override public boolean onCreate(){return true;}
    private String selected(Uri uri)throws FileNotFoundException{
        List<String> paths=uri.getPathSegments();if(!"content".equals(uri.getScheme())||getContext()==null||!(getContext().getPackageName()+".mizar.clipboard.images").equals(uri.getAuthority())||uri.getQuery()!=null||uri.getFragment()!=null||paths.size()!=2||!"image".equals(paths.get(0))||!MizarClipboardImageStore.token(paths.get(1)))throw new FileNotFoundException("Unknown clipboard image.");return paths.get(1);
    }
    @Override public String getType(Uri uri){try{selected(uri);return "image/png";}catch(FileNotFoundException error){return null;}}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{if(!"r".equals(mode))throw new FileNotFoundException("Clipboard images are read-only.");try{return MizarClipboardImageStore.open(getContext(),selected(uri));}catch(Exception error){throw new FileNotFoundException("Clipboard image is unavailable or retired.");}}
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String sort){
        try{File file=MizarClipboardImageStore.selected(getContext(),selected(uri));String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;MatrixCursor result=new MatrixCursor(columns,1);Object[] values=new Object[columns.length];for(int i=0;i<columns.length;i++){if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))values[i]="Mizar image.png";else if(OpenableColumns.SIZE.equals(columns[i]))values[i]=file.length();else throw new IllegalArgumentException("Unsupported clipboard metadata column.");}result.addRow(values);return result;}
        catch(Exception error){return null;}
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new SecurityException("Clipboard snapshots are privately owned.");}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] args){throw new SecurityException("Clipboard snapshots are read-only.");}
    @Override public int delete(Uri uri,String selection,String[] args){throw new SecurityException("Clipboard snapshots are privately owned.");}
}
