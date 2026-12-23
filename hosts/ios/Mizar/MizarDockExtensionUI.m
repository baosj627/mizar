#import "MizarDockExtensionUI.h"
#import <Lynx/LynxPropsProcessor.h>
#import <QuartzCore/QuartzCore.h>

// Do not introduce a new native wrapper on legacy non-Dock hosts.
BOOL MizarSupportsDockExtension(void) { if (@available(iOS 26.0,*)) return YES; return NO; }

static UIColor *DockBase(void) { return [UIColor colorWithRed:.945 green:.944 blue:.949 alpha:1]; }
static UIColor *DockMix(UIColor *a, UIColor *b, CGFloat t) {
  CGFloat r=0,g=0,bl=0,br=0,bg=0,bb=0;
  if (![a getRed:&r green:&g blue:&bl alpha:nil]) return b;
  if (![b getRed:&br green:&bg blue:&bb alpha:nil]) return a;
  return [UIColor colorWithRed:r+(br-r)*t green:g+(bg-g)*t blue:bl+(bb-bl)*t alpha:1];
}
static UIColor *DockColor(CGColorRef value) {
  if (!value || CGColorGetAlpha(value) <= .005) return nil;
  return [UIColor colorWithCGColor:value];
}
// The status clock and the Dock's ink are dark. Keep even a black background above 4.5:1.
static double DockLinear(double v) { return v<=.04045 ? v/12.92 : pow((v+.055)/1.055,2.4); }
static double DockLuminance(UIColor *color) {
  CGFloat r=0,g=0,b=0; [color getRed:&r green:&g blue:&b alpha:nil];
  return .2126*DockLinear(r)+.7152*DockLinear(g)+.0722*DockLinear(b);
}
static UIColor *DockReadable(UIColor *color) {
  if (DockLuminance(color)>=.20) return color;
  CGFloat lo=0,hi=1;
  for (int i=0;i<7;i++) {
    CGFloat t=(lo+hi)/2;
    if (DockLuminance(DockMix(color,DockBase(),t))>=.20) hi=t; else lo=t;
  }
  return DockMix(color,DockBase(),hi);
}
// Tiny low-pass color atlas of an already-loaded decoration. Never draw the page or its layers.
enum { DockAtlasSide = 16 };
static NSData *DockImageAtlas(UIImage *image) {
  CGImageRef source=image.CGImage;
  size_t w=source?CGImageGetWidth(source):0, h=source?CGImageGetHeight(source):0;
  if (!w || !h || w>4000000/h) return NSData.data;
  NSMutableData *data=[NSMutableData dataWithLength:DockAtlasSide*DockAtlasSide*4];
  CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef ctx=CGBitmapContextCreate(data.mutableBytes,DockAtlasSide,DockAtlasSide,8,DockAtlasSide*4,
      space,kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big);
  CGColorSpaceRelease(space);
  if (!ctx) return NSData.data;
  CGContextSetInterpolationQuality(ctx,kCGInterpolationHigh);
  CGContextDrawImage(ctx,CGRectMake(0,0,DockAtlasSide,DockAtlasSide),source);
  CGContextRelease(ctx); return data;
}
@interface MizarDockBackdropPoint : NSObject
@property(nonatomic,strong) UIImage *image;
@property(nonatomic) CGPoint uv;
@property(nonatomic) CGFloat opacity;
@end
@implementation MizarDockBackdropPoint @end

