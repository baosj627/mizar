# UI compatibility source

This package retains the reachable Vue components from the local Lynx adaptation of uView-Pro 0.6.15. The upstream MIT license and attribution are retained in LICENSE and README.upstream.md.

Mizar modifications keep the original props, events, component algorithms and SCSS. Framework imports use the public Vue facade; raw renderer elements are wrapped without an extra layout node; dynamic dimensions use the Mizar rpx renderer. Native element invocations are forwarded to the original element. Mini-program measurement and scroll commands use actual platform nodes; unsupported node commands report an error instead of success.

The package contains no commerce services, account data, business endpoints or SDK credentials. Business components remain in the application.
