package org.mizar.playground;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;
public class MizarManagedFileWriterTest {
  static final class Port implements MizarManagedFileWriter.Files {
    final File directory;boolean active=true,denied,commitFailed,closeOwnerOnCommit;int reserve,commit,discard;File committed;
    Port()throws Exception{directory=java.nio.file.Files.createTempDirectory("mizar-owned-writer-").toFile();}
    public boolean active(){return active;}public File directory(){return directory;}public boolean reserve(String id,long bytes){reserve++;return !denied;}
    public boolean commit(String id,File file){commit++;if(closeOwnerOnCommit)active=false;if(commitFailed)return false;committed=file;return true;}
    public void discard(String id,File file){discard++;if(file!=null&&file.exists())assertTrue(file.delete());}
    public OutputStream openExclusive(File file)throws Exception{return java.nio.file.Files.newOutputStream(file.toPath(),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);}
    public String uri(File file){return file.toURI().toASCIIString();}
    void cleanup(){for(File file:Objects.requireNonNull(directory.listFiles()))assertTrue(file.delete());assertTrue(directory.delete());}
  }
  @Test public void boundedCanonicalInputAndExistingTaskDecoderAreReused()throws Exception{
    for(Map<String,Object> args:Arrays.<Map<String,Object>>asList(Map.of(),Map.of("data","AA==","encoding","utf8"),Map.of("data","A/==","encoding","base64"),Map.of("data",true,"encoding","base64"),Map.of("data","AA==","encoding","base64","path","/outside")))try{MizarManagedFileWriter.decode(args);fail();}catch(org.mizar.tasks.TaskFailure expected){assertEquals("INVALID_ARGUMENT",expected.code);}
    assertArrayEquals(new byte[]{0},MizarManagedFileWriter.decode(Map.of("data","AA==","encoding","base64")));
  }
  @Test public void realFilesystemBytesAndEmptyFileCommitThroughOwnedPort()throws Exception{
    Port port=new Port();try{for(byte[] original:new byte[][]{new byte[0],new byte[]{1,2,3},new byte[2097152]}){byte[] value=original.clone();Map<String,Object> result=MizarManagedFileWriter.write(value,port);assertEquals(original.length,result.get("size"));assertArrayEquals(original,java.nio.file.Files.readAllBytes(port.committed.toPath()));assertArrayEquals(new byte[value.length],value);assertTrue(((String)result.get("path")).startsWith("file:"));}assertEquals(3,port.reserve);assertEquals(3,port.commit);assertEquals(0,port.discard);}finally{port.cleanup();}
  }
  @Test public void commitFailureAndRetiredOwnerNeverKeepOrPublishTheirLateOutput()throws Exception{
    Port port=new Port();try{port.commitFailed=true;try{MizarManagedFileWriter.write(new byte[]{1},port);fail();}catch(MizarManagedFileWriter.Failure error){assertEquals("MEDIA_ERROR",error.code);}assertEquals(1,port.discard);assertEquals(0,port.directory.listFiles().length);port.commitFailed=false;port.closeOwnerOnCommit=true;try{MizarManagedFileWriter.write(new byte[]{1},port);fail();}catch(MizarManagedFileWriter.Failure error){assertEquals("CANCELLED",error.code);}assertEquals(2,port.discard);assertEquals(0,port.directory.listFiles().length);}finally{port.cleanup();}
  }
  @Test public void quotaRejectionDoesNotCreateAFileAndDisposalFailsBeforeReservation()throws Exception{
    Port port=new Port();try{port.denied=true;try{MizarManagedFileWriter.write(new byte[]{1},port);fail();}catch(MizarManagedFileWriter.Failure error){assertEquals("RESOURCE_EXHAUSTED",error.code);}assertEquals(0,port.directory.listFiles().length);assertEquals(0,port.discard);port.active=false;try{MizarManagedFileWriter.write(new byte[0],port);fail();}catch(MizarManagedFileWriter.Failure error){assertEquals("CANCELLED",error.code);}assertEquals(1,port.reserve);}finally{port.cleanup();}
  }
}
