package org.mizar.playground;
import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;
public class MizarWindowControlPolicyTest {
  static final class Port implements MizarWindowControlPolicy.Port{
    final Map<String,Object> fields=new LinkedHashMap<>();final Set<String> unsupported=new HashSet<>();boolean alive=true,foreground=true;Object requested=-1;String actual="portrait";int writes,failures;
    Port(){fields.put("statusBar.style","dark");fields.put("statusBar.hidden",false);fields.put("statusBar.color","#FFFFFF");fields.put("navigationBar.style","light");fields.put("navigationBar.hidden",false);fields.put("navigationBar.color","#000000");}
    public boolean alive(){return alive;}public boolean foreground(){return foreground;}public boolean supported(String field){return !unsupported.contains(field);}public boolean supportsOrientation(String mode){return !unsupported.contains("orientation");}public boolean immediateRotation(){return false;}
    public Map<String,Object> bars(){return new LinkedHashMap<>(fields);}public Map<String,Object> baselineBars(){return bars();}public void applyBars(Map<String,Object> values)throws Exception{writes++;fields.putAll(values);if(failures-->0)throw new Exception("Private native diagnostic");}
    public Object orientationBaseline(){return requested;}public String orientation(){return actual;}public String orientationPolicy(){return requested instanceof String?(String)requested:null;}public void applyOrientation(Object value)throws Exception{writes++;requested=value;if(failures-->0)throw new Exception();}
  }
  interface Work{void run()throws Exception;}void fails(String expected,Work work)throws Exception{try{work.run();fail("Expected typed failure");}catch(MizarWindowControlPolicy.Failure error){assertEquals(expected,error.code);}}
  Map<String,Object> fields(Object...values){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<values.length;i+=2)result.put((String)values[i],values[i+1]);return result;}
  @Test public void nativeValidationIsExactAndNeverCoercesFields()throws Exception{
    for(String id:Arrays.asList("","bad\n"," x ",String.join("",Collections.nCopies(129,"x"))))fails("INVALID_ARGUMENT",()->MizarWindowControlPolicy.id(id));
    for(Map<String,Object> args:Arrays.asList(fields("ownerId","a"),fields("ownerId","a","statusBar",fields()),fields("ownerId","a","statusBar",fields("hidden","true")),fields("ownerId","a","statusBar",fields("style","auto")),fields("ownerId","a","navigationBar",fields("color","#fff")),fields("ownerId","a","statusBar",fields("css",true))))fails("INVALID_ARGUMENT",()->MizarWindowControlPolicy.barFields(args));
    assertEquals(fields("statusBar.style","light"),MizarWindowControlPolicy.barFields(fields("ownerId","a","statusBar",fields("style","light"))));
  }
  @Test public void sameJsIdIsIsolatedAcrossNativeOwnersAndRestoresOnlyOwnedFields()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner one=engine.owner(),two=engine.owner();one.setBars("same",fields("statusBar.style","light"));two.setBars("same",fields("navigationBar.hidden",true));assertTrue(one.restore("same",true));assertEquals("dark",port.fields.get("statusBar.style"));assertEquals(true,port.fields.get("navigationBar.hidden"));assertFalse(one.restore("same",true));two.dispose();assertEquals(false,port.fields.get("navigationBar.hidden"));
  }
  @Test public void laterOwnerAndLatestReplacementRevealUnderlyingFieldSpecificPolicy()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner one=engine.owner(),two=engine.owner();one.setBars("a",fields("statusBar.style","light","statusBar.hidden",true));two.setBars("b",fields("statusBar.style","dark"));one.setBars("a",fields("navigationBar.style","dark"));assertEquals("dark",port.fields.get("statusBar.style"));assertEquals(false,port.fields.get("statusBar.hidden"));one.dispose();assertEquals("light",port.fields.get("navigationBar.style"));assertEquals("dark",port.fields.get("statusBar.style"));two.dispose();assertEquals("dark",port.fields.get("statusBar.style"));
  }
  @Test public void unsupportedOrUnknownBaselineHasNoSetterSideEffectAndKeepsExistingLease()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner owner=engine.owner();owner.setBars("a",fields("statusBar.style","light"));int before=port.writes;port.unsupported.add("statusBar.color");fails("UNSUPPORTED",()->owner.setBars("a",fields("statusBar.hidden",true,"statusBar.color","#112233")));assertEquals(before,port.writes);assertEquals("light",port.fields.get("statusBar.style"));port.fields.put("statusBar.hidden",null);fails("UNSUPPORTED",()->owner.setBars("b",fields("statusBar.hidden",true)));assertEquals(before,port.writes);owner.dispose();
  }
  @Test public void actualOrientationIsSeparateFromRequestedPolicyAndOriginalNumericPolicyRestores()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner one=engine.owner(),two=engine.owner();one.lock("a","landscape");assertEquals("landscape",port.orientationPolicy());assertEquals("portrait",port.orientation());two.lock("a","portrait");one.dispose();assertEquals("portrait",port.orientationPolicy());two.dispose();assertEquals(-1,port.requested);
  }
  @Test public void backgroundAndDestroyRetryOnlyRetainedOwnedRestorationObligations()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner one=engine.owner(),two=engine.owner();one.setBars("a",fields("statusBar.style","light"));two.lock("b","landscape");port.foreground=false;fails("CANCELLED",()->one.setBars("new",fields("statusBar.hidden",true)));engine.background();assertFalse(one.restore("a",true));assertFalse(two.restore("b",false));assertEquals("dark",port.fields.get("statusBar.style"));assertEquals(-1,port.requested);port.foreground=true;one.setBars("again",fields("statusBar.hidden",true));one.dispose();fails("CANCELLED",()->one.setBars("after",fields("statusBar.style","light")));assertEquals(false,port.fields.get("statusBar.hidden"));
  }
  @Test public void failedSetterNeverReportsSuccessOrLosesItsCleanupObligation()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner one=engine.owner(),two=engine.owner();one.setBars("a",fields("statusBar.style","light"));port.failures=2;fails("SYSTEM_ERROR",()->two.setBars("b",fields("statusBar.hidden",true)));fails("SYSTEM_ERROR",()->one.restore("a",true));assertTrue(two.restore("b",true));assertEquals(false,port.fields.get("statusBar.hidden"));assertEquals("light",port.fields.get("statusBar.style"));one.dispose();assertEquals("dark",port.fields.get("statusBar.style"));
  }
  @Test public void quotasCountNativeOwnerCombinedIdsRatherThanOnlyOneFieldGroup()throws Exception{
    Port port=new Port();MizarWindowControlPolicy.Engine engine=new MizarWindowControlPolicy.Engine(port);MizarWindowControlPolicy.Owner owner=engine.owner();for(int i=0;i<32;i++)owner.setBars("id"+i,fields("statusBar.style","light"));int count=port.writes;fails("RESOURCE_EXHAUSTED",()->owner.lock("overflow","portrait"));assertEquals(count,port.writes);owner.lock("id0","landscape");owner.dispose();assertEquals(-1,port.requested);assertEquals("dark",port.fields.get("statusBar.style"));
  }
}
