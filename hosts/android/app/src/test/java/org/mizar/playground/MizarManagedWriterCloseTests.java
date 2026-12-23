package org.mizar.playground;
import java.io.*;
import java.nio.file.*;
import java.util.*;
/** Exact production writer + real files; close failure is an explicit stream
 * boundary whose actual close applies before throwing. Not Android OS proof. */
public final class MizarManagedWriterCloseTests {
  static void check(boolean value){if(!value)throw new AssertionError("managed writer close boundary");}
  static final class Port implements MizarManagedFileWriter.Files {
    final File directory;final Map<String,Long> reserved=new HashMap<>();
    boolean active=true,writeFailure,closeFailure,discardFailure;int opens,closes,commits,discards;
    Port(File directory){this.directory=directory;}
    public boolean active(){return active;}
    public File directory(){return directory;}
    public boolean reserve(String id,long size){reserved.put(id,size);return true;}
    public boolean commit(String id,File file){commits++;reserved.remove(id);return true;}
    public String uri(File file){return file.toURI().toString();}
    public void discard(String id,File file){discards++;if(discardFailure)throw new IllegalStateException("unknown deletion");if(file.exists())check(file.delete());reserved.remove(id);}
    public OutputStream openExclusive(File file)throws Exception{
      opens++;OutputStream actual=Files.newOutputStream(file.toPath(),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE);
      return new OutputStream(){public void write(int value)throws IOException{actual.write(value);}public void write(byte[] bytes,int offset,int count)throws IOException{actual.write(bytes,offset,count);if(writeFailure)throw new IOException("write failure");}public void flush()throws IOException{actual.flush();}public void close()throws IOException{closes++;actual.close();if(closeFailure)throw new IOException("close already applied, completion unknown");}};
    }
  }
  public static void main(String[] args)throws Exception{
    Path directory=Files.createTempDirectory("mizar-managed-close-");
    try{
      for(int mode=0;mode<3;mode++){
        Path path=Files.createDirectory(directory.resolve("owner-"+mode));Port port=new Port(path.toFile());port.closeFailure=mode!=2;port.writeFailure=mode!=0;port.discardFailure=mode==2;
        for(int n=0;n<4;n++){
          byte[] bytes={1,2,3};try{MizarManagedFileWriter.write(bytes,port);throw new AssertionError("unknown writer succeeded");}catch(MizarManagedFileWriter.Failure failure){check(failure.code.equals("MEDIA_ERROR")&&failure.physicalPending);}
          check(Arrays.equals(bytes,new byte[3]));check(port.closes==n+1&&port.opens==n+1&&port.commits==0&&port.reserved.size()==n+1);
        }
        for(int n=0;n<8;n++)try{MizarManagedFileWriter.write(new byte[]{1},new Port(path.toFile()));throw new AssertionError("replacement writer reused unknown slot");}catch(MizarManagedFileWriter.Failure failure){check(failure.code.equals("RESOURCE_EXHAUSTED")&&!failure.physicalPending);}
        check(port.closes==4&&port.opens==4&&port.discards==(mode==2?4:0)&&path.toFile().listFiles().length==4);
        port.active=false;try{MizarManagedFileWriter.write(new byte[]{1},port);throw new AssertionError("disposed writer accepted IO");}catch(MizarManagedFileWriter.Failure failure){check(failure.code.equals("CANCELLED"));}
        check(port.closes==4&&port.reserved.size()==4);
      }
      System.out.println("managed-close-negative-pass; production writer, actual local files, controlled close/discard failures");
    }finally{try(java.util.stream.Stream<Path> items=Files.walk(directory)){for(Path item:(Iterable<Path>)items.sorted(Comparator.reverseOrder())::iterator)Files.delete(item);}}
  }
}
