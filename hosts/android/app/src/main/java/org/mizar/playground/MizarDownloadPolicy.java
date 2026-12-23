package org.mizar.playground;

import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
/** Conditional ranges are accepted only for the exact previously observed entity. */
final class MizarDownloadPolicy {
    static final long FILE_LIMIT=50L*1024*1024, JOURNAL_LIMIT=16384;
    static final Pattern RANGE=Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");
    static String strongETag(String value) {
        if(value==null||value.length()<2||value.length()>2048||value.startsWith("W/")||value.charAt(0)!='"'||value.charAt(value.length()-1)!='"')return null;
        for(int i=1;i<value.length()-1;i++){char c=value.charAt(i);if(c<0x21||c=='"'||c==0x7f)return null;}
        return value;
    }
    static long total(int status,Map<String,String> headers,long offset,long previousTotal,String etag,long maximum) {
        String encoding=headers.get("content-encoding");if(encoding!=null&&!encoding.equalsIgnoreCase("identity"))throw new IllegalArgumentException("Encoded range was refused");
        if(offset==0){if(status!=200)throw new IllegalArgumentException("Download requires a full entity response");return size(headers.get("content-length"),maximum);}
        if(status!=206||strongETag(etag)==null||!etag.equals(headers.get("etag")))throw new IllegalArgumentException("Conditional range entity changed or was ignored");
        String rawRange=headers.get("content-range");Matcher range=RANGE.matcher(rawRange==null?"":rawRange);if(!range.matches())throw new IllegalArgumentException("Missing exact content range");
        try {
            long start=Long.parseLong(range.group(1)),end=Long.parseLong(range.group(2)),total=Long.parseLong(range.group(3));
            long length=size(headers.get("content-length"),maximum);
            if(start!=offset||end!=total-1||total<=offset||total>maximum||previousTotal!=total||length>=0&&length!=total-offset)throw new IllegalArgumentException("Inconsistent range coordinates");
            return total;
        }catch(NumberFormatException malformed){throw new IllegalArgumentException("Invalid range integer");}
    }
    static long size(String value,long maximum){if(value==null)return -1;try{if(!value.matches("0|[1-9][0-9]{0,10}"))throw new IllegalArgumentException("Invalid entity length");long number=Long.parseLong(value);if(number>maximum)throw new IllegalArgumentException("Entity exceeds byte quota");return number;}catch(NumberFormatException error){throw new IllegalArgumentException("Invalid entity length");}}
}
