package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.Collections;
import org.chromium.net.CronetProvider;
import org.mizar.request.EmbeddedCronetProviderPolicy;

public final class EmbeddedCronetProviderPolicyTest {
    private static final class Provider {
        private final String name;private final boolean enabled;
        Provider(String name,boolean enabled){this.name=name;this.enabled=enabled;}
    }
    private static final EmbeddedCronetProviderPolicy.Identity<Provider> PORT=new EmbeddedCronetProviderPolicy.Identity<Provider>() {
        @Override public String name(Provider provider){return provider.name;}
        @Override public boolean enabled(Provider provider){return provider.enabled;}
    };
    @Test public void choosesOnlyActualEnabledAppPackagedIdentityNotNewerSystemOrFallback() {
        Provider embedded=new Provider(CronetProvider.PROVIDER_NAME_APP_PACKAGED,true);
        assertSame(embedded,EmbeddedCronetProviderPolicy.select(Arrays.asList(new Provider("Android-HttpEngine",true),new Provider("Fallback-Cronet-Provider",true),embedded),CronetProvider.PROVIDER_NAME_APP_PACKAGED,PORT));
    }
    @Test public void rejectsMissingOrDisabledNativeInsteadOfPretendingJavaFallbackIsEmbedded() {
        for(Iterable<Provider> providers:Arrays.<Iterable<Provider>>asList(Collections.emptyList(),Arrays.asList(new Provider("Android-HttpEngine",true),new Provider("Fallback-Cronet-Provider",true)),Arrays.asList(new Provider(CronetProvider.PROVIDER_NAME_APP_PACKAGED,false)))) {
            try{EmbeddedCronetProviderPolicy.select(providers,CronetProvider.PROVIDER_NAME_APP_PACKAGED,PORT);fail("must not choose fallback");}catch(IllegalStateException expected){}
        }
    }
    @Test public void rejectsAmbiguousNativeProviderIdentity() {
        try{EmbeddedCronetProviderPolicy.select(Arrays.asList(new Provider(CronetProvider.PROVIDER_NAME_APP_PACKAGED,true),new Provider(CronetProvider.PROVIDER_NAME_APP_PACKAGED,true)),CronetProvider.PROVIDER_NAME_APP_PACKAGED,PORT);fail("ambiguous provider");}catch(IllegalStateException expected){}
    }
}
