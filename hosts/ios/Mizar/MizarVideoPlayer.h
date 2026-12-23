#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import "MizarFontFace.h"
@interface MizarVideoPlayer : NSObject
- (instancetype)initWithFiles:(id<MizarFontFiles>)files presenter:(UIViewController *(^)(void))presenter active:(BOOL(^)(void))active;
- (instancetype)initWithFiles:(id<MizarFontFiles>)files presenter:(UIViewController *(^)(void))presenter active:(BOOL(^)(void))active viewOwner:(id)viewOwner;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)background;
- (void)dispose;
@end
