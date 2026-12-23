package org.mizar.playground;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

public class MizarCryptoTest {
  @SuppressWarnings("unchecked") private Map<String,Object> data(Map<String,Object> result){return (Map<String,Object>)result.get("data");}
  @SuppressWarnings("unchecked") private String error(Map<String,Object> result){return (String)((Map<String,Object>)result.get("error")).get("code");}
  @Test public void independentWireBudgetAndTypesRejectBeforeProviderCalls(){
    for(Object length:Arrays.asList(0,-1,65537,1.25,Double.NaN,Double.POSITIVE_INFINITY,"1",true,null))assertEquals("INVALID_ARGUMENT",error(MizarCrypto.perform(Collections.singletonMap("length",length),bytes->{fail("Invalid input must not call entropy");})));
    Map<String,Object> unknown=new HashMap<>();unknown.put("length",1);unknown.put("extra",true);assertEquals("INVALID_ARGUMENT",error(MizarCrypto.perform(unknown,bytes->{fail("Unknown field");})));
  }
  @Test public void boundedExactBytesCanonicalBase64AndFinallyWipe(){
    for(int count:new int[]{1,2,3,64,65536}){final byte[][] original={null};Map<String,Object> result=MizarCrypto.perform(Collections.singletonMap("length",count),bytes->{original[0]=bytes;for(int i=0;i<bytes.length;i++)bytes[i]=(byte)i;});Map<String,Object> value=data(result);assertEquals(count,value.get("length"));assertEquals("android-security",value.get("source"));byte[] decoded=java.util.Base64.getDecoder().decode((String)value.get("data"));assertEquals(count,decoded.length);for(int i=0;i<count;i++){assertEquals((byte)i,decoded[i]);assertEquals(0,original[0][i]);}assertEquals(java.util.Base64.getEncoder().encodeToString(decoded),value.get("data"));}
  }
  @Test public void providerFailureIsTypedNeverSilentZeroFallback(){
    final byte[][] original={null};Map<String,Object> result=MizarCrypto.perform(Collections.singletonMap("length",32),bytes->{original[0]=bytes;Arrays.fill(bytes,(byte)77);throw new Exception("Private provider diagnostic must not be returned");});assertEquals("SYSTEM_ERROR",error(result));assertNull(result.get("data"));for(byte b:original[0])assertEquals(0,b);assertFalse(result.toString().contains("Private provider"));
  }
  @Test public void actualJavaSecurityRandomProviderGeneratesBoundedBytesWithoutStatisticalClaims(){
    Map<String,Object> result=MizarCrypto.perform(Collections.singletonMap("length",32));assertNull(result.get("error"));assertEquals(32,java.util.Base64.getDecoder().decode((String)data(result).get("data")).length);
    // A legitimate secure sample may contain zero bytes. Content heuristics are
    // not a replacement for the actual OS security API/status contract.
  }
}
