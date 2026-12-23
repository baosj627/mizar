package org.mizar.playground;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import java.nio.charset.StandardCharsets;

public class MizarSecureStoragePolicyTest {
  private final String namespace="mizar:mizar.app:development:";
  private void fails(String code, Work work) throws Exception {try{work.run();fail("Expected bounded typed failure");}catch(MizarSecureStoragePolicy.Failure error){assertEquals(code,error.code);}}
  interface Work{void run()throws Exception;}
  @Test public void strictUnicodeKeysIncludePrototypeNamesAndEmbeddedNul()throws Exception{
    for(String key:Arrays.asList("__proto__","constructor","a\u0000b","\u001c","\u0085","中文😀"," x "))assertEquals(key,MizarSecureStoragePolicy.key(key));
    for(String key:Arrays.asList(""," \uFEFF\t","\ud800","\udc00",String.join("",Collections.nCopies(86,"中"))))fails("INVALID_ARGUMENT",()->MizarSecureStoragePolicy.key(key));
    fails("INVALID_ARGUMENT",()->MizarSecureStoragePolicy.namespace("mizar:%41:dev:"));assertEquals(namespace,MizarSecureStoragePolicy.namespace(namespace));
  }
  @Test public void strictJsonGrammarDecodedUnicodeFiniteDepthAndNodes()throws Exception{
    for(String value:Arrays.asList("null","true","123.25","[1,\"😀\",{\"__proto__\":0}]","\"\\ud83d\\ude00\""))assertEquals(value,MizarSecureStoragePolicy.value(value));
    for(String value:Arrays.asList("01","1e999","{\"x\":1,\"x\":2}","\"\\ud800\"","[1,]","'x'","undefined"))fails("INVALID_ARGUMENT",()->MizarSecureStoragePolicy.value(value));
    String deep="0";for(int i=0;i<17;i++)deep="["+deep+"]";final String rejected=deep;fails("INVALID_ARGUMENT",()->MizarSecureStoragePolicy.value(rejected));
    fails("INVALID_ARGUMENT",()->MizarSecureStoragePolicy.value("\""+String.join("",Collections.nCopies(1400,"中"))+"\""));
  }
  @Test public void authenticatedPayloadRoundTripRejectsForeignNamespaceDuplicateAndTruncation()throws Exception{
    Map<String,String> values=new LinkedHashMap<>();values.put("__proto__","null");values.put("constructor","false");values.put("a\u0000b","\"中文\"");byte[] data=MizarSecureStoragePolicy.encode(namespace,values);assertEquals(values,MizarSecureStoragePolicy.decode(namespace,data));
    fails("STORAGE_ERROR",()->MizarSecureStoragePolicy.decode("mizar:other:development:",data));fails("STORAGE_ERROR",()->MizarSecureStoragePolicy.decode(namespace,Arrays.copyOf(data,data.length-1)));
    ByteArrayOutputStream raw=new ByteArrayOutputStream();DataOutputStream out=new DataOutputStream(raw);out.writeInt(0x4d5a5301);write(out,namespace);out.writeInt(2);write(out,"same");write(out,"1");write(out,"same");write(out,"2");out.flush();fails("STORAGE_ERROR",()->MizarSecureStoragePolicy.decode(namespace,raw.toByteArray()));
  }
  private void write(DataOutputStream out,String text)throws Exception{byte[] bytes=text.getBytes(StandardCharsets.UTF_8);out.writeInt(bytes.length);out.write(bytes);}
  @Test public void quotaFailsBeforeEncryptionAndEmptyMarkerRemainsValid()throws Exception{
    Map<String,String> values=new LinkedHashMap<>();for(int i=0;i<64;i++)values.put("key"+i,"0");MizarSecureStoragePolicy.quota(values);values.put("overflow","0");fails("RESOURCE_EXHAUSTED",()->MizarSecureStoragePolicy.quota(values));
    assertTrue(MizarSecureStoragePolicy.decode(namespace,MizarSecureStoragePolicy.encode(namespace,new LinkedHashMap<>())).isEmpty());
  }
  @Test public void wirePreflightIsBoundedBeforePlatformJsonParser()throws Exception{
    assertTrue(MizarSecureStoragePolicy.validWire("{\"namespace\":\""+namespace+"\",\"key\":\"a\\u0000b\",\"valueJson\":\"null\"}"));
    assertFalse(MizarSecureStoragePolicy.validWire("{\"key\":\"first\",\"key\":\"second\"}"));
    assertFalse(MizarSecureStoragePolicy.validWire(String.join("",Collections.nCopies(5000,"["))+"0"+String.join("",Collections.nCopies(5000,"]"))));
    assertFalse(MizarSecureStoragePolicy.validWire("{\"key\":\"\\ud800\"}"));
  }
  @Test public void realJcaAeadRejectsCipherTagAndNamespaceChanges()throws Exception{
    // Actual JCA primitive test, not AndroidKeyStore/device evidence.
    SecretKey key=KeyGenerator.getInstance("AES").generateKey();byte[] nonce=new byte[12];new java.security.SecureRandom().nextBytes(nonce);byte[] aad=("MIZAR-SECURE-AEAD-1\n"+namespace).getBytes(StandardCharsets.UTF_8);
    Cipher encrypt=Cipher.getInstance("AES/GCM/NoPadding");encrypt.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,nonce));encrypt.updateAAD(aad);byte[] encrypted=encrypt.doFinal(MizarSecureStoragePolicy.encode(namespace,new LinkedHashMap<>()));
    for(int mode=0;mode<2;mode++){byte[] copy=encrypted.clone();if(mode==0)copy[copy.length-1]^=1;Cipher decrypt=Cipher.getInstance("AES/GCM/NoPadding");decrypt.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,nonce));decrypt.updateAAD(mode==0?aad:"foreign".getBytes(StandardCharsets.UTF_8));try{decrypt.doFinal(copy);fail("Expected tag failure");}catch(AEADBadTagException expected){}}
  }
}
