package org.mizar.playground;

import android.media.AudioAttributes;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.util.Base64;
import com.lynx.react.bridge.ReadableArray;
import com.lynx.react.bridge.ReadableMap;
import java.io.IOException;
import java.util.*;

/** Owned byte-backed MediaPlayers. API23+, no microphone/network/temp files or
 * global audio session changes. Source bytes outlive failed player release. */
final class MizarSvgaAudio {
    interface ErrorSink { void error(String message); }
    static final class Source extends MediaDataSource {
        private final SvgaAudioBytes backing;Source(byte[] bytes){backing=new SvgaAudioBytes(bytes);}
        @Override public int readAt(long position,byte[] buffer,int offset,int length)throws IOException{return backing.readAt(position,buffer,offset,length);}
        @Override public long getSize()throws IOException{return backing.size();}
        @Override public void close(){backing.sdkClosed();}
        void ownerReleased(){backing.ownerReleased(true);}
    }
    static final class Track { final String key;MediaPlayer player;Source source;Runnable pendingSeek;Track(String key){this.key=key;} }
    private final ArrayList<Track> tracks=new ArrayList<>();private final ErrorSink errors;
    private volatile boolean retired;private SvgaAudioTimeline timeline;
    MizarSvgaAudio(ErrorSink errors){this.errors=errors;}
    void retire(){retired=true;}
    private void active()throws IOException{if(retired)throw new IOException("Sound preparation cancelled");}
    void prepare(ReadableMap packet,int fps,int frames,boolean muted,float volume)throws Exception{
        if(Float.isNaN(volume)||Float.isInfinite(volume)||volume<0||volume>1||fps<1||fps>60||frames<1||frames>1200)throw new IllegalArgumentException("Invalid initial sound settings");
        active();ArrayList<SvgaAudioTimeline.Track> outputs=new ArrayList<>();ArrayList<SvgaAudioTimeline.Cue> cues=new ArrayList<>();
        if(packet==null){timeline=new SvgaAudioTimeline(outputs,cues,fps,muted,volume,errors::error);return;}
        ReadableArray assets=packet.getArray("assets"),input=packet.getArray("cues");
        if(assets==null||input==null||assets.size()>4||input.size()>64)throw new IllegalArgumentException("Invalid sound packet");
        int total=0;Map<String,Track> names=new HashMap<>();Map<String,Integer> durations=new HashMap<>();
        for(int index=0;index<assets.size();index++){
            active();ReadableMap asset=assets.getMap(index);String key=asset.getString("key"),mime=asset.getString("mimeType"),encoded=asset.getString("base64");double declared=asset.getDouble("durationMs");
            if(key==null||!key.matches("[A-Za-z0-9_.-]{1,128}")||key.contains("..")||Arrays.asList("__proto__","constructor","prototype").contains(key)||names.containsKey(key)||!("audio/wav".equals(mime)||"audio/mpeg".equals(mime))||encoded==null||encoded.length()>1398104||encoded.length()%4!=0||!encoded.matches("[A-Za-z0-9+/]*={0,2}")||Double.isNaN(declared)||Double.isInfinite(declared)||declared<=0||declared>120000)throw new IllegalArgumentException("Invalid sound asset");
            byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);total+=bytes.length;if(bytes.length<12||total>1024*1024)throw new IllegalArgumentException("Sound byte budget");
            boolean wav=bytes[0]=='R'&&bytes[1]=='I'&&bytes[2]=='F'&&bytes[3]=='F'&&bytes[8]=='W'&&bytes[9]=='A'&&bytes[10]=='V'&&bytes[11]=='E';
            boolean mp3=bytes[0]=='I'&&bytes[1]=='D'&&bytes[2]=='3'||(bytes[0]&255)==255&&((bytes[1]&255)&224)==224;
            if("audio/wav".equals(mime)?!wav:!mp3)throw new IllegalArgumentException("Sound MIME differs from content");
            Track track=new Track(key);track.source=new Source(bytes);track.player=new MediaPlayer();tracks.add(track);names.put(key,track);
            track.player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            track.player.setOnErrorListener((player,what,extra)->{if(timeline!=null)timeline.fail("SVGA audio output failed.");else errors.error("SVGA audio preparation failed.");return true;});
            track.player.setOnSeekCompleteListener(player->{Runnable complete=track.pendingSeek;track.pendingSeek=null;if(complete!=null)complete.run();});
            track.player.setDataSource(track.source);track.player.prepare();active();
            int duration=track.player.getDuration();if(duration<=0||duration>120000)throw new IOException("Decoded sound duration exceeds 120 seconds");
            MediaPlayer.TrackInfo[] infos=track.player.getTrackInfo();boolean audio=false;
            if(infos!=null)for(MediaPlayer.TrackInfo info:infos){if(info.getTrackType()==MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO)throw new IOException("SVGA sound contains video");if(info.getTrackType()==MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO)audio=true;}
            if(!audio)throw new IOException("SVGA source has no actual audio track");
            durations.put(key,duration);track.player.setVolume(muted?0:volume,muted?0:volume);
            outputs.add(new SvgaAudioTimeline.Track(key,duration,new SvgaAudioTimeline.Player(){
                public boolean playing(){return track.player!=null&&track.player.isPlaying();}
                public void pause(){track.player.pause();}
                public void seek(int position,Runnable complete){track.pendingSeek=complete;try{track.player.seekTo(position);}catch(RuntimeException failure){track.pendingSeek=null;throw failure;}}
                public void start(){track.player.start();}
                public void volume(float value){track.player.setVolume(value,value);}
            }));
        }
        for(int index=0;index<input.size();index++){
            ReadableMap value=input.getMap(index);String key=value.getString("key");int start=integer(value,"startFrame"),end=integer(value,"endFrame"),offset=integer(value,"startTimeMs");
            if(!names.containsKey(key)||start<0||end<=start||end>frames||offset<0||offset>=durations.get(key))throw new IllegalArgumentException("Invalid sound cue");
            for(SvgaAudioTimeline.Cue prior:cues)if(prior.key.equals(key)&&start<prior.end&&end>prior.start)throw new IllegalArgumentException("Overlapping sound cues");
            cues.add(new SvgaAudioTimeline.Cue(key,start,end,offset));
        }
        timeline=new SvgaAudioTimeline(outputs,cues,fps,muted,volume,errors::error);active();
    }
    private static int integer(ReadableMap value,String name){double number=value.getDouble(name);if(Double.isNaN(number)||Double.isInfinite(number)||number!=(int)number)throw new IllegalArgumentException("Invalid sound cue integer");return (int)number;}
    void pause(){if(timeline!=null)timeline.pause();}
    void start(int frame,boolean reverse,SvgaAudioTimeline.Completion done){if(retired||timeline==null){done.complete("CANCELLED");return;}timeline.start(frame,reverse,done);}
    void configure(ReadableMap options,SvgaAudioTimeline.Completion done){
        Boolean muted=options.hasKey("muted")?options.getBoolean("muted"):null;Float volume=null;
        if(options.hasKey("volume")){double number=options.getDouble("volume");if(Double.isNaN(number)||Double.isInfinite(number)||number<0||number>1)throw new IllegalArgumentException("Invalid sound volume");volume=(float)number;}
        if(retired||timeline==null){done.complete("CANCELLED");return;}timeline.configure(muted,volume,done);
    }
    void frame(int frame){if(timeline!=null&&!retired)timeline.frame(frame);}
    void release()throws Exception{
        retired=true;if(timeline!=null)timeline.retire();Exception failure=null;
        for(Track track:new ArrayList<>(tracks))try{
            if(track.player!=null){track.player.release();track.player=null;}
            // Synchronized close waits for actual entered readAt. Failed
            // MediaPlayer.release never clears bytes still owned by the SDK.
            if(track.source!=null){track.source.ownerReleased();track.source=null;}
            track.pendingSeek=null;tracks.remove(track);
        }catch(Exception error){failure=error;}
        if(failure!=null)throw failure;
    }
    boolean empty(){return tracks.isEmpty();}
}
