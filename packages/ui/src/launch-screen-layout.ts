interface LaunchScreenLayoutOptions {
  width?: number;
  height?: number;
  brandFallback?: boolean;
  logo?: string;
}

/** Shared reference policy: actual window geometry, never device model or orientation alone. */
export function getLaunchScreenLayout(options: LaunchScreenLayoutOptions) {
  const width = options.width ?? 0;
  const height = options.height ?? 0;
  const measured = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
  const wide = measured && width >= height * 0.75;
  return {
    wide,
    showLogo: wide && options.brandFallback === true && !!options.logo,
    imageMode: wide ? 'aspectFit' as const : 'aspectFill' as const,
    logoSize: measured ? Math.min(160, Math.min(width, height) * 0.28) : 0,
  };
}
