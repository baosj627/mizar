package org.mizar.playground;

import android.content.Context;
import com.lynx.jsbridge.network.HttpRequest;
import com.lynx.jsbridge.network.HttpStreamingDelegate;
import com.lynx.service.http.LynxHttpService;
import com.lynx.tasm.service.ILynxHttpService;
import com.lynx.tasm.service.IServiceProvider;
import com.lynx.tasm.service.LynxHttpRequestCallback;

/** Explicit Java SPI ABI for the official service. The min23 artifact transform
 * can miss Kotlin-object forwarding for inherited Java defaults. Do not catch
 * AbstractMethodError or remove the service: delegate all real HTTP work. */
final class MizarLynxHttpService implements ILynxHttpService {
    // 官方 Kotlin object 在类初始化时创建 OkHttpClient 和 TLS 环境。启动仍同步注册
    // 完整 SPI，只有实际请求才读取 JVM 保证单例的 INSTANCE。
    interface Transport { ILynxHttpService get(); }
    private final Transport transport;
    MizarLynxHttpService(Transport transport) {
        this.transport = java.util.Objects.requireNonNull(transport);
    }
    static MizarLynxHttpService create() {
        return new MizarLynxHttpService(() -> LynxHttpService.INSTANCE);
    }
    @Override public Class<? extends IServiceProvider> getServiceClass(){return ILynxHttpService.class;}
    @Override public void onInitialize(Context context){
        // IServiceProvider's Java default remains empty in 4.3.0. Calling the
        // undecorated HTTP object here would hit the second missing forwarder.
    }
    @Override public void request(HttpRequest request, LynxHttpRequestCallback callback) {
        transport.get().request(request, callback);
    }
    @Override public void requestStreaming(HttpRequest request, LynxHttpRequestCallback callback, HttpStreamingDelegate stream) {
        transport.get().requestStreaming(request, callback, stream);
    }
}
