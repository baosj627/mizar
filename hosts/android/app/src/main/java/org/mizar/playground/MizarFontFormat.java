package org.mizar.playground;
import java.util.*;
/** Bounded SFNT directory/mandatory-table validation, not a full font sanitizer
 * or a font-license check. The OS font parser must additionally accept it.
 */
final class MizarFontFormat {
    static long u32(byte[] b,int i){return ((long)(b[i]&255)<<24)|((long)(b[i+1]&255)<<16)|((long)(b[i+2]&255)<<8)|(b[i+3]&255);}
    static int u16(byte[] b,int i){return ((b[i]&255)<<8)|(b[i+1]&255);}
    static String validate(byte[] b)throws IllegalArgumentException{
        if(b==null||b.length<12||b.length>2097152)throw new IllegalArgumentException();long magic=u32(b,0);String format=magic==0x00010000L?"ttf":magic==0x4f54544fL?"otf":null;if(format==null)throw new IllegalArgumentException();int count=u16(b,4),end=12+16*count;if(count<1||count>128||end>b.length)throw new IllegalArgumentException();Map<String,int[]> tables=new HashMap<>();List<int[]> spans=new ArrayList<>();
        for(int i=0;i<count;i++){int base=12+16*i;String tag=new String(b,base,4,java.nio.charset.StandardCharsets.US_ASCII);long start=u32(b,base+8),size=u32(b,base+12);if(!tag.matches("[ -~]{4}")||tables.containsKey(tag)||size<1||start<end||(start&3)!=0||start>b.length||size>b.length-start)throw new IllegalArgumentException();int[] span={(int)start,(int)(start+size)};for(int[] before:spans)if(span[0]<before[1]&&before[0]<span[1])throw new IllegalArgumentException();spans.add(span);tables.put(tag,new int[]{(int)start,(int)size});}
        for(String tag:Arrays.asList("head","maxp","cmap","name","hhea","hmtx"))if(!tables.containsKey(tag))throw new IllegalArgumentException();int[] head=tables.get("head"),maxp=tables.get("maxp"),cmap=tables.get("cmap"),name=tables.get("name"),hhea=tables.get("hhea"),hmtx=tables.get("hmtx");if(head[1]<54||u32(b,head[0]+12)!=0x5f0f3cf5L||maxp[1]<6||cmap[1]<4||u16(b,cmap[0])!=0||name[1]<6||hhea[1]<36)throw new IllegalArgumentException();int glyphs=u16(b,maxp[0]+4),metrics=u16(b,hhea[0]+34),maps=u16(b,cmap[0]+2),names=u16(b,name[0]+2);if(glyphs<1||metrics<1||metrics>glyphs||hmtx[1]<4*metrics+2*(glyphs-metrics)||maps<1||maps>256||cmap[1]<4+8*maps||names<1||names>4096||name[1]<6+12*names)throw new IllegalArgumentException();
        if("ttf".equals(format)){int[] loca=tables.get("loca"),glyf=tables.get("glyf");int wide=u16(b,head[0]+50);if(loca==null||glyf==null||wide>1||loca[1]<(glyphs+1)*(wide==0?2:4))throw new IllegalArgumentException();long previous=0;for(int i=0;i<=glyphs;i++){long offset=wide==0?2L*u16(b,loca[0]+2*i):u32(b,loca[0]+4*i);if(offset<previous||offset>glyf[1])throw new IllegalArgumentException();previous=offset;}}else if(!tables.containsKey("CFF "))throw new IllegalArgumentException();return format;
    }
}
