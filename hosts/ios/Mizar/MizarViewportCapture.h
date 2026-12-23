#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import "MizarImageProcessor.h"
@class UIView;

@interface MizarViewportPixels:NSObject
@property(nonatomic,readonly) CGImageRef image;
@property(nonatomic,readonly) double viewportWidth,viewportHeight;
@property(nonatomic,weak) id tag;
- (instancetype)initWithImage:(CGImageRef)image width:(double)width height:(double)height;
@end
@protocol MizarViewportSource<NSObject>
- (BOOL)active;
- (MizarViewportPixels *)capture:(NSString **)error;
- (BOOL)current:(MizarViewportPixels *)pixels;
@end
/** SDK-only UIKit source; the bounded capture lifecycle remains Foundation-testable. */
id<MizarViewportSource> MizarViewportSourceForView(UIView *(^view)(void),BOOL (^foreground)(void));
@interface MizarViewportCapture:NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithSource:(id<MizarViewportSource>)source files:(id<MizarImageFiles>)files retire:(BOOL (^)(NSString *))retire;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
- (void)background;
@end
