package org.mizar.playground;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
/** Actual production policy; OS UI is an explicit generated port, not radio/device proof. */
public final class MizarWifiJoinTests {
  static void check(boolean value){if(!value)throw new AssertionError("Wi-Fi join policy failed");}
  static Map<String,Object> args(String id){Map<String,Object> value=new LinkedHashMap<>();value.put("requestId",id);value.put("timeout",10000);value.put("mode","device-configuration");value.put("ssid","Generated Fixture");value.put("security","wpa2-personal");value.put("passphrase","generated123");value.put("acknowledgeSystemStorage",true);return value;}
  static String code(Map<String,Object> result){return result!=null&&result.get("error") instanceof Map?(String)((Map<?,?>)result.get("error")).get("code"):null;}
  static AtomicReference<Map<String,Object>> invoke(MizarWifiJoin helper,String action,Map<String,Object> input){AtomicReference<Map<String,Object>> result=new AtomicReference<>();helper.invoke(action,input,new BridgeResult.Once(result::set));return result;}
  static final class Host implements MizarWifiJoin.Host {
    boolean live=true,visible=true,available=true,wpa3=false,removeUnknown=false,dispatchUnknown=false;int launches,removes;long clock=100;MizarWifiJoin.Input input;Runnable timer;
    public boolean alive(){return live;}public boolean foreground(){return visible;}public boolean available(){return available;}public long now(){return clock;}
    public boolean supportsWpa3(){return wpa3;}
    public void launch(MizarWifiJoin.Input value,int code){check(code==MizarWifiJoin.REQUEST_CODE);check(value.ssid.equals("Generated Fixture")||value.ssid.equals("Valid"));input=value;launches++;if(dispatchUnknown)throw new IllegalStateException("unknown dispatch outcome");}
    public boolean delay(Runnable value,int ms){timer=value;return true;}public void remove(Runnable value){check(value==timer);removes++;if(removeUnknown)throw new IllegalStateException("unknown timer retirement");timer=null;}
  }
  public static void main(String[] mode){
    Host host=new Host();MizarWifiJoin helper=new MizarWifiJoin(host);
    if(mode.length>0){host.removeUnknown=true;AtomicReference<Map<String,Object>> waiting=invoke(helper,"requestWifiJoin",args("unknown"));helper.completeResult("accepted",null);check(waiting.get()==null&&!helper.pendingSystemUI());helper.dispose();helper.completeResult("accepted",null);check(host.removes==1);Host other=new Host();check(code(invoke(new MizarWifiJoin(other),"requestWifiJoin",args("no-refund")).get()).equals("RESOURCE_EXHAUSTED")&&other.launches==0);System.out.println("Join Java unknown: original timer slot retained; no retry/refund");return;}
    Map<?,?> caps=(Map<?,?>)invoke(helper,"getWifiJoinCapabilities",Collections.emptyMap()).get().get("data");check(caps.size()==7&&caps.get("appLocal").equals(false)&&caps.get("connectionVerification").equals(false)&&host.launches==0);
    Map<String,Object> sae=args("sae");sae.put("security","wpa3-personal");check(code(invoke(helper,"requestWifiJoin",sae).get()).equals("UNSUPPORTED")&&host.launches==0);host.wpa3=true;
    AtomicReference<Map<String,Object>> saeWaiting=invoke(helper,"requestWifiJoin",sae);check(saeWaiting.get()==null&&host.launches==1);helper.completeResult("accepted",null);check(code(saeWaiting.get())==null);host.launches=0;host.wpa3=false;
    for(Object value:new Object[]{false,1,"true",null}){Map<String,Object> input=args("ack");input.put("acknowledgeSystemStorage",value);check(code(invoke(helper,"requestWifiJoin",input).get()).equals("INVALID_ARGUMENT"));}
    for(String value:new String[]{"","a\nb","\ud800",String.join("",Collections.nCopies(11,"测"))}){Map<String,Object> input=args("ssid");input.put("ssid",value);check(code(invoke(helper,"requestWifiJoin",input).get()).equals("INVALID_ARGUMENT"));}
    for(String value:new String[]{"short","not\nvalid","中文不支持abc"}){Map<String,Object> input=args("pass");input.put("passphrase",value);check(code(invoke(helper,"requestWifiJoin",input).get()).equals("INVALID_ARGUMENT"));}
    Map<String,Object> bad=args("open");bad.put("security","open");check(code(invoke(helper,"requestWifiJoin",bad).get()).equals("INVALID_ARGUMENT"));bad=args("scope");bad.put("mode","app-local");check(code(invoke(helper,"requestWifiJoin",bad).get()).equals("UNSUPPORTED"));check(host.launches==0);
    host.visible=false;check(code(invoke(helper,"requestWifiJoin",args("background")).get()).equals("CANCELLED")&&host.launches==0);host.visible=true;
    AtomicReference<Map<String,Object>> waiting=invoke(helper,"requestWifiJoin",args("saved"));check(waiting.get()==null&&helper.pendingSystemUI()&&host.input.ssid==null&&host.input.passphrase==null);host.visible=false;helper.completeResult("accepted",null);Map<?,?> receipt=(Map<?,?>)waiting.get().get("data");check(code(waiting.get())==null&&receipt.size()==7&&receipt.get("connection").equals("not-verified")&&receipt.get("internet").equals("not-verified")&&!receipt.containsKey("ssid")&&!receipt.containsKey("passphrase"));host.visible=true;
    waiting=invoke(helper,"requestWifiJoin",args("existing"));helper.completeResult("already-existing",null);check(((Map<?,?>)waiting.get().get("data")).get("configuration").equals("already-existing"));
    waiting=invoke(helper,"requestWifiJoin",args("cancel"));invoke(new MizarWifiJoin(new Host()),"cancelWifiJoin",Collections.singletonMap("requestId","cancel"));check(waiting.get()==null);invoke(helper,"cancelWifiJoin",Collections.singletonMap("requestId","cancel"));check(waiting.get()==null&&helper.pendingSystemUI());Host other=new Host();check(code(invoke(new MizarWifiJoin(other),"requestWifiJoin",args("blocked")).get()).equals("RESOURCE_EXHAUSTED")&&other.launches==0);helper.completeResult("accepted",null);check(code(waiting.get()).equals("CANCELLED"));
    waiting=invoke(helper,"requestWifiJoin",args("timeout"));host.timer.run();check(waiting.get()==null);helper.completeResult("accepted",null);check(code(waiting.get()).equals("TIMEOUT"));
    waiting=invoke(helper,"requestWifiJoin",args("starved"));host.clock+=10001;helper.completeResult("accepted",null);check(code(waiting.get()).equals("TIMEOUT"));
    host.dispatchUnknown=true;waiting=invoke(helper,"requestWifiJoin",args("throw"));check(waiting.get()==null);helper.completeResult("accepted",null);check(code(waiting.get()).equals("NETWORK_ERROR"));host.dispatchUnknown=false;
    waiting=invoke(helper,"requestWifiJoin",args("disposed"));helper.dispose();check(waiting.get()==null);helper.completeResult("accepted",null);check(code(waiting.get()).equals("CANCELLED"));
    System.out.println("Join Java: 10 production groups passed; generated system UI/result ports, no actual network changes");
  }
}
