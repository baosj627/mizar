#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@protocol MizarPixelFiles <NSObject>
- (BOOL)pixelActive;
- (nullable NSDictionary *)pixelAcquireFile:(NSString *)identifier; // exact token + NSURL
- (BOOL)pixelReleaseLease:(NSString *)token;
- (NSURL *)ownedMediaDirectory;
- (BOOL)pixelReserveFile:(NSString *)identifier maximum:(unsigned long long)maximum;
- (BOOL)pixelRegisterFile:(NSString *)identifier url:(NSURL *)url;
- (BOOL)pixelDiscardFile:(NSString *)identifier url:(NSURL *)url;
@end
/** Main-queue dispatch; real ImageIO/CoreGraphics workers. Original callback
 * follows actual worker/cleanup settlement, not logical timeout/cancel request.
 */
@interface MizarImagePixels:NSObject
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
