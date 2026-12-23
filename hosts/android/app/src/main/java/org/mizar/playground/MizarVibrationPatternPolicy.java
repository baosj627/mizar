package org.mizar.playground;
import java.util.*;
/** Pure bounded policy; it never accesses hardware or dispatches a vibration. */
final class MizarVibrationPatternPolicy {
    static final class Segment { final long duration; final Double intensity; Segment(long duration, Double intensity){this.duration=duration;this.intensity=intensity;} }
    static List<Segment> normalize(Map<String,Object> args) {
        if (args==null || args.size()!=1 || !args.containsKey("segments") || !(args.get("segments") instanceof List)) throw new IllegalArgumentException("Invalid vibration pattern");
        List<?> entries=(List<?>)args.get("segments"); if(entries.isEmpty()||entries.size()>16)throw new IllegalArgumentException("Invalid vibration pattern");
        List<Segment> result=new ArrayList<>();long total=0;boolean pulse=false;
        for(Object entry:entries){
            if(!(entry instanceof Map))throw new IllegalArgumentException("Invalid vibration segment");Map<?,?> raw=(Map<?,?>)entry;
            for(Object key:raw.keySet())if(!"duration".equals(key)&&!"intensity".equals(key))throw new IllegalArgumentException("Invalid vibration segment");
            Object duration=raw.get("duration"),intensity=raw.get("intensity");
            if(!(duration instanceof Number))throw new IllegalArgumentException("Invalid vibration duration");double ms=((Number)duration).doubleValue();
            if(Double.isNaN(ms)||Double.isInfinite(ms)||ms!=Math.floor(ms)||ms<1||ms>1000)throw new IllegalArgumentException("Invalid vibration duration");
            Double amplitude=null;if(raw.containsKey("intensity")){if(!(intensity instanceof Number))throw new IllegalArgumentException("Invalid vibration intensity");amplitude=((Number)intensity).doubleValue();if(Double.isNaN(amplitude)||Double.isInfinite(amplitude)||amplitude<0||amplitude>1)throw new IllegalArgumentException("Invalid vibration intensity");}
            total+=(long)ms;pulse|=amplitude==null||amplitude>0;result.add(new Segment((long)ms,amplitude));
        }
        if(total>1000||!pulse)throw new IllegalArgumentException("Invalid vibration total");return Collections.unmodifiableList(result);
    }
    static boolean requiresIntensity(List<Segment> segments){for(Segment segment:segments)if(segment.intensity!=null&&segment.intensity>0)return true;return false;}
    static int amplitude(Segment segment){return segment.intensity==null?-1:segment.intensity==0?0:Math.max(1,(int)Math.round(segment.intensity*255));}
}
