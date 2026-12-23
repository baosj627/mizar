#import <SDWebImage/SDWebImage.h>

// 仅限宿主明确声明为不依赖登录态的静态域；不把业务接口域或任意同后缀主机自动视为公开素材。
static inline BOOL MizarAllowsRecentRendererURL(NSString *url, NSArray *hosts) {
  if(![hosts isKindOfClass:NSArray.class] || !hosts.count) return NO;
  NSURLComponents *parts=[NSURLComponents componentsWithString:url];
  NSString *host=parts.host.lowercaseString;
  if(![parts.scheme.lowercaseString isEqual:@"https"] || !host.length || ![hosts containsObject:host] ||
     parts.user!=nil || parts.password!=nil || parts.fragment!=nil || (parts.port && parts.port.integerValue!=443)) return NO;
  NSString *query=parts.percentEncodedQuery;
  if(!query.length) return YES;
  // 含参数赋值的签名/鉴权链接不参与；只接受无凭证的七牛显示变换。
  NSString *decoded=query.stringByRemovingPercentEncoding;
  if(!decoded.length || [decoded rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"=&?#;%"]].location!=NSNotFound) return NO;
  for(NSString *step in [decoded componentsSeparatedByString:@"|"])
    if(![step hasPrefix:@"imageView2/"] && ![step hasPrefix:@"imageMogr2/"]) return NO;
  return YES;
}

// 只读固定渲染器刚落盘的原始编码。不同裁剪参数必须是不同键，也不复用自定义鉴权或变换后的缓存。
static inline NSURL *MizarRecentSDSourcePath(NSString *url) {
  if(!MizarAllowsRecentRendererURL(url,[NSBundle.mainBundle objectForInfoDictionaryKey:@"MizarPublicImageCacheHosts"])) return nil;
  SDWebImageManager *manager=SDWebImageManager.sharedManager;
  SDImageCache *cache=SDImageCache.sharedImageCache;
  SDWebImageDownloader *loader=SDWebImageDownloader.sharedDownloader;
  if(manager.imageCache!=cache || manager.imageLoader!=loader || manager.transformer || manager.cacheKeyFilter ||
     manager.cacheSerializer || manager.optionsProcessor || loader.requestModifier || loader.responseModifier ||
     loader.decryptor || loader.config.operationClass || loader.config.sessionConfiguration || loader.config.urlCredential || loader.config.username || loader.config.password ||
     [loader valueForHTTPHeaderField:@"Authorization"] || [loader valueForHTTPHeaderField:@"Cookie"] ||
     ![cache.diskCache isMemberOfClass:SDDiskCache.class]) return nil;
  NSURL *sourceURL=[NSURL URLWithString:url];
  NSString *key=[manager cacheKeyForURL:sourceURL];
  // NSURL 可能将原始七牛管道的竖线转义为 %7C；只接受渲染器使用的同一完整请求地址，不剥离查询串。
  if(!key.length || ![key isEqual:sourceURL.absoluteString]) return nil;
  NSString *path=[cache cachePathForKey:key];
  if(!path.length || ![path.stringByDeletingLastPathComponent isEqual:cache.diskCachePath]) return nil;
  return [NSURL fileURLWithPath:path];
}
