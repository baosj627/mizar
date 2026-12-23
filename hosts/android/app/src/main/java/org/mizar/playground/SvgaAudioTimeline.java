package org.mizar.playground;
import java.util.*;

/** Production frame/seek state machine. Only actual player callbacks confirm
 * seek completion. An older seek settles before a newer seek can be issued. */
final class SvgaAudioTimeline {
    interface Player { boolean playing();void pause();void seek(int position,Runnable complete);void start();void volume(float value); }
    interface Completion { void complete(String error); }
    interface Errors { void failed(String message); }
    static final class Cue {
        final String key;final int start,end,offset;
        Cue(String key,int start,int end,int offset){this.key=key;this.start=start;this.end=end;this.offset=offset;}
    }
    static final class Track {
        final String key;final int duration;final Player player;
        Cue active,wanted,inFlightCue;long revision,inFlightRevision;boolean seeking;int desiredPosition;
        Track(String key,int duration,Player player){this.key=key;this.duration=duration;this.player=player;}
    }
    private final List<Track> tracks;private final List<Cue> cues;private final int fps;private final Errors errors;
    private final Set<Track> waiting=new HashSet<>();private boolean playing,muted,closed;private float volume;private int previous=-1;private Completion completion;
    SvgaAudioTimeline(List<Track> tracks,List<Cue> cues,int fps,boolean muted,float volume,Errors errors){
        if(fps<1||fps>60||Float.isNaN(volume)||Float.isInfinite(volume)||volume<0||volume>1)throw new IllegalArgumentException("Invalid sound timeline");
        if(tracks.size()>4||cues.size()>64)throw new IllegalArgumentException("Sound count budget");
        for(Cue cue:cues){Track owner=null;for(Track track:tracks)if(track.key.equals(cue.key))owner=track;
            if(owner==null||cue.start<0||cue.end<=cue.start||cue.offset<0||cue.offset>=owner.duration)throw new IllegalArgumentException("Invalid sound cue");
            for(Cue prior:cues)if(prior!=cue&&prior.key.equals(cue.key)&&cue.start<prior.end&&cue.end>prior.start)throw new IllegalArgumentException("Overlapping sound cue");
        }
        this.tracks=tracks;this.cues=cues;this.fps=fps;this.muted=muted;this.volume=volume;this.errors=errors;
    }
    void start(int frame,boolean reverse,Completion done){
        boolean installed=false;
        try{pause();if(closed){done.complete("CANCELLED");return;}playing=!reverse;completion=done;
            installed=true;
            for(Track track:tracks)if(!muted&&playing&&cue(track,frame)!=null)waiting.add(track);frame(frame);settle();
        }catch(RuntimeException failure){fail("SVGA audio start failed.");if(!installed)done.complete("MEDIA_ERROR");}
    }
    void configure(Boolean nextMuted,Float nextVolume,Completion done){
        if(nextVolume!=null&&(Float.isNaN(nextVolume)||Float.isInfinite(nextVolume)||nextVolume<0||nextVolume>1))throw new IllegalArgumentException("Invalid sound volume");
        boolean resume=playing;int frame=Math.max(0,previous);pause();if(nextMuted!=null)muted=nextMuted;if(nextVolume!=null)volume=nextVolume;
        try{for(Track track:tracks)track.player.volume(muted?0:volume);start(frame,!resume,done);}catch(RuntimeException error){fail("SVGA audio volume failed.");done.complete("MEDIA_ERROR");}
    }
    void pause(){playing=false;cancelCompletion();for(Track track:tracks){track.revision++;track.wanted=null;track.active=null;if(track.player.playing())track.player.pause();}previous=-1;}
    void retire(){closed=true;try{pause();}catch(RuntimeException error){fail("SVGA audio stop failed.");}}
    void frame(int frame){
        if(closed)return;try{
            if(frame<previous){boolean resume=playing;pause();playing=resume;}previous=frame;
            for(Track track:tracks){Cue wanted=playing&&!muted?cue(track,frame):null;
                if(wanted==null){if(track.wanted!=null||track.active!=null){track.revision++;track.wanted=null;track.active=null;if(track.player.playing())track.player.pause();}waiting.remove(track);continue;}
                if(track.wanted!=wanted){track.revision++;track.wanted=wanted;track.active=null;track.desiredPosition=Math.min(track.duration-1,wanted.offset+(int)((frame-wanted.start)*1000L/fps));if(track.player.playing())track.player.pause();}
                if(track.active!=wanted&&!track.seeking)seek(track);
            }settle();
        }catch(RuntimeException error){fail("SVGA audio frame output failed.");}
    }
    private Cue cue(Track track,int frame){for(Cue cue:cues)if(cue.key.equals(track.key)&&frame>=cue.start&&frame<cue.end)return cue;return null;}
    private void seek(Track track){
        if(closed||!playing||muted||track.wanted==null)return;track.seeking=true;track.inFlightRevision=track.revision;track.inFlightCue=track.wanted;
        try{track.player.seek(track.desiredPosition,()->seekCompleted(track));}catch(RuntimeException failure){track.seeking=false;throw failure;}
    }
    private void seekCompleted(Track track){
        if(!track.seeking)return;track.seeking=false;if(closed)return;try{
            if(!playing||muted||track.wanted==null){waiting.remove(track);settle();return;}
            if(track.inFlightRevision!=track.revision||track.inFlightCue!=track.wanted){seek(track);return;}
            track.player.start();track.active=track.wanted;waiting.remove(track);settle();
        }catch(RuntimeException failure){fail("SVGA audio seek/start failed.");}
    }
    private void settle(){if(completion!=null&&waiting.isEmpty()){Completion done=completion;completion=null;done.complete(null);}}
    private void cancelCompletion(){if(completion!=null){Completion done=completion;completion=null;waiting.clear();done.complete("CANCELLED");}}
    void fail(String message){
        playing=false;for(Track track:tracks){track.revision++;track.wanted=null;track.active=null;try{if(track.player.playing())track.player.pause();}catch(RuntimeException ignored){}}
        waiting.clear();Completion done=completion;completion=null;if(done!=null)done.complete("MEDIA_ERROR");errors.failed(message);
    }
}