static MizarDockBackdropPoint *DockImagePoint(UIImageView *v, CGPoint p, CGFloat opacity) {
  UIImage *image=v.image; CGRect rect=v.bounds;
  CGSize natural=image.size; if(!image.CGImage || natural.width<=0 || natural.height<=0) return nil;
  UIViewContentMode mode=v.contentMode;
  if(mode!=UIViewContentModeScaleToFill && mode!=UIViewContentModeRedraw) {
    CGSize s=natural;
    if(mode==UIViewContentModeScaleAspectFill || mode==UIViewContentModeScaleAspectFit){
      CGFloat x=rect.size.width/s.width,y=rect.size.height/s.height,k=mode==UIViewContentModeScaleAspectFill?MAX(x,y):MIN(x,y);
      s=CGSizeMake(s.width*k,s.height*k);
    }
    CGFloat x=CGRectGetMidX(rect)-s.width/2,y=CGRectGetMidY(rect)-s.height/2;
    if(mode==UIViewContentModeLeft||mode==UIViewContentModeTopLeft||mode==UIViewContentModeBottomLeft) x=CGRectGetMinX(rect);
    if(mode==UIViewContentModeRight||mode==UIViewContentModeTopRight||mode==UIViewContentModeBottomRight) x=CGRectGetMaxX(rect)-s.width;
    if(mode==UIViewContentModeTop||mode==UIViewContentModeTopLeft||mode==UIViewContentModeTopRight) y=CGRectGetMinY(rect);
    if(mode==UIViewContentModeBottom||mode==UIViewContentModeBottomLeft||mode==UIViewContentModeBottomRight) y=CGRectGetMaxY(rect)-s.height;
    rect=CGRectMake(x,y,s.width,s.height);
  }
  if(CGRectIsEmpty(rect)||!CGRectContainsPoint(rect,p)) return nil;
  CGFloat u=(p.x-rect.origin.x)/rect.size.width,vv=(p.y-rect.origin.y)/rect.size.height;
  CGPoint uv=CGPointMake(u,vv);
  switch(image.imageOrientation) {
    case UIImageOrientationUpMirrored: uv=CGPointMake(1-u,vv); break;
    case UIImageOrientationDown: uv=CGPointMake(1-u,1-vv); break;
    case UIImageOrientationDownMirrored: uv=CGPointMake(u,1-vv); break;
    case UIImageOrientationLeft: uv=CGPointMake(1-vv,u); break;
    case UIImageOrientationRight: uv=CGPointMake(vv,1-u); break;
    case UIImageOrientationLeftMirrored: uv=CGPointMake(vv,u); break;
    case UIImageOrientationRightMirrored: uv=CGPointMake(1-vv,1-u); break;
    default: break;
  }
  MizarDockBackdropPoint *s=[MizarDockBackdropPoint new]; s.image=image; s.uv=uv; s.opacity=opacity; return s;
}
static UIColor *DockAtlasColor(NSData *atlas, MizarDockBackdropPoint *s) {
  if(atlas.length!=DockAtlasSide*DockAtlasSide*4) return nil;
  CGFloat x=MAX(0.,MIN(DockAtlasSide-1.,s.uv.x*DockAtlasSide-.5)), y=MAX(0.,MIN(DockAtlasSide-1.,s.uv.y*DockAtlasSide-.5));
  NSUInteger i=(NSUInteger)x,j=(NSUInteger)y;
  const uint8_t *bytes=atlas.bytes; CGFloat c[4]={0};
  for(NSUInteger dy=0;dy<2;dy++) for(NSUInteger dx=0;dx<2;dx++){
    CGFloat weight=(dx?x-i:1-(x-i))*(dy?y-j:1-(y-j));
    const uint8_t *pixel=bytes+4*(MIN(j+dy,DockAtlasSide-1)*DockAtlasSide+MIN(i+dx,DockAtlasSide-1));
    for(NSUInteger k=0;k<4;k++) c[k]+=pixel[k]*weight;
  }
  if(c[3]<1) return nil;
  return [UIColor colorWithRed:MIN(1.,c[0]/c[3]) green:MIN(1.,c[1]/c[3]) blue:MIN(1.,c[2]/c[3]) alpha:s.opacity*c[3]/255.];
}
static UIColor *DockGradient(CAGradientLayer *layer, CGPoint p) {
  NSArray *colors=layer.colors;
  if (!colors.count) return nil;
  CGRect b=layer.bounds;
  CGFloat w=b.size.width,h=b.size.height, dx=(layer.endPoint.x-layer.startPoint.x)*w,dy=(layer.endPoint.y-layer.startPoint.y)*h;
  CGFloat dot=(p.x-b.origin.x-layer.startPoint.x*w)*dx+(p.y-b.origin.y-layer.startPoint.y*h)*dy;
  CGFloat t=MIN(1.,MAX(0.,dot/MAX(1.,dx*dx+dy*dy)));
  NSArray<NSNumber *> *locations=layer.locations;
  NSUInteger n=colors.count;
  for (NSUInteger i=1;i<n;i++) {
    CGFloat lo=locations.count==n?locations[i-1].doubleValue:(CGFloat)(i-1)/(n-1);
    CGFloat hi=locations.count==n?locations[i].doubleValue:(CGFloat)i/(n-1);
    if (t<=hi || i==n-1) {
      UIColor *a=[UIColor colorWithCGColor:(__bridge CGColorRef)colors[i-1]],*bColor=[UIColor colorWithCGColor:(__bridge CGColorRef)colors[i]];
      CGFloat f=MIN(1.,MAX(0.,(t-lo)/MAX(.0001,hi-lo))),a0=CGColorGetAlpha(a.CGColor)*(1-f),a1=CGColorGetAlpha(bColor.CGColor)*f;
      return a0+a1>.005?[DockMix(a,bColor,a1/(a0+a1)) colorWithAlphaComponent:a0+a1]:nil;
    }
  }
  return DockColor((__bridge CGColorRef)colors.firstObject);
}

