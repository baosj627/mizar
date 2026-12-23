package org.mizar.playground;

import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Test;
import static org.junit.Assert.*;

public class MizarAppStateEventsTest {
    @Test public void initialReadDoesNotInventForeground(){MizarAppStateEvents activity=new MizarAppStateEvents(()->1234L);assertEquals("unknown",activity.snapshot().get("state"));assertEquals("android-activity",activity.snapshot().get("source"));assertEquals(1234L,activity.snapshot().get("timestamp"));}
    @Test public void realLifecycleUpdatesOwnStateAndTransitionTime(){AtomicLong clock=new AtomicLong(100);MizarAppStateEvents activity=new MizarAppStateEvents(clock::get);
        for(String state:new String[]{"foreground","inactive","background","foreground","unknown"}){clock.addAndGet(20);activity.transition(state);assertEquals(state,activity.snapshot().get("state"));assertEquals(clock.get(),activity.snapshot().get("timestamp"));}
    }
    @Test public void registrationsReceiveCurrentInitialSnapshotNotColdLaunchArguments()throws Exception{MizarAppStateEvents activity=new MizarAppStateEvents(()->200L);activity.transition("background");List<Map<String,Object>> events=new ArrayList<>();
        MizarAppStateEvents.Owner owner=activity.owner((source,id,token,snapshot)->{assertTrue(source.active(id,token));assertEquals("listener",id);events.add(snapshot);});owner.start("listener");assertEquals(1,events.size());assertEquals("background",events.get(0).get("state"));assertEquals(3,events.get(0).size());
    }
    @Test public void payloadsAndIdsAreStrictWithoutUnknownOptions()throws Exception{
        assertNull(MizarAppStateEvents.arguments("getAppState",Collections.emptyMap()));assertEquals("s1",MizarAppStateEvents.arguments("startAppStateListener",Collections.singletonMap("subscriptionId","s1")));
        for(Map<String,Object> args:Arrays.<Map<String,Object>>asList(Collections.emptyMap(),Collections.singletonMap("subscriptionId",null),Collections.singletonMap("subscriptionId",42),Collections.singletonMap("subscriptionId"," "),Collections.singletonMap("subscriptionId","x".repeat(129)),Map.of("subscriptionId","s","foreground",true)))assertThrows(MizarAppStateEvents.Failure.class,()->MizarAppStateEvents.arguments("startAppStateListener",args));
        assertThrows(MizarAppStateEvents.Failure.class,()->MizarAppStateEvents.arguments("getAppState",Collections.singletonMap("subscriptionId","s")));
        assertThrows(IllegalArgumentException.class,()->new MizarAppStateEvents(()->1L).transition("hidden"));
    }
    @Test public void listenerLimitAndDuplicatesArePerRuntimeAndReleaseable()throws Exception{MizarAppStateEvents activity=new MizarAppStateEvents(()->1L);MizarAppStateEvents.Owner owner=activity.owner((a,id,t,s)->{}),other=activity.owner((a,id,t,s)->{});
        for(int i=0;i<32;i++)owner.start("s"+i);assertEquals("RESOURCE_EXHAUSTED",assertThrows(MizarAppStateEvents.Failure.class,()->owner.start("overflow")).code);assertEquals("INVALID_ARGUMENT",assertThrows(MizarAppStateEvents.Failure.class,()->owner.start("s0")).code);
        other.start("s0");owner.stop("s0");owner.stop("s0");owner.start("replacement");owner.close();owner.close();assertEquals("CANCELLED",assertThrows(MizarAppStateEvents.Failure.class,()->owner.start("after")).code);
    }
    @Test public void separateActivitiesNeverCrossDeliver()throws Exception{MizarAppStateEvents a=new MizarAppStateEvents(()->1L),b=new MizarAppStateEvents(()->2L);List<String> first=new ArrayList<>(),second=new ArrayList<>();a.owner((o,id,t,s)->first.add((String)s.get("state"))).start("same-id");b.owner((o,id,t,s)->second.add((String)s.get("state"))).start("same-id");a.transition("foreground");assertEquals(Arrays.asList("unknown","foreground"),first);assertEquals(Collections.singletonList("unknown"),second);b.transition("inactive");assertEquals(Arrays.asList("unknown","inactive"),second);}
    @Test public void stoppedAndReplacedTokensNeverReceiveStaleEvents()throws Exception{MizarAppStateEvents activity=new MizarAppStateEvents(()->1L);List<Long> tokens=new ArrayList<>();MizarAppStateEvents.Owner owner=activity.owner((o,id,t,s)->tokens.add(t));owner.start("s");long first=tokens.get(0);owner.stop("s");owner.start("s");long replacement=tokens.get(1);assertFalse(owner.active("s",first));assertTrue(owner.active("s",replacement));owner.close();assertFalse(owner.active("s",replacement));activity.transition("foreground");assertEquals(2,tokens.size());}
    @Test public void mutationAndThrowingObserverDoNotCorruptHostOrOtherListeners()throws Exception{MizarAppStateEvents activity=new MizarAppStateEvents(()->1L);List<Map<String,Object>> clean=new ArrayList<>();activity.owner((o,id,t,s)->{s.put("state","bad");throw new IllegalStateException("private observer");}).start("bad");activity.owner((o,id,t,s)->clean.add(s)).start("good");activity.snapshot().put("state","bad");activity.transition("foreground");assertEquals("foreground",activity.snapshot().get("state"));assertEquals("foreground",clean.get(1).get("state"));activity.transition("foreground");assertEquals(2,clean.size());}
    @Test public void destructionEmitsUnknownThenRetiresOwnersAndPreservesFinalRead()throws Exception{MizarAppStateEvents activity=new MizarAppStateEvents(()->42L);List<String> states=new ArrayList<>();MizarAppStateEvents.Owner owner=activity.owner((o,id,t,s)->states.add((String)s.get("state")));owner.start("s");activity.transition("foreground");activity.retire();activity.retire();activity.transition("foreground");assertEquals(Arrays.asList("unknown","foreground","unknown"),states);assertEquals("unknown",activity.snapshot().get("state"));assertThrows(MizarAppStateEvents.Failure.class,()->activity.owner((o,id,t,s)->{}));assertThrows(MizarAppStateEvents.Failure.class,()->owner.start("later"));}
}
