package org.mizar.playground;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

/** Production seek state machine driven by real asynchronous player-port receipts. */
public final class SvgaAudioTimelineTest {
    static final class Player implements SvgaAudioTimeline.Player {
        int starts,seeks,pauses,position;float volume;boolean playing,failStart;Runnable seek;
        public boolean playing(){return playing;}public void pause(){pauses++;playing=false;}
        public void seek(int position,Runnable complete){assertNull("physical seeks may not overlap",seek);this.position=position;seeks++;seek=complete;}
        public void start(){if(failStart)throw new IllegalStateException("codec start failed");starts++;playing=true;}
        public void volume(float value){volume=value;}
        void completeSeek(){Runnable done=seek;assertNotNull(done);seek=null;done.run();}
    }
    static SvgaAudioTimeline timeline(Player player,List<String> errors){return new SvgaAudioTimeline(List.of(new SvgaAudioTimeline.Track("tone",10000,player)),List.of(new SvgaAudioTimeline.Cue("tone",0,30,100),new SvgaAudioTimeline.Cue("tone",40,60,200)),30,false,1,errors::add);}
    @Test public void startWaitsForActualSeekReceiptThenStartsAndAcksOnce(){Player p=new Player();List<String> errors=new ArrayList<>(),done=new ArrayList<>();SvgaAudioTimeline t=timeline(p,errors);t.start(3,false,done::add);assertEquals(200,p.position);assertEquals(0,p.starts);assertTrue(done.isEmpty());p.completeSeek();assertEquals(1,p.starts);assertEquals(Arrays.asList((String)null),done);t.frame(4);t.frame(5);assertEquals(1,p.seeks);assertTrue(errors.isEmpty());}
    @Test public void pauseBeforeLateSeekNeverStartsSound(){Player p=new Player();List<String> done=new ArrayList<>();SvgaAudioTimeline t=timeline(p,new ArrayList<>());t.start(0,false,done::add);t.pause();assertEquals(List.of("CANCELLED"),done);p.completeSeek();assertEquals(0,p.starts);assertEquals(1,done.size());}
    @Test public void sameGenerationPauseCancelsPendingVisualStartCallback(){Player p=new Player();SvgaAudioTimeline t=timeline(p,new ArrayList<>());int[] visualStarts={0};t.start(0,false,error->{if(error==null)visualStarts[0]++;});t.pause();p.completeSeek();assertEquals(0,visualStarts[0]);assertEquals(0,p.starts);}
    @Test public void newSeekWaitsForOldSeekThenUsesOnlyNewFrame(){Player p=new Player();List<String> first=new ArrayList<>(),second=new ArrayList<>();SvgaAudioTimeline t=timeline(p,new ArrayList<>());t.start(0,false,first::add);t.start(15,false,second::add);assertEquals(List.of("CANCELLED"),first);assertEquals(1,p.seeks);p.completeSeek();assertEquals(0,p.starts);assertEquals(2,p.seeks);assertEquals(600,p.position);assertTrue(second.isEmpty());p.completeSeek();assertEquals(1,p.starts);assertEquals(Arrays.asList((String)null),second);}
    @Test public void retiredLateReceiptCannotPlayOrAcknowledgeNewWork(){Player p=new Player();List<String> done=new ArrayList<>();SvgaAudioTimeline t=timeline(p,new ArrayList<>());t.start(0,false,done::add);t.retire();p.completeSeek();assertEquals(0,p.starts);assertEquals(List.of("CANCELLED"),done);List<String> later=new ArrayList<>();t.start(0,false,later::add);assertEquals(List.of("CANCELLED"),later);}
    @Test public void actualStartFailureFailsThePendingNativeCommandAndState(){Player p=new Player();p.failStart=true;List<String> errors=new ArrayList<>(),done=new ArrayList<>();SvgaAudioTimeline t=timeline(p,errors);t.start(0,false,done::add);p.completeSeek();assertEquals(List.of("MEDIA_ERROR"),done);assertEquals(1,errors.size());assertFalse(p.playing);}
    @Test public void automaticCueFailureStillSurfacesTypedStateWithoutCommand(){Player p=new Player();List<String> errors=new ArrayList<>();SvgaAudioTimeline t=timeline(p,errors);t.start(30,false,error->assertNull(error));p.failStart=true;t.frame(40);p.completeSeek();assertEquals(1,errors.size());assertEquals(0,p.starts);}
    @Test public void muteUnmuteAndReverseNeverInventReverseAudio(){Player p=new Player();SvgaAudioTimeline t=timeline(p,new ArrayList<>());t.start(0,false,error->assertNull(error));p.completeSeek();List<String> muted=new ArrayList<>();t.configure(true,.4f,muted::add);assertEquals(Arrays.asList((String)null),muted);assertEquals(0,p.volume,0);assertFalse(p.playing);List<String> unmuted=new ArrayList<>();t.configure(false,null,unmuted::add);assertTrue(unmuted.isEmpty());assertEquals(.4f,p.volume,0);p.completeSeek();assertEquals(2,p.starts);t.start(29,true,error->assertNull(error));assertFalse(p.playing);assertEquals(2,p.seeks);t.frame(20);assertEquals(2,p.starts);}
    @Test public void loopAndCueEndUseActualFrameAndDoNotRestartEveryFrame(){Player p=new Player();SvgaAudioTimeline t=timeline(p,new ArrayList<>());t.start(0,false,error->assertNull(error));p.completeSeek();t.frame(29);assertEquals(1,p.starts);t.frame(30);assertFalse(p.playing);t.frame(0);assertEquals(2,p.seeks);assertEquals(1,p.starts);p.completeSeek();assertEquals(2,p.starts);}
    @Test public void volumeAndOverlapAreRejectedByProductionHelper(){Player p=new Player();try{new SvgaAudioTimeline(List.of(new SvgaAudioTimeline.Track("x",10000,p)),List.of(),30,false,Float.NaN,error->{});fail();}catch(IllegalArgumentException expected){}
        for(int fps:new int[]{1,24,25,48,60})new SvgaAudioTimeline(List.of(),List.of(),fps,false,1,error->{});
        try{new SvgaAudioTimeline(List.of(),List.of(),61,false,1,error->{});fail();}catch(IllegalArgumentException expected){}
        try{new SvgaAudioTimeline(List.of(new SvgaAudioTimeline.Track("x",10000,p)),List.of(new SvgaAudioTimeline.Cue("x",0,10,0),new SvgaAudioTimeline.Cue("x",5,20,0)),30,false,1,error->{});fail();}catch(IllegalArgumentException expected){}
        SvgaAudioTimeline t=timeline(p,new ArrayList<>());try{t.configure(false,2f,error->{});fail();}catch(IllegalArgumentException expected){}assertEquals(0,p.seeks);
    }
    @Test public void sdkCloseAndReleaseFailureRetainActualBackingBytesUntilOwnerReceipt()throws Exception{
        SvgaAudioBytes bytes=new SvgaAudioBytes(new byte[]{1,2,3});bytes.sdkClosed();bytes.ownerReleased(false);assertEquals(3,bytes.size());byte[] out=new byte[4];assertEquals(2,bytes.readAt(1,out,1,3));assertEquals(2,out[1]);assertEquals(-1,bytes.readAt(3,out,0,1));bytes.ownerReleased(true);try{bytes.size();fail();}catch(java.io.IOException expected){}try{bytes.readAt(0,out,0,1);fail();}catch(java.io.IOException expected){}
    }
}
