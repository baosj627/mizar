#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** A single bounded, ephemeral transport; completion follows real task finalization. */
@interface MizarBundleHTTP : NSObject <NSURLSessionDataDelegate, NSURLSessionTaskDelegate>
+ (instancetype)fetch:(NSURLRequest *)request maximum:(NSUInteger)maximum expected:(NSInteger)expected allow304:(BOOL)allow304 timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *_Nullable, NSHTTPURLResponse *_Nullable, NSError *_Nullable))completion;
/** Same production delegate with an injected NSURLProtocol fixture configuration. */
+ (instancetype)fetch:(NSURLRequest *)request configuration:(NSURLSessionConfiguration *)configuration maximum:(NSUInteger)maximum expected:(NSInteger)expected allow304:(BOOL)allow304 timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *_Nullable, NSHTTPURLResponse *_Nullable, NSError *_Nullable))completion;
- (void)cancel;
@end
NS_ASSUME_NONNULL_END
