#import "MizarAppBaseInfo.h"

static NSDictionary *MizarAppBaseInfoFailure(NSString *code, NSString *message) {
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}};
}

static NSString *MizarAppBaseInfoText(id value) {
  if (![value isKindOfClass:NSString.class] || ![value length] || ![value canBeConvertedToEncoding:NSUTF8StringEncoding]) return nil;
  NSString *text = [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  return text.length ? [text copy] : nil;
}

@implementation MizarAppBaseInfo
+ (NSDictionary *)readFromBundle:(id<MizarAppBaseInfoBundle>)bundle arguments:(id)arguments {
  // This method accepts no namespace, URL, identity override or other fields.
  if (![arguments isKindOfClass:NSDictionary.class] || [arguments count] != 0)
    return MizarAppBaseInfoFailure(@"INVALID_ARGUMENT", @"Application base information accepts an empty object only.");
  if (!bundle) return MizarAppBaseInfoFailure(@"SYSTEM_ERROR", @"Installed application metadata is unavailable.");
  @try {
    NSDictionary *info = [bundle infoDictionary];
    NSDictionary *localized = [bundle localizedInfoDictionary];
    if ((info && ![info isKindOfClass:NSDictionary.class]) || (localized && ![localized isKindOfClass:NSDictionary.class]))
      return MizarAppBaseInfoFailure(@"SYSTEM_ERROR", @"Installed application metadata is unavailable.");
    NSString *name = MizarAppBaseInfoText(localized[@"CFBundleDisplayName"])
      ?: MizarAppBaseInfoText(info[@"CFBundleDisplayName"])
      ?: MizarAppBaseInfoText(localized[@"CFBundleName"])
      ?: MizarAppBaseInfoText(info[@"CFBundleName"]);
    // Versions come from the installed bundle, never a caller/framework default.
    NSDictionary *data = @{
      @"platform":@"ios",
      @"appId":MizarAppBaseInfoText([bundle bundleIdentifier]) ?: (id)NSNull.null,
      @"appName":name ?: (id)NSNull.null,
      @"appVersion":MizarAppBaseInfoText(info[@"CFBundleShortVersionString"]) ?: (id)NSNull.null,
      @"appVersionCode":MizarAppBaseInfoText(info[@"CFBundleVersion"]) ?: (id)NSNull.null,
    };
    return @{@"data":data};
  } @catch (NSException *exception) {
    // Bundle/configuration paths and exception descriptions are not bridge data.
    return MizarAppBaseInfoFailure(@"SYSTEM_ERROR", @"Installed application metadata could not be read.");
  }
}
@end
