#import "MizarTemplateProvider.h"
#import <Lynx/LynxTemplateBundle.h>
#import "MizarBundleUpdater.h"
#import "MizarHostConfig.h"
#import "MizarBundleHTTP.h"
#import "MizarDevelopmentBundle.h"
#if DEBUG
#import "MizarLANDevelopment.h"
@interface MizarTemplateProvider ()
@property(nonatomic, weak) MizarLANDevelopment *lanDevelopment;
@end
#endif

static NSError *MizarTemplateError(NSString *message) {
  return [NSError errorWithDomain:@"org.mizar.template" code:1 userInfo:@{NSLocalizedDescriptionKey:message}];
}

@implementation MizarTemplateProvider
#if DEBUG
- (instancetype)initWithLANDevelopment:(MizarLANDevelopment *)development {
  if ((self = [super init])) self.lanDevelopment = development;
  return self;
}
#endif
- (void)loadTemplateWithUrl:(NSString *)url onComplete:(LynxTemplateLoadBlock)callback {
#if DEBUG
  NSData *owned = [self.lanDevelopment dataForTemplateURL:url];
  if (owned.length) { callback(owned, nil); return; }
  if ([url hasPrefix:@"mizar-lan:"]) {
    NSData *data = [self.lanDevelopment dataForTemplateURL:url];
    callback(data, data.length ? nil : MizarTemplateError(@"The owned development template is unavailable.")); return;
  }
  if ([url isEqual:@"mizar-lan-builtin"] && self.lanDevelopment) {
    NSURL *file = [NSBundle.mainBundle URLForResource:@"main.lynx" withExtension:@"bundle" subdirectory:@"MizarResources"];
    NSData *data = file ? [NSData dataWithContentsOfURL:file] : nil;
    callback(data, data.length ? nil : MizarTemplateError(@"The built-in development fallback is unavailable.")); return;
  }
#endif
  if ([url isEqualToString:@"main.lynx.bundle"]) {
    // The updater owns selection, verification and boot accounting. Decode its
    // result once off the UI thread; Lynx renders on the callback thread.
    BOOL updatesEnabled = [MizarHostConfig bundleBaseURL].length > 0;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      @autoreleasepool {
        NSData *data = updatesEnabled ? [MizarBundleUpdater.shared dataForBuiltinBundleRequest] : nil;
        if (!data) {
          NSURL *file = [NSBundle.mainBundle URLForResource:@"main.lynx" withExtension:@"bundle" subdirectory:@"MizarResources"];
          if (file) data = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:NULL];
        }
        LynxTemplateBundle *bundle = nil;
        NSError *error = nil;
        if (data.length) {
          LynxTemplateBundleOption *option = [LynxTemplateBundleOption new];
          option.url = url;
          bundle = [[LynxTemplateBundle alloc] initWithTemplate:data option:option];
          if (!bundle || bundle.errorMsg) error = MizarTemplateError(@"The selected template could not be decoded.");
        } else {
          error = MizarTemplateError(@"The bundled template is unavailable; run the framework bundle staging task.");
        }
        dispatch_async(dispatch_get_main_queue(), ^{ callback(error ? nil : bundle, error); });
      }
    });
    return;
  }
#if DEBUG
  if ([url hasPrefix:@"mizar-dev:"]) {
    NSString *name = [url substringFromIndex:@"mizar-dev:".length];
    NSString *cache = [NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES) firstObject];
    NSData *data = MizarReadDevelopmentBundle(cache, name);
    dispatch_async(dispatch_get_main_queue(), ^{
      if (data.length) [self.lanDevelopment offerTemplateData:data forURL:url];
      callback(data, data.length ? nil : MizarTemplateError(@"The CLI development bundle is missing or invalid; rerun the selected-device command."));
    });
    return;
  }
  NSURL *remote = [NSURL URLWithString:url];
  // The old Mac CLI launch path remains explicit. The LAN connection UI never
  // supplies arbitrary remote URLs to this provider; its verified bytes above
  // belong to one controller, not a shared/global network loader.
  NSString *cliURL = NSProcessInfo.processInfo.environment[@"MIZAR_DEV_BUNDLE_URL"];
  if ([url isEqual:cliURL] && [@[@"http", @"https"] containsObject:remote.scheme.lowercaseString] && remote.host.length > 0) {
    NSURLRequest *request = [NSURLRequest requestWithURL:remote cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:30];
    [MizarBundleHTTP fetch:request maximum:MizarDevelopmentBundleMaximum expected:-1 allow304:NO timeout:30 completion:^(NSData *data, NSHTTPURLResponse *response, NSError *error) {
      NSInteger status = [(NSHTTPURLResponse *)response statusCode];
      BOOL valid = !error && status >= 200 && status < 300 && data.length > 0 && data.length <= MizarDevelopmentBundleMaximum;
      dispatch_async(dispatch_get_main_queue(), ^{
        if (valid) [self.lanDevelopment offerTemplateData:data forURL:url];
        callback(valid ? data : nil, valid ? nil : (error ?: MizarTemplateError(@"Development bundle response was invalid.")));
      });
    }];
    return;
  }
#endif
  callback(nil, MizarTemplateError(@"Only the bundled template is permitted in Release; HTTP(S) development URLs require Debug."));
}
@end
