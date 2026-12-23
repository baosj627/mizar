package org.mizar.playground;

import java.util.*;

/** One actual Activity's state and runtime-owned observers, never the local JS/page event bus. */
final class MizarAppStateEvents {
    static final Set<String> OPERATIONS=Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "getAppState","startAppStateListener","stopAppStateListener")));
    interface Sink { void emit(Owner owner,String id,long generation,Map<String,Object> snapshot); }
    interface Clock { long now(); }
    static final class Failure extends Exception{
        final String code;Failure(String code,String message){super(message);this.code=code;}
    }
    private final Clock clock;
    private final Set<Owner> owners=new LinkedHashSet<>();
    private String state="unknown";private long timestamp;private boolean retired;
    MizarAppStateEvents(Clock clock){this.clock=clock;timestamp=clock.now();}
    static String arguments(String action,Map<String,Object> args)throws Failure{
        if(args==null || !OPERATIONS.contains(action))throw invalid();
        if("getAppState".equals(action)){if(!args.isEmpty())throw invalid();return null;}
        if(args.size()!=1 || !(args.get("subscriptionId") instanceof String))throw invalid();
        String id=(String)args.get("subscriptionId");if(!id.matches("[A-Za-z0-9_.:-]{1,128}"))throw invalid();return id;
    }
    private static Failure invalid(){return new Failure("INVALID_ARGUMENT","Invalid application state arguments.");}
    synchronized Map<String,Object> snapshot(){Map<String,Object> result=new LinkedHashMap<>();result.put("state",state);result.put("source","android-activity");result.put("timestamp",timestamp);return result;}
    synchronized Owner owner(Sink sink)throws Failure{
        if(retired)throw new Failure("CANCELLED","Application window disposed.");Owner owner=new Owner(sink);owners.add(owner);return owner;
    }
    void transition(String next){
        if(!Arrays.asList("foreground","inactive","background","unknown").contains(next))throw new IllegalArgumentException("Invalid Activity state");
        List<Emission> pending=new ArrayList<>();
        synchronized(this){
            if(retired || state.equals(next))return;state=next;timestamp=clock.now();Map<String,Object> snapshot=snapshot();
            for(Owner owner:owners)for(Map.Entry<String,Long> id:owner.ids.entrySet())pending.add(new Emission(owner,id.getKey(),id.getValue(),snapshot));
        }
        for(Emission event:pending)event.deliver();
    }
    void retire(){
        transition("unknown");synchronized(this){retired=true;for(Owner owner:new ArrayList<>(owners))owner.close();owners.clear();}
    }
    private final class Emission{
        final Owner owner;final String id;final long generation;final Map<String,Object> snapshot;
        Emission(Owner owner,String id,long generation,Map<String,Object> snapshot){this.owner=owner;this.id=id;this.generation=generation;this.snapshot=snapshot;}
        void deliver(){
            if(!owner.active(id,generation))return;
            try{owner.sink.emit(owner,id,generation,new LinkedHashMap<>(snapshot));}catch(RuntimeException ignored){/* Dead observers cannot affect OS lifecycle or other owners. */}
        }
    }
    final class Owner implements AutoCloseable{
        private final Sink sink;private final Map<String,Long> ids=new LinkedHashMap<>();private long generation;private boolean closed;
        Owner(Sink sink){this.sink=sink;}
        void start(String id)throws Failure{
            if(id==null || !id.matches("[A-Za-z0-9_.:-]{1,128}"))throw invalid();
            Emission initial;
            synchronized(MizarAppStateEvents.this){
                if(closed || retired)throw new Failure("CANCELLED","Application state owner disposed.");
                if(ids.containsKey(id))throw new Failure("INVALID_ARGUMENT","Application state subscription is already active.");
                if(ids.size()>=32)throw new Failure("RESOURCE_EXHAUSTED","Application state owner exceeds its listener budget.");
                long token=++generation;ids.put(id,token);initial=new Emission(this,id,token,snapshot());
            }
            initial.deliver();
        }
        void stop(String id){synchronized(MizarAppStateEvents.this){ids.remove(id);}}
        boolean active(String id,long token){synchronized(MizarAppStateEvents.this){return !closed && !retired && Objects.equals(ids.get(id),token);}}
        @Override public void close(){synchronized(MizarAppStateEvents.this){if(closed)return;closed=true;ids.clear();owners.remove(this);}}
    }
}
