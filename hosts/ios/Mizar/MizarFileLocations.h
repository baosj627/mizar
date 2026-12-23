#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"

/** Main-queue, metadata-only locator. Does not publish sandbox backing URLs. */
@interface MizarFileLocations : NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
+ (NSDictionary *)perform:(NSString *)action args:(NSDictionary *)args files:(id<MizarImageFiles>)files active:(BOOL (^)(void))active;
@end
