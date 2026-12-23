#import <Foundation/Foundation.h>
#import "../MizarModules.h"

@protocol MizarImageFiles <NSObject>
- (NSURL *)ownedMediaDirectory;
- (NSURL *)imageAcquireFile:(NSString *)identifier;
- (void)imageReleaseFile:(NSString *)identifier;
- (BOOL)imageReserveFile:(NSString *)identifier maximum:(unsigned long long)maximum;
- (BOOL)imageRegisterFile:(NSString *)identifier url:(NSURL *)url;
- (void)imageDiscardFile:(NSString *)identifier url:(NSURL *)url;
@end

/** Owns CPU/image-codec work, not a picker. Call from the main queue. */
@interface MizarImageProcessor : NSObject
- (instancetype)initWithFiles:(id<MizarImageFiles>)files;
+ (BOOL)handles:(NSString *)action;
#if MIZAR_MODULE_SCAN
/** Internal scanner-only reader. The caller owns the slot and keeps the
 * PHPicker provider's temporary URL valid through this synchronous call. */
+ (BOOL)acquireScannerImageSlot;
+ (void)releaseScannerImageSlot;
+ (NSDictionary *)scanPickerImageURL:(NSURL *)url scanTypes:(NSArray<NSString *> *)scanTypes
                           cancelled:(BOOL (^)(void))cancelled error:(NSError **)error;
#endif
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
@end
