#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT BOOL MizarFaceArgumentsValid(NSString *action, id args);
FOUNDATION_EXPORT NSDictionary *_Nullable MizarFaceBox(double x, double y, double width, double height);
FOUNDATION_EXPORT NSDictionary *_Nullable MizarFacePoint(NSDictionary *box, double x, double y);
FOUNDATION_EXPORT NSNumber *_Nullable MizarFaceDegrees(id radians);
/** Vision geometry only, never identity/recognition/biometric templates. */
@interface MizarFaceDetector : NSObject
- (instancetype)initWithFiles:(id<MizarImageFiles>)files;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
