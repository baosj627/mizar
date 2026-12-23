#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"
#import "MizarManagedFileWriter.h"
NS_ASSUME_NONNULL_BEGIN
/** Main-queue manual paste API. Uses the existing image codec and media journal.
 * iOS 16+ may show the system paste approval prompt; this is not UIPasteControl
 * and never bypasses that prompt or installs a clipboard observer.
 */
@interface MizarClipboardImage : NSObject
- (instancetype)initWithFiles:(id<MizarImageFiles>)files writer:(MizarManagedFileWriter *)writer images:(MizarImageProcessor *)images foreground:(BOOL(^)(void))foreground retire:(BOOL(^)(NSString *))retire;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
