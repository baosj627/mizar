#import "MizarHostConfig.h"
#import <CommonCrypto/CommonDigest.h>
NSString *MizarValidatedBundleBaseURL(id value, BOOL appProfile) {
  if (!appProfile || ![value isKindOfClass:NSString.class] || ![value length] || [value length] > 4096) return @"";
  NSString *base = value;
  if ([base rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location != NSNotFound || [base containsString:@"\\"]) return @"";
  NSURLComponents *url = [NSURLComponents componentsWithString:base];
  if (![url.scheme.lowercaseString isEqual:@"https"] || !url.host.length || url.user != nil || url.password != nil || url.query != nil || url.fragment != nil || (url.port && (url.port.integerValue < 1 || url.port.integerValue > 65535)) || [url.path rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound) return @"";
  url.scheme = @"https"; url.host = url.host.lowercaseString;
  NSString *normalized = url.string; return [normalized hasSuffix:@"/"] ? normalized : [normalized stringByAppendingString:@"/"];
}
NSString *MizarBundleTrustIdentifier(NSString *baseURL) {
  NSData *data = [baseURL dataUsingEncoding:NSUTF8StringEncoding]; unsigned char hash[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(data.bytes, (CC_LONG)data.length, hash);
  NSMutableString *result = [NSMutableString new]; for (NSUInteger i = 0; i < sizeof(hash); i++) [result appendFormat:@"%02x", hash[i]]; return result;
}
@implementation MizarHostConfig
+ (NSDictionary *)configuration {
  NSURL *file = [NSBundle.mainBundle URLForResource:@"mizar-host-config" withExtension:@"json" subdirectory:@"MizarResources"];
  NSData *data = file ? [NSData dataWithContentsOfURL:file] : nil;
  if (data.length < 1 || data.length > 32 * 1024) return @{};
  id config = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  return [config isKindOfClass:NSDictionary.class] ? config : @{};
}
+ (NSString *)bundleBaseURL {
  if (![[NSBundle.mainBundle objectForInfoDictionaryKey:@"MizarProductProfile"] isEqual:@"app"]) return @"";
  NSDictionary *config = [self configuration];
  return MizarValidatedBundleBaseURL(config[@"bundleBaseURL"], YES);
}
+ (NSDictionary *)runtimeOwner {
  NSDictionary *config = [self configuration]; id appId = config[@"appId"], environment = config[@"environment"];
  BOOL valid = [appId isKindOfClass:NSString.class] && [appId length] > 0 && [appId length] <= 256 && [environment isKindOfClass:NSString.class] && [environment length] > 0 && [environment length] <= 64;
  return valid ? @{@"appId":appId, @"environment":environment} : @{};
}
+ (BOOL)ownsResume:(NSDictionary *)resume { NSDictionary *owner = [self runtimeOwner]; return owner.count == 2 && [resume[@"appId"] isEqual:owner[@"appId"]] && [resume[@"environment"] isEqual:owner[@"environment"]]; }
@end