// Source is an isolated, explicitly declared decorative subtree. Route views are siblings, never children.
// Walk front to back so translucent artwork can be composed over the declared canvas color.
static BOOL DockBackgroundProbe(CALayer *layer, CGPoint p, NSInteger depth, NSInteger *remaining, CGFloat parentAlpha, NSMutableArray *stack) {
  if (--*remaining < 0 || depth>16 || layer.hidden || !CGRectContainsPoint(layer.bounds,p)) return NO;
  CGFloat opacity=parentAlpha*layer.opacity; if(opacity<.005) return NO;
  NSArray<CALayer *> *children=layer.sublayers;
  for(NSInteger i=(NSInteger)children.count-1;i>=0 && *remaining>0;i--) {
    CALayer *child=children[i];
    if(DockBackgroundProbe(child,[child convertPoint:p fromLayer:layer],depth+1,remaining,opacity,stack)) return YES;
  }
  if ([layer.delegate isKindOfClass:UIImageView.class]) {
    MizarDockBackdropPoint *s=DockImagePoint((UIImageView *)layer.delegate,p,opacity);
    if(s) [stack addObject:s];
  }
  UIColor *gradient=[layer isKindOfClass:CAGradientLayer.class]?DockGradient((CAGradientLayer *)layer,p):nil;
  for(UIColor *color in @[gradient?:UIColor.clearColor,DockColor(layer.backgroundColor)?:UIColor.clearColor]) {
    CGFloat alpha=CGColorGetAlpha(color.CGColor)*opacity;
    if(alpha>.005) [stack addObject:[color colorWithAlphaComponent:alpha]];
    if(alpha>=.998 || stack.count>=8) return YES;
  }
  return stack.count>=8;
}
// Observe only the small declared backdrop tree. In particular late images, replaced decorations and
// moving/clipped header art can refresh their colors without observing any route, scroll view or gesture.
static void DockFindDecoration(CALayer *layer, NSInteger depth, NSInteger *budget, NSHashTable *layers, NSHashTable *images) {
  if (--*budget<0 || depth>12) return;
  [layers addObject:layer];
  if ([layer.delegate isKindOfClass:UIImageView.class]) [images addObject:layer.delegate];
  for(CALayer *child in layer.sublayers) {
    if (*budget<=0) break;
    DockFindDecoration(child,depth+1,budget,layers,images);
  }
}

@interface MizarDockFalloff : UIView @end
@implementation MizarDockFalloff
+ (Class)layerClass { return CAGradientLayer.class; }
@end

@interface MizarDockCanvas : UIView
@property(nonatomic, readonly) UIView *source;
@property(nonatomic) CGFloat railWidth;
@property(nonatomic) BOOL ambientContent;
@property(nonatomic,copy) NSString *ambientScene;
@end

