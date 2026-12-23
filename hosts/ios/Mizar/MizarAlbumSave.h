#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"
NS_ASSUME_NONNULL_BEGIN
@protocol MizarAlbumFiles <MizarImageFiles>
// Video copies use their real source size, independently of image pool limits.
- (BOOL)albumReserveFile:(NSString *)identifier bytes:(unsigned long long)bytes;
// The bool is the exact borrow's phase, not a second reference-count decrement.
- (BOOL)albumEndFile:(NSString *)identifier borrowed:(BOOL *)borrowed;
- (BOOL)albumRetireFile:(NSString *)identifier url:(NSURL *)url created:(BOOL)created device:(unsigned long long)device inode:(unsigned long long)inode;
@end
@interface MizarAlbumSave:NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithFiles:(id<MizarAlbumFiles>)files foreground:(BOOL(^)(void))foreground;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
// Bounds parser is the actual production implementation. No codec/track success
// is inferred from this result; AVFoundation must separately find real video.
FOUNDATION_EXPORT NSString * _Nullable MizarVideoContainer(int fd,unsigned long long size,NSError **error);
NS_ASSUME_NONNULL_END
