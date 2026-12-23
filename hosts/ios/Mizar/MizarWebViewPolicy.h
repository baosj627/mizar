#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT NSString *const MizarPackagedWebViewCSP;
FOUNDATION_EXPORT BOOL MizarWebViewFields(id value,NSArray<NSString *> *allowed,NSUInteger count);
FOUNDATION_EXPORT BOOL MizarWebViewID(id value);
FOUNDATION_EXPORT BOOL MizarWebViewInteger(id value,double maximum);
FOUNDATION_EXPORT BOOL MizarWebViewData(id value);
@interface MizarWebViewPolicy:NSObject
- (nullable instancetype)initWithData:(NSData *)data;
- (nullable NSDictionary *)declaration:(NSDictionary *)wire valid:(BOOL *)valid;
- (nullable NSString *)resource:(NSURL *)URL prefix:(NSString *)prefix resources:(NSArray *)resources;
- (BOOL)verify:(NSData *)data path:(NSString *)path;
@end
NS_ASSUME_NONNULL_END
