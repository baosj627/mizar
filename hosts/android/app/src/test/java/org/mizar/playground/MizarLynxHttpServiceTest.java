package org.mizar.playground;
import org.junit.Test;import static org.junit.Assert.*;
import android.content.Context;
import com.lynx.jsbridge.network.HttpRequest;
import com.lynx.jsbridge.network.HttpStreamingDelegate;
import com.lynx.tasm.service.*;

/** Actual SDK SPI/ServiceCenter, with only HTTP transport substituted (no network). */
public final class MizarLynxHttpServiceTest {
    static class BrokenDefaults implements ILynxHttpService {
        HttpRequest request;LynxHttpRequestCallback callback;HttpStreamingDelegate stream;int calls,streamCalls;
        @Override public Class<? extends IServiceProvider> getServiceClass(){throw new AbstractMethodError("SDK dex omitted inherited default forwarder");}
        @Override public void onInitialize(Context context){throw new AbstractMethodError("SDK dex omitted inherited default forwarder");}
        @Override public void request(HttpRequest request,LynxHttpRequestCallback callback){this.request=request;this.callback=callback;calls++;}
        @Override public void requestStreaming(HttpRequest request,LynxHttpRequestCallback callback,HttpStreamingDelegate stream){this.request=request;this.callback=callback;this.stream=stream;streamCalls++;}
    }
    @Test public void actualSpiIsConcreteAndSdkCenterRegistersInitializesAndResolvesIt(){
        BrokenDefaults transport=new BrokenDefaults();
        int[] resolutions = {0};
        MizarLynxHttpService bridge = new MizarLynxHttpService(() -> { resolutions[0]++; return transport; });
        LynxServiceCenter center=LynxServiceCenter.inst();
        center.unregisterService(ILynxHttpService.class);
        try {
            center.registerService(bridge);
            assertTrue(center.hasService(ILynxHttpService.class));
            center.initialize(null);
            assertSame(bridge, center.getService(ILynxHttpService.class));
            assertEquals(0, resolutions[0]);
            assertEquals(0, transport.calls);
            bridge.request(null, null);
            assertEquals(1, resolutions[0]);
            assertEquals(1, transport.calls);
        }
        finally{center.unregisterService(ILynxHttpService.class);}
    }
    @Test public void normalAndStreamingRequestsForwardIdenticalSdkObjectsWithoutSecondTransport(){
        BrokenDefaults transport=new BrokenDefaults();MizarLynxHttpService bridge=new MizarLynxHttpService(() -> transport);HttpRequest request=new HttpRequest();LynxHttpRequestCallback callback=new LynxHttpRequestCallback(){};HttpStreamingDelegate stream=new HttpStreamingDelegate("fixture",null);
        bridge.request(request,callback);assertSame(request,transport.request);assertSame(callback,transport.callback);assertEquals(1,transport.calls);assertEquals(0,transport.streamCalls);
        bridge.requestStreaming(request,callback,stream);assertSame(request,transport.request);assertSame(callback,transport.callback);assertSame(stream,transport.stream);assertEquals(1,transport.calls);assertEquals(1,transport.streamCalls);
    }
    @Test public void dependencyFailuresAreNotCaughtOrFaked(){
        ILynxHttpService failure=new BrokenDefaults(){@Override public void request(HttpRequest request,LynxHttpRequestCallback callback){throw new IllegalStateException("real transport failure");}};
        try{new MizarLynxHttpService(() -> failure).request(null,null);fail();}catch(IllegalStateException expected){assertEquals("real transport failure",expected.getMessage());}
    }
}
