#import <Foundation/Foundation.h>
#import "MizarDownloadCheckpoints.h"
NS_ASSUME_NONNULL_BEGIN
/** Same-runtime foreground URLSession downloads. The supplied ports own every file. */
@interface MizarResumableDownload : NSObject
+ (NSArray<NSString *> *)operations;
+ (NSArray<NSString *> *)checkpointOperations;
- (void)configureCheckpoints:(MizarMediaRecovery *)recovery product:(NSString *)product vault:(NSDictionary *(^)(NSString *,NSDictionary *))vault;
- (void)invokeCheckpoint:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *result))reply;
- (instancetype)initWithDirectory:(NSURL *)directory
                         reserve:(BOOL (^)(NSString *identifier, uint64_t bytes))reserve
                          commit:(BOOL (^)(NSString *identifier, NSURL *file))commit
                         release:(BOOL (^)(NSString *identifier))release
                      otherSlots:(NSUInteger (^)(void))otherSlots
                            emit:(void (^)(NSDictionary *event))emit;
/** Foundation test seam changes only the URLSession configuration, never ownership/policy. */
@property(nonatomic, strong, nullable) NSURLSessionConfiguration *configuration;
@property(nonatomic, readonly) NSUInteger activeCount;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
