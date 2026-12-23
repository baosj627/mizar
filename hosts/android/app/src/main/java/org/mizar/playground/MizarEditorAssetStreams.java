package org.mizar.playground;

import java.io.*;
import java.util.*;
import java.util.function.Consumer;

/** Strong exact-document stream leases. This does not close a renderer. The
 * owner calls retire only after real WebView destruction, on its IO worker.
 * A read and close share the exact stream lock; a read never loses its FD to a
 * simultaneous close. Unknown close is retained and never blindly repeated. */
final class MizarEditorAssetStreams {
  private static final int MAX_STREAMS=16;
  private final Map<Lease,String> physical=new IdentityHashMap<>();
  synchronized boolean capacity(){return physical.size()<MAX_STREAMS;}
  synchronized InputStream open(String request,InputStream input,long size,Consumer<Boolean> ended){
    if(!capacity()||input==null||size<1)throw new IllegalStateException("Exact stream quota unavailable.");
    Lease lease=new Lease(input,size,ended);physical.put(lease,request);return lease;
  }
  boolean retire(String request){
    List<Lease> own=new ArrayList<>();synchronized(this){for(Map.Entry<Lease,String> entry:physical.entrySet())if(request.equals(entry.getValue())){entry.getKey().retiring=true;own.add(entry.getKey());}}
    boolean settled=true;for(Lease lease:own)try{lease.close();}catch(IOException unknown){settled=false;}
    synchronized(this){for(String owner:physical.values())if(request.equals(owner))settled=false;}return settled;
  }
  synchronized int count(){return physical.size();}
  private void ended(Lease lease,boolean closed){boolean confirmed=closed;try{lease.observer.accept(closed);}catch(RuntimeException failure){confirmed=false;}if(confirmed)synchronized(this){physical.remove(lease);}}
  private final class Lease extends InputStream {
    final InputStream input;final Consumer<Boolean> observer;long remaining;boolean closeAttempted,closed;volatile boolean retiring;
    Lease(InputStream input,long size,Consumer<Boolean> observer){this.input=input;remaining=size;this.observer=observer;}
    private void readable()throws IOException{if(retiring||closeAttempted)throw new IOException("Exact editor resource retired.");}
    @Override public synchronized int read()throws IOException{readable();if(remaining==0)return -1;int result=input.read();if(result<0)throw new EOFException("Immutable image ended early.");remaining--;return result;}
    @Override public synchronized int read(byte[] bytes,int offset,int length)throws IOException{if(bytes==null)throw new NullPointerException();if(offset<0||length<0||offset>bytes.length-length)throw new IndexOutOfBoundsException();if(length==0)return 0;readable();if(remaining==0)return -1;int result=input.read(bytes,offset,(int)Math.min(Math.min(length,32768),remaining));if(result<=0)throw new EOFException("Immutable image ended early.");remaining-=result;return result;}
    @Override public synchronized int available()throws IOException{readable();return (int)Math.min(Integer.MAX_VALUE,remaining);}
    @Override public void close()throws IOException{
      IOException failure=null;boolean deliver=false,settled=false;
      synchronized(this){if(closed)return;if(closeAttempted)throw new IOException("Original close outcome is unknown.");closeAttempted=true;deliver=true;try{input.close();closed=true;settled=true;}catch(IOException error){failure=error;}catch(RuntimeException error){failure=new IOException("Original image close failed.",error);}}
      // The physical map lock is never held while waiting for the stream lock,
      // and callbacks run only after the current read/close critical section.
      if(deliver)ended(this,settled);if(failure!=null)throw failure;
    }
  }
}
