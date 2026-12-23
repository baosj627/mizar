package org.mizar.playground;
import java.util.*;

/** Private field-scoped leases. A caller ID never identifies another native owner. */
final class MizarWindowControlPolicy {
    static final List<String> OPERATIONS=Arrays.asList("getWindowControlCapabilities","getSystemBars","setSystemBars","restoreSystemBars","getScreenOrientation","lockScreenOrientation","restoreScreenOrientation");
    static final class Failure extends Exception{final String code;Failure(String code){super("Owned window control did not complete.");this.code=code;}}
    interface Port{
        boolean alive();boolean foreground();boolean supported(String field);boolean supportsOrientation(String value);boolean immediateRotation();
        Map<String,Object> bars();Map<String,Object> baselineBars();void applyBars(Map<String,Object> fields)throws Exception;
        Object orientationBaseline();String orientation();String orientationPolicy();void applyOrientation(Object value)throws Exception;
    }
    static String id(Object value)throws Failure{if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9_.:-]{1,128}"))throw new Failure("INVALID_ARGUMENT");return (String)value;}
    static void exact(Map<String,?> args,String...fields)throws Failure{if(args==null||args.size()!=fields.length||!args.keySet().containsAll(Arrays.asList(fields)))throw new Failure("INVALID_ARGUMENT");}
    static Map<String,Object> barFields(Map<String,?> args)throws Failure{
        if(args==null||!args.containsKey("ownerId")||args.size()<2||args.size()>3||!Arrays.asList("ownerId","statusBar","navigationBar").containsAll(args.keySet()))throw new Failure("INVALID_ARGUMENT");id(args.get("ownerId"));Map<String,Object> fields=new LinkedHashMap<>();
        for(String bar:Arrays.asList("statusBar","navigationBar")){if(!args.containsKey(bar))continue;Object raw=args.get(bar);if(!(raw instanceof Map))throw new Failure("INVALID_ARGUMENT");Map<?,?> values=(Map<?,?>)raw;if(values.isEmpty()||values.size()>3)throw new Failure("INVALID_ARGUMENT");for(Map.Entry<?,?> entry:values.entrySet()){
            if(!(entry.getKey() instanceof String))throw new Failure("INVALID_ARGUMENT");String key=(String)entry.getKey();Object value=entry.getValue();
            if("style".equals(key)){if(!Arrays.asList("light","dark").contains(value))throw new Failure("INVALID_ARGUMENT");}
            else if("hidden".equals(key)){if(!(value instanceof Boolean))throw new Failure("INVALID_ARGUMENT");}
            else if("color".equals(key)){if(!(value instanceof String)||!((String)value).matches("#[0-9a-fA-F]{6}"))throw new Failure("INVALID_ARGUMENT");}
            else throw new Failure("INVALID_ARGUMENT");fields.put(bar+"."+key,value);
        }}return fields;
    }
    static final class Request{final Owner owner;final String id;final Map<String,Object> bars;final String orientation;boolean failed;Request(Owner owner,String id,Map<String,Object> bars,String orientation){this.owner=owner;this.id=id;this.bars=bars;this.orientation=orientation;}}
    static final class Engine{
        final Port port;final List<Request> requests=new ArrayList<>();final Map<String,Object> barBaseline=new LinkedHashMap<>();Object orientationBaseline;boolean orientationCaptured,poisoned;
        Engine(Port port){this.port=port;}
        Owner owner(){return new Owner(this);}
        Map<String,Object> desiredBars(List<Request> list,Set<String> fields){Map<String,Object> result=new LinkedHashMap<>();for(String field:fields)result.put(field,barBaseline.get(field));for(Request request:list)if(request.bars!=null)for(String field:fields)if(request.bars.containsKey(field))result.put(field,request.bars.get(field));return result;}
        Object desiredOrientation(List<Request> list){Object result=orientationBaseline;for(Request request:list)if(request.orientation!=null)result=request.orientation;return result;}
        void replace(Owner owner,String id,Map<String,Object> bars,String orientation,boolean restoring)throws Failure{
            if(!port.alive())throw new Failure("CANCELLED");if(!restoring&&(!port.foreground()||owner.closed))throw new Failure("CANCELLED");if(!restoring&&poisoned)throw new Failure("SYSTEM_ERROR");
            Request old=null;List<Request> next=new ArrayList<>(requests);for(Request request:requests)if(request.owner==owner&&request.id.equals(id)&&(bars!=null)==(request.bars!=null)){old=request;next.remove(request);break;}
            if(restoring&&poisoned&&(old==null||!old.failed))throw new Failure("SYSTEM_ERROR");
            Set<String> affected=new LinkedHashSet<>();if(old!=null&&old.bars!=null)affected.addAll(old.bars.keySet());if(bars!=null)affected.addAll(bars.keySet());
            if(!restoring){if(owner.ids().size()>=32&&!owner.ids().contains(id))throw new Failure("RESOURCE_EXHAUSTED");if(requests.size()>=128&&old==null)throw new Failure("RESOURCE_EXHAUSTED");
                if(bars!=null){Map<String,Object> snapshot=port.baselineBars();for(String field:bars.keySet()){if(!port.supported(field)||!snapshot.containsKey(field)||snapshot.get(field)==null)throw new Failure("UNSUPPORTED");}for(String field:bars.keySet())if(!barBaseline.containsKey(field))barBaseline.put(field,snapshot.get(field));}
                else {if(!port.supportsOrientation(orientation))throw new Failure("UNSUPPORTED");if(!orientationCaptured){Object baseline=port.orientationBaseline();if(baseline==null)throw new Failure("UNSUPPORTED");orientationBaseline=baseline;orientationCaptured=true;}}
                next.add(new Request(owner,id,bars==null?null:new LinkedHashMap<>(bars),orientation));
            }
            Map<String,Object> previous=desiredBars(requests,affected),desired=desiredBars(next,affected);Object previousOrientation=desiredOrientation(requests);
            try{if(!affected.isEmpty())port.applyBars(desired);else if(old!=null||!restoring)port.applyOrientation(desiredOrientation(next));}
            catch(Exception error){boolean recovered=true;try{if(!affected.isEmpty())port.applyBars(previous);else port.applyOrientation(previousOrientation);}catch(Exception rollback){recovered=false;poisoned=true;}
                if(!recovered){if(old!=null)requests.remove(old);Request failed=new Request(owner,id,affected.isEmpty()?null:desired,affected.isEmpty()?(orientation!=null?orientation:old==null?null:old.orientation):null);failed.failed=true;requests.add(failed);}else prune();throw new Failure("SYSTEM_ERROR");}
            requests.clear();requests.addAll(next);poisoned=false;for(Request request:requests)if(request.failed)poisoned=true;prune();
        }
        void prune(){
            for(String field:new ArrayList<>(barBaseline.keySet())){boolean held=false;for(Request request:requests)if(request.bars!=null&&request.bars.containsKey(field))held=true;if(!held)barBaseline.remove(field);}
            boolean rotationHeld=false;for(Request request:requests)if(request.orientation!=null)rotationHeld=true;if(!rotationHeld){orientationBaseline=null;orientationCaptured=false;}
        }
        void background(){for(int pass=0;pass<2;pass++)for(Request request:new ArrayList<>(requests))try{replace(request.owner,request.id,request.bars==null?null:Collections.emptyMap(),null,true);}catch(Failure ignored){/* Keep failed owned restoration obligations; never fake completion. */}}
    }
    static final class Owner{
        final Engine engine;boolean closed;Owner(Engine engine){this.engine=engine;}
        Set<String> ids(){Set<String> ids=new HashSet<>();for(Request request:engine.requests)if(request.owner==this)ids.add(request.id);return ids;}
        boolean held(String id,boolean bars){for(Request request:engine.requests)if(request.owner==this&&request.id.equals(id)&&(request.bars!=null)==bars)return true;return false;}
        void setBars(String id,Map<String,Object> fields)throws Failure{engine.replace(this,id,fields,null,false);}
        void lock(String id,String orientation)throws Failure{engine.replace(this,id,null,orientation,false);}
        boolean restore(String id,boolean bars)throws Failure{if(!held(id,bars))return false;engine.replace(this,id,bars?Collections.emptyMap():null,null,true);return true;}
        void dispose(){closed=true;for(Request request:new ArrayList<>(engine.requests))if(request.owner==this)try{restore(request.id,request.bars!=null);}catch(Failure ignored){/* Retain only this owner's failed obligations until host cleanup retries. */}}
    }
}
