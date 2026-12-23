package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;

/** Pure presentation policy used by the actual native fullscreen window. */
public class MizarVideoFullscreenTest {
  @Test public void onlyVisiblePlayingControlsWithoutASeekDragCanAutoHide(){
    for(boolean playing:new boolean[]{false,true})for(boolean visible:new boolean[]{false,true})for(boolean dragging:new boolean[]{false,true})
      assertEquals(playing&&visible&&!dragging,MizarVideoFullscreen.shouldHide(playing,visible,dragging));
  }
  @Test public void elapsedTimeHasStableBoundariesAndDoesNotBecomeMinutesAfterAnHour(){
    assertEquals("00:00",MizarVideoFullscreen.clock(-1000));
    assertEquals("00:00",MizarVideoFullscreen.clock(999));
    assertEquals("00:01",MizarVideoFullscreen.clock(1000));
    assertEquals("59:59",MizarVideoFullscreen.clock(3599999));
    assertEquals("1:00:00",MizarVideoFullscreen.clock(3600000));
    assertEquals("2:01:05",MizarVideoFullscreen.clock(7265000));
  }
  @Test public void rateLabelsMatchTheActualPlaybackRateWithoutSpuriousZeros(){
    assertEquals("0.5×",MizarVideoFullscreen.rate(.5f));
    assertEquals("0.75×",MizarVideoFullscreen.rate(.75f));
    assertEquals("1×",MizarVideoFullscreen.rate(1));
    assertEquals("1.25×",MizarVideoFullscreen.rate(1.25f));
    assertEquals("1.5×",MizarVideoFullscreen.rate(1.5f));
    assertEquals("2×",MizarVideoFullscreen.rate(2));
  }
}