@implementation MizarDockCanvas {
  UIVisualEffectView *_glass;
  UIView *_finish;
  MizarDockFalloff *_falloff;
  CAGradientLayer *_palette, *_light, *_paletteRamp;
  NSInteger _mode;
  BOOL _maySample, _sampling, _needsAnother, _suspended, _signalQueued;
  CFTimeInterval _lastSourceChange;
  NSUInteger _epoch;
  CGSize _measured;
  NSHashTable<CALayer *> *_layers;
  NSHashTable<UIImageView *> *_images;
  NSMapTable<UIImage *, NSData *> *_atlases;
  dispatch_queue_t _colorQueue;
}
static char DockSourceContext;
- (instancetype)initWithFrame:(CGRect)frame {
  if ((self=[super initWithFrame:frame])) {
    _source=[UIView new]; _source.clipsToBounds=YES; _source.isAccessibilityElement=NO;
    [super addSubview:_source];
    self.userInteractionEnabled=NO; self.accessibilityElementsHidden=YES; _mode=-1;
    _layers=[NSHashTable weakObjectsHashTable];
    _images=[NSHashTable weakObjectsHashTable];
    _atlases=[NSMapTable weakToStrongObjectsMapTable];
    _colorQueue=dispatch_queue_create("dev.mizar.dock.palette",dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL,QOS_CLASS_UTILITY,0));
  }
  return self;
}
- (void)insertSubview:(UIView *)view atIndex:(NSInteger)index {
  if (!_source || view==_source || view==_finish) { [super insertSubview:view atIndex:index]; return; }
  [_source insertSubview:view atIndex:MIN(MAX(0,index),(NSInteger)_source.subviews.count)];
}
- (void)setRailWidth:(CGFloat)value {
  value=isfinite(value) && value>0?value:0;
  if (_railWidth==value) return;
  _railWidth=value; [self invalidateSampling]; [self setNeedsLayout];
}
- (void)setAmbientContent:(BOOL)value {
  if (_ambientContent==value) return;
  _ambientContent=value; [self invalidateSampling]; [self setNeedsLayout];
}
- (void)setAmbientScene:(NSString *)value {
  if ([_ambientScene isEqualToString:value]) return;
  _ambientScene=[value copy]; [self invalidateSampling]; [self setNeedsLayout];
}
static NSArray<NSString *> *DockLayerSignals(CALayer *layer) {
  static NSArray *keys,*gradientKeys; static dispatch_once_t once;
  dispatch_once(&once,^{
    keys=@[@"bounds",@"position",@"transform",@"hidden",@"opacity",@"backgroundColor",@"sublayers"];
    gradientKeys=[keys arrayByAddingObjectsFromArray:@[@"colors",@"locations",@"startPoint",@"endPoint"]];
  });
  return [layer isKindOfClass:CAGradientLayer.class]?gradientKeys:keys;
}
- (void)detachSourceSignals {
  for(CALayer *layer in _layers) for(NSString *key in DockLayerSignals(layer)) [layer removeObserver:self forKeyPath:key context:&DockSourceContext];
  for(UIImageView *image in _images) [image removeObserver:self forKeyPath:@"image" context:&DockSourceContext];
  [_layers removeAllObjects]; [_images removeAllObjects];
}
- (void)dealloc {
  [self detachSourceSignals]; [NSNotificationCenter.defaultCenter removeObserver:self];
}
- (void)invalidateSampling {
  _epoch++; _maySample=NO; _needsAnother=NO;
  _signalQueued=NO;
  [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(sampleSourceChange) object:nil];
  [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(sampleWhenSettled) object:nil];
  [self detachSourceSignals];
  [self applyColors:nil animate:NO];
}
- (void)didMoveToWindow {
  [super didMoveToWindow]; [self invalidateSampling];
  NSNotificationCenter *c=NSNotificationCenter.defaultCenter; [c removeObserver:self];
  UIWindowScene *scene=self.window.windowScene;
  _suspended=!scene || scene.activationState!=UISceneActivationStateForegroundActive;
  if (scene) {
    for (NSNotificationName n in @[UIAccessibilityReduceTransparencyStatusDidChangeNotification,
        UIAccessibilityDarkerSystemColorsStatusDidChangeNotification,NSProcessInfoPowerStateDidChangeNotification])
      [c addObserver:self selector:@selector(preferenceChanged:) name:n object:nil];
    for (NSNotificationName n in @[UISceneDidActivateNotification,UISceneWillDeactivateNotification,UISceneDidEnterBackgroundNotification])
      [c addObserver:self selector:@selector(preferenceChanged:) name:n object:scene];
  }
  [self setNeedsLayout];
}
- (void)preferenceChanged:(NSNotification *)n {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{[self preferenceChanged:n];}); return; }
  if ([n.name isEqual:UISceneDidActivateNotification]) _suspended=NO;
  if ([n.name isEqual:UISceneWillDeactivateNotification] || [n.name isEqual:UISceneDidEnterBackgroundNotification]) _suspended=YES;
  [self invalidateSampling]; [self setNeedsLayout];
}
- (void)ensureFinish {
  if (_finish) return;
  _finish=[UIView new]; _finish.userInteractionEnabled=NO; _finish.accessibilityElementsHidden=YES;
  _palette=[CAGradientLayer layer]; _palette.startPoint=CGPointMake(.5,0); _palette.endPoint=CGPointMake(.5,1);
  _palette.locations=@[@0,@.23,@.5,@.77,@1]; [_finish.layer addSublayer:_palette];
  // Fade the palette itself, not the UIVisualEffectView's ancestor (UIKit forbids that).
  _paletteRamp=[CAGradientLayer layer]; _paletteRamp.startPoint=CGPointMake(0,.5); _paletteRamp.endPoint=CGPointMake(1,.5);
  _paletteRamp.colors=@[(id)UIColor.clearColor.CGColor,(id)[UIColor colorWithWhite:0 alpha:.15].CGColor,
                        (id)[UIColor colorWithWhite:0 alpha:.81].CGColor,(id)UIColor.blackColor.CGColor];
  _palette.mask=_paletteRamp;
  _glass=[[UIVisualEffectView alloc] initWithEffect:nil];
  _glass.userInteractionEnabled=NO; _glass.overrideUserInterfaceStyle=UIUserInterfaceStyleLight;
  _falloff=[MizarDockFalloff new]; CAGradientLayer *mask=(CAGradientLayer *)_falloff.layer;
  mask.startPoint=CGPointMake(0,.5); mask.endPoint=CGPointMake(1,.5);
  mask.colors=@[(id)UIColor.clearColor.CGColor,(id)[UIColor colorWithWhite:0 alpha:.20].CGColor,(id)[UIColor colorWithWhite:0 alpha:.49].CGColor];
  mask.locations=@[@0,@.4,@1]; [_finish addSubview:_glass];
  // A diagonal specular ramp would tint the bottom-left edge of a tall Dock.
  _light=[CAGradientLayer layer]; _light.startPoint=CGPointMake(0,.5); _light.endPoint=CGPointMake(1,.5);
  _light.colors=@[(id)UIColor.clearColor.CGColor,(id)[UIColor colorWithRed:.86 green:.93 blue:1 alpha:.10].CGColor,
                    (id)[UIColor colorWithWhite:1 alpha:.12].CGColor]; [_finish.layer addSublayer:_light];
  [super addSubview:_finish]; [self applyColors:nil animate:NO];
}
- (void)applyColors:(NSArray<UIColor *> *)colors animate:(BOOL)animate {
  if (!_palette) return;
  NSMutableArray *stops=[NSMutableArray arrayWithCapacity:5];
  UIColor *base=DockBase();
  for(NSUInteger i=0;i<5;i++){
    UIColor *raw=colors.count==5?colors[i]:base;
    UIColor *tinted=DockReadable(DockMix(base,raw,.68));
    [stops addObject:(id)tinted.CGColor];
  }
  if (animate && [_palette.colors isEqualToArray:stops]) return;
  NSArray *from=_palette.presentationLayer.colors ?: _palette.colors;
  [CATransaction begin]; [CATransaction setDisableActions:YES]; _palette.colors=stops; [CATransaction commit];
  [_palette removeAnimationForKey:@"ambient"];
  if (animate && !UIAccessibilityIsReduceMotionEnabled() && from) {
    CABasicAnimation *a=[CABasicAnimation animationWithKeyPath:@"colors"]; a.fromValue=from; a.toValue=stops;
    a.duration=.32; [_palette addAnimation:a forKey:@"ambient"];
  }
}
- (void)queueSample:(NSTimeInterval)delay {
  [self performSelector:@selector(sampleWhenSettled) withObject:nil afterDelay:delay inModes:@[NSRunLoopCommonModes]];
}
- (void)sampleSourceChange {
  _signalQueued=NO;
  if (!_maySample || !self.window) return;
  CFTimeInterval remaining=.32-(CACurrentMediaTime()-_lastSourceChange);
  if (remaining>.015) {
    _signalQueued=YES;
    [self performSelector:_cmd withObject:nil afterDelay:remaining inModes:@[NSRunLoopCommonModes]];
  } else [self sampleWhenSettled];
}
- (void)observeValueForKeyPath:(NSString *)keyPath ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
  if (context!=&DockSourceContext) { [super observeValueForKeyPath:keyPath ofObject:object change:change context:context]; return; }
  if (!NSThread.isMainThread) {
    __weak typeof(self) weak=self;
    dispatch_async(dispatch_get_main_queue(),^{ [weak observeValueForKeyPath:keyPath ofObject:object change:nil context:context]; });
    return;
  }
  if (!_maySample || !self.window) return;
  if (![_layers containsObject:object] && ![_images containsObject:object]) return;
  // Actual background changes share one deferred wakeup. No tree walk in property callbacks.
  _lastSourceChange=CACurrentMediaTime();
  if (!_signalQueued) {
    _signalQueued=YES;
    [self performSelector:@selector(sampleSourceChange) withObject:nil afterDelay:.32 inModes:@[NSRunLoopCommonModes]];
  }
}
- (void)sampleWhenSettled {
  if (!_maySample || !self.window) return;
  if (_sampling) { _needsAnother=YES; return; }
  CGRect b=_source.bounds; CGFloat w=b.size.width,h=b.size.height;
  if (_railWidth<1 || _railWidth>=w || h<1) return;
  NSMutableArray<NSArray *> *samples=[NSMutableArray arrayWithCapacity:10];
  const CGFloat ys[]={.05,.26,.50,.74,.95};
  for(NSUInteger y=0;y<5;y++) for(NSUInteger x=0;x<2;x++) {
    NSInteger budget=72; NSMutableArray *stack=[NSMutableArray arrayWithCapacity:4];
    // Both samples lie underneath the glass. Never reach across the rail into the route.
    CGPoint p=CGPointMake(CGRectGetMaxX(b)-_railWidth+_railWidth*(x?.62:.18),CGRectGetMinY(b)+h*ys[y]);
    DockBackgroundProbe(_source.layer,p,0,&budget,1,stack); [samples addObject:stack];
  }
  NSHashTable *layers=[NSHashTable weakObjectsHashTable], *images=[NSHashTable weakObjectsHashTable];
  NSInteger watchBudget=24; DockFindDecoration(_source.layer,0,&watchBudget,layers,images);
  for(CALayer *layer in _layers) if (![layers containsObject:layer])
    for(NSString *key in DockLayerSignals(layer)) [layer removeObserver:self forKeyPath:key context:&DockSourceContext];
  for(CALayer *layer in layers) if (![_layers containsObject:layer])
    for(NSString *key in DockLayerSignals(layer)) [layer addObserver:self forKeyPath:key options:0 context:&DockSourceContext];
  for(UIImageView *v in _images) if (![images containsObject:v]) [v removeObserver:self forKeyPath:@"image" context:&DockSourceContext];
  for(UIImageView *v in images) if (![_images containsObject:v]) [v addObserver:self forKeyPath:@"image" options:0 context:&DockSourceContext];
  _layers=layers; _images=images;
  _sampling=YES;
  NSUInteger epoch=_epoch; __weak typeof(self) weak=self;
  NSMapTable *cache=_atlases; // serial utility queue is the only reader/writer
  dispatch_async(_colorQueue,^{
    NSMutableArray<UIColor *> *resolved=[NSMutableArray arrayWithCapacity:10];
    for(NSArray *stack in samples) {
      UIColor *composite=DockBase();
      for(id item in stack.reverseObjectEnumerator){
        UIColor *c=item;
        if ([item isKindOfClass:MizarDockBackdropPoint.class]) {
          MizarDockBackdropPoint *point=item; NSData *atlas=[cache objectForKey:point.image];
          if (!atlas) { atlas=DockImageAtlas(point.image); if(cache.count>=24) [cache removeAllObjects]; [cache setObject:atlas forKey:point.image]; }
          c=DockAtlasColor(atlas,point);
        }
        if(c) composite=DockMix(composite,c,CGColorGetAlpha(c.CGColor));
      }
      [resolved addObject:composite];
    }
    NSMutableArray *stops=[NSMutableArray arrayWithCapacity:5];
    for(NSUInteger i=0;i<10;i+=2) [stops addObject:DockMix(resolved[i],resolved[i+1],.46)];
    dispatch_async(dispatch_get_main_queue(),^{
      MizarDockCanvas *canvas=weak; if(!canvas) return;
      canvas->_sampling=NO;
      if (canvas->_epoch==epoch && canvas->_maySample && canvas.window) [canvas applyColors:stops animate:YES];
      if (canvas->_needsAnother && canvas->_maySample) { canvas->_needsAnother=NO; [canvas queueSample:.1]; }
    });
  });
}
- (void)layoutSubviews {
  [super layoutSubviews];
  CGRect b=self.bounds; CGFloat w=b.size.width,h=b.size.height;
  BOOL rail=_railWidth>0 && _railWidth<w && h>0;
  BOOL contrast=UIAccessibilityIsReduceTransparencyEnabled() || UIAccessibilityDarkerSystemColorsEnabled();
  BOOL live=rail && self.window && !_suspended && !contrast && !NSProcessInfo.processInfo.lowPowerModeEnabled;
  BOOL allowed=live && _ambientContent && _ambientScene.length>0;
  if ((_maySample && !allowed) || !CGSizeEqualToSize(_measured,b.size)) [self invalidateSampling];
  _measured=b.size;
  [CATransaction begin]; [CATransaction setDisableActions:YES];
  _source.frame=b; // allow deliberately full-bleed page artwork to meet the transparent inner edge
  if(rail) [self ensureFinish];
  _finish.hidden=!rail;
  NSInteger mode=!rail?0:live?1:contrast?2:3;
  if (_mode!=mode) {
    _mode=mode;
    _glass.effect=live?[UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemUltraThinMaterialLight]:nil;
    _finish.backgroundColor=mode==2?UIColor.secondarySystemBackgroundColor:UIColor.clearColor;
    _palette.hidden=mode==2; _light.hidden=mode==2;
  }
  if (rail) {
    _finish.frame=CGRectMake(w-_railWidth,0,_railWidth,h); _palette.frame=_finish.bounds;
    _paletteRamp.frame=_palette.bounds;
    CGFloat edge=MIN(18.,_railWidth*.24)/_railWidth;
    _paletteRamp.locations=@[@0,@(edge*.28),@(edge*.72),@(edge)];
    _glass.frame=_finish.bounds; _light.frame=_finish.bounds;
    if (!CGRectEqualToRect(_falloff.frame,_glass.bounds)) {
      _falloff.frame=_glass.bounds; _glass.maskView=_falloff;
    }
  }
  [CATransaction commit];
  if (allowed && !_maySample) {
    _maySample=YES;
    // Bounded retries let newly mounted/cached images arrive; stationary pages never poll.
    [self queueSample:.10]; [self queueSample:.65]; [self queueSample:2.2];
  }
}
- (UIView *)hitTest:(CGPoint)p withEvent:(UIEvent *)e { return nil; } // decorative across its entire window
@end

@implementation MizarDockExtensionUI
- (UIView *)createView { return [MizarDockCanvas new]; }
LYNX_PROP_SETTER("rail-width", setRailWidth, CGFloat) { ((MizarDockCanvas *)self.view).railWidth=requestReset?0:value; }
LYNX_PROP_SETTER("ambient-content", setAmbientContent, BOOL) { ((MizarDockCanvas *)self.view).ambientContent=!requestReset && value; }
LYNX_PROP_SETTER("ambient-scene", setAmbientScene, NSString *) { ((MizarDockCanvas *)self.view).ambientScene=requestReset?nil:value; }
@end
