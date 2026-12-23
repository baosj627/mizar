#import "MizarViewportCapture.h"
#import <UIKit/UIKit.h>
#include <math.h>
@interface MizarUIViewSnapshotSource:NSObject<MizarViewportSource>
@property(nonatomic,copy) UIView *(^view)(void);
@property(nonatomic,copy) BOOL (^foreground)(void);
@end
@implementation MizarUIViewSnapshotSource
- (BOOL)active{return self.view&&self.foreground&&self.view()!=nil&&self.foreground();}
- (MizarViewportPixels *)capture:(NSString **)error{
  UIView *view=self.view();double width=view.bounds.size.width,height=view.bounds.size.height,scale=view.window.screen.scale;
  if(!self.active||!view.window||view.hidden||view.alpha<=0){*error=@"CANCELLED";return nil;}
  if(!isfinite(width)||!isfinite(height)||!isfinite(scale)||width<=0||height<=0||scale<=0){*error=@"MEDIA_ERROR";return nil;}
  double pixelsWide=ceil(width*scale),pixelsHigh=ceil(height*scale);
  if(pixelsWide>8192||pixelsHigh>8192||pixelsWide*pixelsHigh>24000000){*error=@"RESOURCE_EXHAUSTED";return nil;}
  UIGraphicsImageRendererFormat *format=[UIGraphicsImageRendererFormat defaultFormat];format.scale=scale;format.opaque=NO;format.preferredRange=UIGraphicsImageRendererFormatRangeStandard;
  UIGraphicsImageRenderer *renderer=[[UIGraphicsImageRenderer alloc]initWithSize:view.bounds.size format:format];__block BOOL drawn=NO;
  UIImage *image=[renderer imageWithActions:^(__unused UIGraphicsImageRendererContext *context){drawn=[view drawViewHierarchyInRect:CGRectMake(0,0,width,height) afterScreenUpdates:NO];}];
  if(!drawn||!image.CGImage){*error=@"MEDIA_ERROR";return nil;}
  MizarViewportPixels *result=[[MizarViewportPixels alloc]initWithImage:image.CGImage width:width height:height];result.tag=view;return result;
}
- (BOOL)current:(MizarViewportPixels *)pixels{UIView *view=self.view();return self.active&&view&&view==pixels.tag&&view.window&&!view.hidden&&view.alpha>0&&view.bounds.size.width==pixels.viewportWidth&&view.bounds.size.height==pixels.viewportHeight;}
@end
id<MizarViewportSource> MizarViewportSourceForView(UIView *(^view)(void),BOOL (^foreground)(void)){MizarUIViewSnapshotSource *source=[MizarUIViewSnapshotSource new];source.view=view;source.foreground=foreground;return source;}
