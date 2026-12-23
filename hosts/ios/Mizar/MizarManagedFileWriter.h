#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"
NS_ASSUME_NONNULL_BEGIN
@interface MizarManagedFileWriter:NSObject
- (instancetype)initWithFiles:(id<MizarImageFiles>)files commit:(BOOL(^)(NSString *,NSURL *))commit active:(BOOL(^)(void))active;
/** Only YES acknowledges exact original owned-file cleanup. Legacy void cleanup
 * does not prove release; failure without this port retains the original job. */
- (instancetype)initWithFiles:(id<MizarImageFiles>)files commit:(BOOL(^)(NSString *,NSURL *))commit discard:(BOOL(^)(NSString *,NSURL *))discard active:(BOOL(^)(void))active;
- (void)invoke:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
