package org.mizar.playground;

// Adapted from MizarSvgaView's actual SVGA2.6.1 integration.
// Mizar changes: no SDK network/parser/disk-cache entrypoint, bounded protobuf
// and pixel admission, view generations, owned native entities and late cleanup.
import android.content.Context;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.lynx.react.bridge.Callback;
import com.lynx.react.bridge.JavaOnlyArray;
import com.lynx.react.bridge.JavaOnlyMap;
import org.json.JSONObject;
import com.lynx.react.bridge.ReadableMap;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.behavior.LynxUIMethod;
import com.lynx.tasm.behavior.ui.LynxUI;
import com.lynx.tasm.event.LynxCustomEvent;
import com.opensource.svgaplayer.SVGAImageView;
import com.opensource.svgaplayer.SVGAVideoEntity;
import com.opensource.svgaplayer.SVGACallback;
import com.opensource.svgaplayer.proto.MovieEntity;
import java.io.File;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

public final class MizarSvgaUI extends LynxUI<SVGAImageView> {
    private static final int SCENE_BYTES = 8 * 1024 * 1024;
    interface Decoder { byte[] decode(String encoded); byte[] prepare(String encoded); }
    private static byte[] prepareSource(String encoded) {
        Decoder decoder = OptionalDecoder.INSTANCE;
        try { return decoder == null ? null : decoder.prepare(encoded); }
        catch (LinkageError unavailable) { return null; }
    }
    private static JavaOnlyMap fields(JSONObject object) throws org.json.JSONException {
        JavaOnlyMap map = new JavaOnlyMap();
        java.util.Iterator<String> keys = object.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = object.get(key);
            if (value instanceof Number) map.putDouble(key, ((Number)value).doubleValue());
            else map.putString(key, (String)value);
        }
        return map;
    }
    private static JavaOnlyMap audioPacket(JSONObject object) throws org.json.JSONException {
        JavaOnlyMap audio = new JavaOnlyMap();
        for (String name : new String[]{"assets", "cues"}) {
            JavaOnlyArray rows = new JavaOnlyArray();
            org.json.JSONArray array = object.getJSONArray(name);
            for (int i = 0; i < array.length(); i++) rows.pushMap(fields(array.getJSONObject(i)));
            audio.putArray(name, rows);
        }
        return audio;
    }
    private static final class OptionalDecoder {
        static final Decoder INSTANCE = load();
        private static Decoder load() {
            try {
                return Class.forName("org.mizar.playground.MizarRustSvga")
                    .asSubclass(Decoder.class).getDeclaredConstructor().newInstance();
            } catch (ReflectiveOperationException | LinkageError | SecurityException unavailable) {
                return null;
            }
        }
    }
    private static byte[] decodeVisual(String encoded) {
        Decoder decoder = OptionalDecoder.INSTANCE;
        if (decoder != null) {
            try {
                byte[] data = decoder.decode(encoded);
                if (data != null) return data;
            } catch (LinkageError unavailable) { /* Preserve legacy compatibility. */ }
        }
        return Base64.decode(encoded, Base64.NO_WRAP);
    }
    private static final ExecutorService WORK = Executors.newFixedThreadPool(2);
    private static final AtomicInteger SLOTS = new AtomicInteger();
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());
    private SVGAVideoEntity movie;
    private MizarSvgaAudio audio, pendingAudio;
    private final java.util.List<Callback> cleanupReplies=new java.util.ArrayList<>();
    private static final java.util.Set<MizarSvgaUI> QUARANTINED = new java.util.HashSet<>();
    private int generation;
    private boolean disposed, decoding, leased;
    public MizarSvgaUI(LynxContext context) { super(context); }
    @Override protected SVGAImageView createView(Context context) {
        SVGAImageView view = new SVGAImageView(context);
        view.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        view.setClearsAfterStop(false); view.setClearsAfterDetached(false);
        view.setCallback(new SVGACallback() {
            @Override public void onPause() {}
            @Override public void onRepeat() {}
            @Override public void onFinished() { try{if(audio!=null)audio.pause();emit("finished", -1);}catch(Exception failure){audioFailure(generation,failure.getMessage());} }
            @Override public void onStep(int frame, double percentage) { try{if(audio!=null)audio.frame(frame);}catch(Exception failure){audioFailure(generation,failure.getMessage());} emit("playing", frame); }
        }); return view;
    }
    private void emit(String state, int frame) {
        if (disposed) return; LynxCustomEvent event = new LynxCustomEvent(getSign(), "svgastate");
        event.addDetail("state", state); event.addDetail("generation", generation); if (frame >= 0) event.addDetail("frame", frame);
        getLynxContext().getEventEmitter().sendCustomEvent(event);
    }
    private void audioFailure(int ticket,String message){audioFailure(ticket,null,message);}
    private void audioFailure(int ticket,MizarSvgaAudio owner,String message){MAIN.post(()->{if(ticket!=generation||disposed||owner!=null&&owner!=audio&&owner!=pendingAudio)return;mView.pauseAnimation();try{if(audio!=null)audio.pause();}catch(Exception ignored){}LynxCustomEvent event=new LynxCustomEvent(getSign(),"svgastate");event.addDetail("state","error");event.addDetail("generation",generation);event.addDetail("code","MEDIA_ERROR");event.addDetail("message",message==null?"SVGA audio output failed.":message);getLynxContext().getEventEmitter().sendCustomEvent(event);});}
    private void settleSlot(){if(leased&&!decoding&&movie==null&&audio==null&&pendingAudio==null){leased=false;SLOTS.decrementAndGet();QUARANTINED.remove(this);}}
    private void clearEntity() throws Exception {
        if(pendingAudio!=null)pendingAudio.retire();
        try{mView.stopAnimation(true);mView.setVideoItem(null);if(movie!=null){movie.clear();movie=null;}if(audio!=null){audio.release();audio=null;}if(!decoding&&pendingAudio!=null){pendingAudio.release();pendingAudio=null;}}
        catch(Exception failure){QUARANTINED.add(this);throw failure;}settleSlot();
    }
    private void settleCleanupReplies(String failure){if(decoding)return;for(Callback done:new java.util.ArrayList<>(cleanupReplies))reply(done,failure,failure==null?null:"Owned SVGA cleanup failed; native lease retained.");cleanupReplies.clear();}
    private interface AudioStart {void start(SvgaAudioTimeline.Completion complete);}
    private void audioCommand(Callback callback,int ticket,AudioStart command,Runnable visual){
        audioCommand(callback,ticket,command,visual,null);
    }
    private void audioCommand(Callback callback,int ticket,AudioStart command,Runnable visual,JavaOnlyMap info){
        final MizarSvgaAudio owner=audio;
        java.util.concurrent.atomic.AtomicBoolean once=new java.util.concurrent.atomic.AtomicBoolean();
        command.start(error->{if(!once.compareAndSet(false,true))return;if(error==null&&(disposed||generation!=ticket||audio!=owner))error="CANCELLED";
            if(error==null)try{visual.run();}catch(RuntimeException failure){error="MEDIA_ERROR";audioFailure(ticket,"SVGA visual playback failed.");}
            reply(callback,error,error==null?null:"SVGA scene/sound operation did not complete.",info);});
    }
    private void decodedCleanup(SVGAVideoEntity result,MizarSvgaAudio sounds,Callback callback,String code){
        decoding=false;if(result!=null)movie=result;pendingAudio=audio==sounds?null:sounds;
        try{clearEntity();settleCleanupReplies(null);reply(callback,code,"Native SVGA scene/sound did not load.");}
        catch(Exception cleanupFailure){QUARANTINED.add(this);settleCleanupReplies("MEDIA_ERROR");reply(callback,"MEDIA_ERROR","Owned SVGA cleanup failed; native lease retained.");}
    }
    @LynxUIMethod
    public void mizarSvga(ReadableMap args, Callback callback) {
        try {
            String action = args.getString("action"); int next = args.getInt("generation");
            if (next < generation || disposed && !"dispose".equals(action)) { reply(callback, "CANCELLED", "Stale SVGA command."); return; }
            if ("dispose".equals(action)) { disposed = true; generation = next; clearEntity();if(decoding){cleanupReplies.add(callback);return;} reply(callback, null, null); return; }
            generation = next;
            if ("stop".equals(action)) { mView.stopAnimation(!args.hasKey("clear") || args.getBoolean("clear"));if(pendingAudio!=null)pendingAudio.retire();if(audio!=null)audio.pause();if(decoding){cleanupReplies.add(callback);return;}reply(callback, null, null); return; }
            if (!"load".equals(action)) {
                if (movie == null) { reply(callback, "INVALID_ARGUMENT", "Load SVGA before playback."); return; }
                if ("play".equals(action)){boolean reverse=args.hasKey("reverse")&&args.getBoolean("reverse");if(audio!=null){audioCommand(callback,next,done->audio.start(reverse?movie.getFrames()-1:0,reverse,done),()->mView.startAnimation(null,reverse));return;}mView.startAnimation(null,reverse);}
                else if ("pause".equals(action)){mView.pauseAnimation();if(audio!=null)audio.pause();}
                else if ("audio".equals(action)){if(audio!=null){audioCommand(callback,next,done->audio.configure(args,done),()->{});return;}}
                else if ("seek".equals(action)) { int frame = args.getInt("frame"); if (frame < 0 || frame >= movie.getFrames()) throw new IllegalArgumentException();boolean play=args.hasKey("play")&&args.getBoolean("play");if(audio!=null){if(play){audioCommand(callback,next,done->audio.start(frame,false,done),()->mView.stepToFrame(frame,true));return;}audio.pause();}mView.stepToFrame(frame,play); }
                else { reply(callback, "UNSUPPORTED", "Unknown SVGA action."); return; }
                reply(callback, null, null); return;
            }
            if (decoding) { reply(callback, "RESOURCE_EXHAUSTED", "Previous native SVGA decoding is active."); return; }
            boolean prepare = args.hasKey("sourceBase64");
            String encoded = args.getString(prepare ? "sourceBase64" : "inflatedBase64");
            if (encoded == null || encoded.isEmpty() || encoded.length() > 4 * ((SCENE_BYTES + 2) / 3)) throw new IllegalArgumentException();
            final boolean autoplay=args.getBoolean("autoPlay");final double rawLoops=args.getDouble("loops");
            if(Double.isNaN(rawLoops)||Double.isInfinite(rawLoops)||rawLoops!=(int)rawLoops||rawLoops<0||rawLoops>1000)throw new IllegalArgumentException();
            final int loops=(int)rawLoops;final double rawVolume=args.hasKey("volume")?args.getDouble("volume"):1;
            if(Double.isNaN(rawVolume)||Double.isInfinite(rawVolume)||rawVolume<0||rawVolume>1)throw new IllegalArgumentException();
            clearEntity(); if (SLOTS.incrementAndGet() > 4) { SLOTS.decrementAndGet(); reply(callback, "RESOURCE_EXHAUSTED", "Native SVGA entity budget exceeded."); return; }
            leased = true; decoding = true; final int ticket = next;
            final MizarSvgaAudio[] ownerRef=new MizarSvgaAudio[1];
            final MizarSvgaAudio sounds=new MizarSvgaAudio(message->audioFailure(ticket,ownerRef[0],message));ownerRef[0]=sounds;pendingAudio=sounds;
            try{WORK.execute(() -> {
                SVGAVideoEntity entity = null;
                try {
                    final JavaOnlyMap info;
                    final ReadableMap track;
                    final byte[] data;
                    if (prepare) {
                        byte[] packet = prepareSource(encoded);
                        if (packet == null) {
                            MAIN.post(() -> decodedCleanup(null,sounds,callback,disposed||generation!=ticket?"CANCELLED":"SVGA_PORTABLE"));
                            return;
                        }
                        int length = java.nio.ByteBuffer.wrap(packet).order(java.nio.ByteOrder.LITTLE_ENDIAN).getInt();
                        if (length <= 0 || length > 2097152 || length + 4 >= packet.length) throw new IllegalArgumentException();
                        JSONObject metadata = new JSONObject(new String(packet,4,length,java.nio.charset.StandardCharsets.US_ASCII));
                        info = fields(metadata.getJSONObject("info"));
                        track = audioPacket(metadata.getJSONObject("audio"));
                        data = java.util.Arrays.copyOfRange(packet, 4 + length, packet.length);
                    } else {
                        info = null;
                        track = args.hasKey("audio") ? args.getMap("audio") : null;
                        data = decodeVisual(encoded);
                    }
                    if (data.length == 0 || data.length > SCENE_BYTES) throw new IllegalArgumentException();
                    MovieEntity proto = MovieEntity.ADAPTER.decode(data); validate(proto);sounds.prepare(track,proto.params.fps,proto.params.frames,args.hasKey("muted")&&args.getBoolean("muted"),(float)rawVolume);
                    entity = new SVGAVideoEntity(proto, new File(mView.getContext().getCacheDir(), "mizar-svga-memory-" + UUID.randomUUID()));
                    SVGAVideoEntity result = entity;
                    MAIN.post(() -> { decoding = false;
                        if (disposed || generation != ticket) { decodedCleanup(result,sounds,callback,"CANCELLED");return; }
                        try{movie=result;audio=sounds;pendingAudio=null;mView.setLoops(loops);mView.setVideoItem(result);
                            if(autoplay)audioCommand(callback,ticket,done->audio.start(0,false,done),()->mView.startAnimation(),info);
                            else{mView.stepToFrame(0,false);reply(callback,null,null,info);}
                        }catch(Exception failure){decodedCleanup(result,sounds,callback,"MEDIA_ERROR");}
                    });
                }catch(OutOfMemoryError exhausted){SVGAVideoEntity result=entity;MAIN.post(()->decodedCleanup(result,sounds,callback,"RESOURCE_EXHAUSTED"));}
                catch(Exception failure){SVGAVideoEntity result=entity;MAIN.post(()->decodedCleanup(result,sounds,callback,disposed||generation!=ticket?"CANCELLED":"MEDIA_ERROR"));}
            });}catch(RuntimeException queueFailure){decoding=false;clearEntity();reply(callback,"RESOURCE_EXHAUSTED","Native SVGA decoding worker is unavailable.");}
        } catch (IllegalArgumentException invalid) { reply(callback,"INVALID_ARGUMENT","Invalid native SVGA command."); }catch(Exception failure){reply(callback,"MEDIA_ERROR","Native SVGA command or owned cleanup failed.");}
    }
    private static void validate(MovieEntity proto) {
        if (proto.params == null || proto.params.viewBoxWidth == null || proto.params.viewBoxHeight == null || Float.isNaN(proto.params.viewBoxWidth) || Float.isInfinite(proto.params.viewBoxWidth) || Float.isNaN(proto.params.viewBoxHeight) || Float.isInfinite(proto.params.viewBoxHeight) || proto.params.viewBoxWidth < 1 || proto.params.viewBoxHeight < 1 || proto.params.viewBoxWidth > 2048 || proto.params.viewBoxHeight > 2048 || proto.params.viewBoxWidth*proto.params.viewBoxHeight>4L*1024*1024 || proto.params.fps==null || proto.params.fps<1 || proto.params.fps>60 || proto.params.frames == null || proto.params.frames < 1 || proto.params.frames > 1200 || proto.sprites.size() > 640 || proto.images.size() > 512 || (long)proto.sprites.size() * proto.params.frames > 100000 || !proto.audios.isEmpty()) throw new IllegalArgumentException();
        int layerFrames = 0;
        for (com.opensource.svgaplayer.proto.SpriteEntity sprite : proto.sprites) {
            if (sprite.frames.size() > 1200 || (layerFrames += sprite.frames.size()) > 100000) throw new IllegalArgumentException();
        }
        long pixels = 0;
        for (Map.Entry<String, okio.ByteString> entry : proto.images.entrySet()) {
            if (!entry.getKey().matches("[A-Za-z0-9_.-]{1,128}") || entry.getKey().contains("..")) throw new IllegalArgumentException();
            byte[] image = entry.getValue().toByteArray(); BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(image, 0, image.length, bounds);
            if (!java.util.Arrays.asList("image/png","image/jpeg").contains(bounds.outMimeType) || bounds.outWidth < 1 || bounds.outHeight < 1 || bounds.outWidth > 2048 || bounds.outHeight > 2048 || (pixels += (long)bounds.outWidth * bounds.outHeight) > 24L * 1024 * 1024) throw new IllegalArgumentException();
        }
    }
    private static void reply(Callback callback, String code, String message) {
        reply(callback,code,message,null);
    }
    private static void reply(Callback callback, String code, String message, JavaOnlyMap info) {
        com.lynx.react.bridge.JavaOnlyMap envelope = new com.lynx.react.bridge.JavaOnlyMap();
        if (code != null) { com.lynx.react.bridge.JavaOnlyMap error = new com.lynx.react.bridge.JavaOnlyMap(); error.putString("code", code); error.putString("message", message); envelope.putMap("error", error); }
        else if (info != null) envelope.putMap("data", info);
        else envelope.putNull("data");
        try{if(callback!=null)callback.invoke(0, envelope);}catch(RuntimeException ignored){/* Dead JS cannot interrupt actual resource settlement. */}
    }
    @Override public void destroy() { disposed=true;generation++;try{clearEntity();}catch(Exception failure){QUARANTINED.add(this);android.util.Log.w("MizarSVGA","Owned cleanup failed; native slot retained",failure);}mView.setCallback(null);super.destroy(); }
    public static Behavior behavior() { return new Behavior("mizar-svga", false) { @Override public LynxUI createUI(LynxContext context) { return new MizarSvgaUI(context); } }; }
}
