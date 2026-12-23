#import <Foundation/Foundation.h>
#import "MizarImagePixels.h"
NS_ASSUME_NONNULL_BEGIN
@class MizarEditorAssets;
@interface MizarEditorAssetReader:NSObject
@property(nonatomic,readonly)NSString *mimeType;
@property(nonatomic,readonly)NSUInteger size;
- (NSInteger)read:(void *)bytes maximum:(NSUInteger)maximum;
- (BOOL)close;
@end
/** Same runtime/installation scope; original managed registry charges copies.
 * Images do not acquire general WebView file or network permission. */
@interface MizarEditorAssets:NSObject
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files;
- (void)prepare:(NSString *)fileId alive:(BOOL(^)(void))alive reply:(void(^)(NSDictionary *))reply;
- (BOOL)bind:(NSArray<NSString *> *)assetIds request:(NSString *)request error:(NSString *_Nullable *_Nullable)error;
- (void)unbind:(NSString *)request;
- (nullable MizarEditorAssetReader *)open:(NSString *)assetId request:(NSString *)request;
- (BOOL)releaseAssets:(NSArray<NSString *> *)assetIds;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
