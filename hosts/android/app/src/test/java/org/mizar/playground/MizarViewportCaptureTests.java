package org.mizar.playground;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
/** Production capture lifecycle + real ManagedFileWriter IO, with generated
 * frame/scheduler ports. Does not claim Android UI/Bitmap/device proof. */
public final class MizarViewportCaptureTests {
    static final byte[] PNG=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX9kAAAAASUVORK5CYII=");
    static void check(boolean ok){if(!ok)throw new AssertionError("Viewport policy failed");}
    static Map<String,Object> args(String id){Map<String,Object> value=new LinkedHashMap<>();value.put("requestId",id);value.put("timeout",10000);return value;}
    static String code(Map<String,Object> value){return value!=null&&value.get("error") instanceof Map?(String)((Map<?,?>)value.get("error")).get("code"):null;}
    static final class Scheduler implements MizarViewportCapture.Scheduler {
        final BlockingQueue<Runnable> ready=new LinkedBlockingQueue<>();final Set<Runnable> timers=new HashSet<>();
        public boolean post(Runnable work){ready.add(work);return true;}public boolean delay(Runnable work,int ms){timers.add(work);return true;}public void remove(Runnable work){timers.remove(work);}
        void waitFor(AtomicReference<Map<String,Object>> result)throws Exception{long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(result.get()==null&&System.nanoTime()<deadline){Runnable work=ready.poll(10,TimeUnit.MILLISECONDS);if(work!=null)work.run();}check(result.get()!=null);}
        void drain()throws Exception{long deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(100);while(System.nanoTime()<deadline){Runnable work=ready.poll(5,TimeUnit.MILLISECONDS);if(work!=null)work.run();}}
    }
    static final class Source implements MizarViewportCapture.Source {
        boolean visible=true,matching=true,release=true;int width=1,height=1,bytes=PNG.length,captures;CountDownLatch entered,resume;
        public boolean active(){return visible;}
        public boolean current(MizarViewportCapture.Frame frame){return matching&&visible;}
        public MizarViewportCapture.Frame capture(){captures++;final int w=width,h=height,amount=bytes;return new MizarViewportCapture.Frame(){public int width(){return w;}public int height(){return h;}public double viewportWidth(){return w/2.;}public double viewportHeight(){return h/2.;}public boolean release(){return release;}public void png(OutputStream output)throws Exception{if(entered!=null){entered.countDown();resume.await();}output.write(amount==PNG.length?PNG:new byte[amount]);}};}
    }
    static final class FilesPort implements MizarViewportCapture.Files {
        final File directory;final Map<String,File> owned=new HashMap<>();final Set<String> reserved=new HashSet<>();boolean releaseFailure;
        FilesPort(File directory){this.directory=directory;}
        public boolean release(String id){if(releaseFailure)return false;File file=owned.get(id);if(file!=null&&!file.delete())return false;owned.remove(id);return true;}
        public MizarManagedFileWriter.Files writer(){return new MizarManagedFileWriter.Files(){public boolean active(){return true;}public File directory(){return directory;}public boolean reserve(String id,long bytes){return reserved.add(id);}public boolean commit(String id,File file){if(!reserved.remove(id)||!file.isFile())return false;owned.put(id,file);return true;}public void discard(String id,File file){if(file!=null&&file.exists()&&!file.delete())throw new IllegalStateException("cleanup");owned.remove(id);reserved.remove(id);}public OutputStream openExclusive(File file)throws Exception{return java.nio.channels.Channels.newOutputStream(Files.newByteChannel(file.toPath(),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE));}public String uri(File file){return file.toURI().toASCIIString().replaceFirst("^file:/","file:///");}};}
    }
    static AtomicReference<Map<String,Object>> invoke(MizarViewportCapture service,String action,Map<String,Object> args){AtomicReference<Map<String,Object>> result=new AtomicReference<>();service.invoke(action,args,new BridgeResult.Once(result::set));return result;}
    public static void main(String[] ignored)throws Exception{
        Path directory=Files.createTempDirectory("mizar-viewport-java-");Source source=new Source();Scheduler scheduler=new Scheduler();FilesPort files=new FilesPort(directory.toFile());MizarViewportCapture service=new MizarViewportCapture(source,files,scheduler);
        try{
            if(ignored.length>0&&ignored[0].equals("unknown-start")){
                final int[] releases={0};MizarViewportCapture.Frame partial=new MizarViewportCapture.Frame(){public int width(){return 1;}public int height(){return 1;}public double viewportWidth(){return 1;}public double viewportHeight(){return 1;}public void png(OutputStream output){}public boolean release(){releases[0]++;return false;}};
                MizarViewportCapture broken=new MizarViewportCapture(new MizarViewportCapture.Source(){public boolean active(){return true;}public boolean current(MizarViewportCapture.Frame frame){return frame==partial;}public MizarViewportCapture.Frame capture()throws Exception{partial.release();throw new MizarViewportCapture.Failure("MEDIA_ERROR",partial,true);}},files,scheduler);
                check("MEDIA_ERROR".equals(code(invoke(broken,"captureViewport",args("draw-failed")).get())));check(releases[0]==1);check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("foreign-owner")).get())));check(source.captures==0&&files.owned.isEmpty());broken.dispose();check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("after-disposal")).get())));check(releases[0]==1);System.out.println("Viewport unknown-start: 1 actual production lifecycle negative passed; no duplicate release, global slot not reused");return;
            }
            for(Object timeout:new Object[]{0,30001,1.5,true,"10000"}){Map<String,Object> invalid=args("bad");invalid.put("timeout",timeout);check("INVALID_ARGUMENT".equals(code(invoke(service,"captureViewport",invalid).get())));}Map<String,Object> extra=args("bad");extra.put("rootPath","/outside");check("INVALID_ARGUMENT".equals(code(invoke(service,"captureViewport",extra).get())));check(source.captures==0);
            AtomicReference<Map<String,Object>> result=invoke(service,"captureViewport",args("normal"));scheduler.waitFor(result);check(code(result.get())==null);Map<?,?> receipt=(Map<?,?>)result.get().get("data"),image=(Map<?,?>)receipt.get("image");check(receipt.size()==7&&receipt.get("scope").equals("framework-viewport")&&receipt.get("nativeSurfaces").equals("not-guaranteed"));check(((Number)receipt.get("scaleX")).doubleValue()==2&&((Number)receipt.get("scaleY")).doubleValue()==2);check(Arrays.equals(Files.readAllBytes(files.owned.get(image.get("id")).toPath()),PNG));check(files.owned.size()==1&&files.reserved.isEmpty());
            source.entered=new CountDownLatch(1);source.resume=new CountDownLatch(1);result=invoke(service,"captureViewport",args("pending"));check(source.entered.await(5,TimeUnit.SECONDS));check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("while-native")).get())));invoke(service,"cancelViewportCapture",Collections.singletonMap("requestId","other"));check(result.get()==null);invoke(service,"cancelViewportCapture",Collections.singletonMap("requestId","pending"));check("CANCELLED".equals(code(result.get())));check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("still-native")).get())));source.resume.countDown();scheduler.drain();check(files.owned.size()==1);source.entered=null;source.resume=null;
            source.bytes=2097153;result=invoke(service,"captureViewport",args("too-many-bytes"));scheduler.waitFor(result);check("RESOURCE_EXHAUSTED".equals(code(result.get())));source.bytes=PNG.length;source.width=8193;result=invoke(service,"captureViewport",args("too-wide"));check("RESOURCE_EXHAUSTED".equals(code(result.get())));source.width=6000;source.height=4001;check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("too-many-pixels")).get())));source.width=1;source.height=1;
            source.matching=false;result=invoke(service,"captureViewport",args("old-root"));scheduler.waitFor(result);check("CANCELLED".equals(code(result.get()))&&files.owned.size()==1);source.matching=true;source.visible=false;check("CANCELLED".equals(code(invoke(service,"captureViewport",args("hidden")).get())));source.visible=true;
            source.entered=new CountDownLatch(1);source.resume=new CountDownLatch(1);result=invoke(service,"captureViewport",args("expired"));check(source.entered.await(5,TimeUnit.SECONDS));for(Runnable expiry:new ArrayList<>(scheduler.timers))expiry.run();check("TIMEOUT".equals(code(result.get())));source.resume.countDown();scheduler.drain();source.entered=null;source.resume=null;check(files.owned.size()==1);
            source.release=false;result=invoke(service,"captureViewport",args("unknown-release"));scheduler.waitFor(result);check("MEDIA_ERROR".equals(code(result.get())));check("RESOURCE_EXHAUSTED".equals(code(invoke(service,"captureViewport",args("no-reuse")).get())));check(source.captures==8);service.dispose();
            System.out.println("Viewport capture: 7 groups passed; production Java lifecycle and ManagedFileWriter actual IO; generated frame/scheduler ports, not Android screenshot/device proof");
        }finally{service.dispose();for(String id:new ArrayList<>(files.owned.keySet()))files.release(id);try(java.util.stream.Stream<Path> entries=Files.walk(directory)){for(Path item:(Iterable<Path>)entries.sorted(Comparator.reverseOrder())::iterator)Files.delete(item);}}
    }
}
