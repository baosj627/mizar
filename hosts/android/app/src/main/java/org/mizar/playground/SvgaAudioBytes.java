package org.mizar.playground;
import java.io.IOException;

/** Actual MediaDataSource backing. SDK close alone is not owner release proof. */
final class SvgaAudioBytes {
    private byte[] bytes;
    SvgaAudioBytes(byte[] bytes){if(bytes==null||bytes.length<1||bytes.length>1024*1024)throw new IllegalArgumentException("Sound bytes");this.bytes=bytes;}
    synchronized int readAt(long position,byte[] buffer,int offset,int length)throws IOException{
        if(bytes==null)throw new IOException("SVGA sound source released");
        if(position<0||buffer==null||offset<0||length<0||offset>buffer.length-length)throw new IOException("Invalid sound read");
        if(length==0)return 0;if(position>=bytes.length)return -1;int count=(int)Math.min(length,bytes.length-position);
        System.arraycopy(bytes,(int)position,buffer,offset,count);return count;
    }
    synchronized long size()throws IOException{if(bytes==null)throw new IOException("SVGA sound source released");return bytes.length;}
    synchronized void sdkClosed(){/* Keep bytes: MediaPlayer.release may still throw after this callback. */}
    synchronized void ownerReleased(boolean playerReallyReleased){if(playerReallyReleased)bytes=null;}
}
