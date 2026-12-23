package org.mizar.request;

/** Preserve the real app-packaged transport when the newer SDK also discovers
 * OS HttpEngine or Java fallback providers. No second networking backend. */
public final class EmbeddedCronetProviderPolicy {
    private EmbeddedCronetProviderPolicy() {}
    public interface Identity<T> { String name(T provider); boolean enabled(T provider); }
    public static <T> T select(Iterable<T> providers,String packagedName,Identity<T> identity) {
        if(providers==null||packagedName==null||identity==null)throw new IllegalStateException("Embedded Cronet provider is unavailable");
        T selected=null;
        for(T provider:providers) {
            if(provider==null||!packagedName.equals(identity.name(provider))||!identity.enabled(provider))continue;
            if(selected!=null)throw new IllegalStateException("Embedded Cronet provider identity is ambiguous");
            selected=provider;
        }
        if(selected==null)throw new IllegalStateException("Embedded Cronet provider is unavailable");
        return selected;
    }
}
