#import <Foundation/Foundation.h>
FOUNDATION_EXPORT NSString *MizarValidatedBundleBaseURL(id value, BOOL appProfile);
FOUNDATION_EXPORT NSString *MizarBundleTrustIdentifier(NSString *baseURL);
@interface MizarHostConfig : NSObject
+ (NSDictionary *)configuration;
+ (NSString *)bundleBaseURL;
+ (NSDictionary *)runtimeOwner;
+ (BOOL)ownsResume:(NSDictionary *)resume;
@end
