#import "MizarMapNavigation.h"
#import "MizarSceneLifecycle.h"
#import <MapKit/MapKit.h>
#include <math.h>

static NSDictionary *MNFailure(NSString *code, NSString *message) {
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}};
}
static void MNReply(void(^reply)(NSDictionary *), NSDictionary *value) {
  @try { if (reply) reply(value); } @catch (__unused NSException *ignored) {}
}
static BOOL MNFields(NSDictionary *value, NSArray *keys) {
  if (![value isKindOfClass:NSDictionary.class] || value.count != keys.count) return NO;
  for (id key in value) if (![keys containsObject:key]) return NO;
  return YES;
}
static BOOL MNNumber(id value, double maximum) {
  return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID()
    && isfinite([value doubleValue]) && fabs([value doubleValue]) <= maximum;
}
static BOOL MNString(id value, NSUInteger maximum) {
  if (![value isKindOfClass:NSString.class] || [value lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > maximum) return NO;
  for (NSUInteger i=0; i<[value length]; i++) {
    unichar c=[value characterAtIndex:i];
    if (c<32 || (c>=127 && c<=159)) return NO;
    if (CFStringIsSurrogateHighCharacter(c)) {
      if (++i >= [value length] || !CFStringIsSurrogateLowCharacter([value characterAtIndex:i])) return NO;
    } else if (CFStringIsSurrogateLowCharacter(c)) return NO;
  }
  return YES;
}
static BOOL MNID(id value) {
  return MNString(value,160) && [value length] && [value rangeOfString:@"\\A[A-Za-z0-9_.:-]+\\z" options:NSRegularExpressionSearch].location != NSNotFound;
}
static BOOL MNInput(NSDictionary *value) {
  return MNFields(value,@[@"requestId",@"latitude",@"longitude",@"coordinateSystem",@"name",@"address",@"title",@"timeout"])
    && MNID(value[@"requestId"]) && MNNumber(value[@"latitude"],90) && MNNumber(value[@"longitude"],180)
    && [@[@"wgs84",@"gcj02"] containsObject:value[@"coordinateSystem"]]
    && MNString(value[@"name"],1000) && MNString(value[@"address"],1000) && MNString(value[@"title"],80)
    && MNNumber(value[@"timeout"],600000) && [value[@"timeout"] doubleValue]>=1
    && floor([value[@"timeout"] doubleValue]) == [value[@"timeout"] doubleValue];
}
// 与框架地图适配器相同的有界近似转换，不代表定位/GPS 精度。
// MapKit CLLocationCoordinate2D 的 API 合同是 WGS84：
// https://developer.apple.com/documentation/corelocation/cllocationcoordinate2d
static CLLocationCoordinate2D MNToGCJ(CLLocationCoordinate2D point) {
  double lat=point.latitude, lng=point.longitude;
  if (lng<72.004 || lng>137.8347 || lat<.8293 || lat>55.8271) return point;
  double x=lng-105,y=lat-35;
  double a=-100+2*x+3*y+.2*y*y+.1*x*y+.2*sqrt(fabs(x));
  double b=300+x+2*y+.1*x*x+.1*x*y+.1*sqrt(fabs(x));
  a+=(20*sin(6*x*M_PI)+20*sin(2*x*M_PI))*2/3
    +(20*sin(y*M_PI)+40*sin(y*M_PI/3))*2/3
    +(160*sin(y*M_PI/12)+320*sin(y*M_PI/30))*2/3;
  b+=(20*sin(6*x*M_PI)+20*sin(2*x*M_PI))*2/3
    +(20*sin(x*M_PI)+40*sin(x*M_PI/3))*2/3
    +(150*sin(x*M_PI/12)+300*sin(x*M_PI/30))*2/3;
  double r=lat/180*M_PI, magic=1-.006693421622965943*pow(sin(r),2), root=sqrt(magic);
  return CLLocationCoordinate2DMake(lat+a*180/((6378245*(1-.006693421622965943)/(magic*root))*M_PI),
    lng+b*180/(6378245/root*cos(r)*M_PI));
}
static CLLocationCoordinate2D MNToWGS(CLLocationCoordinate2D point) {
  CLLocationCoordinate2D result=point;
  for (NSUInteger i=0;i<8;i++) {
    CLLocationCoordinate2D forward=MNToGCJ(result);
    result.latitude-=forward.latitude-point.latitude;
    result.longitude-=forward.longitude-point.longitude;
  }
  return result;
}
static NSString *MNLabel(NSDictionary *input) {
  NSString *text=[input[@"name"] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  if (!text.length) text=[input[@"address"] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  if (!text.length) text=@"目的地";
  // 先规整复合值语法，再执行 query 编码；解码后也不能增加协议子字段。
  text=[text stringByReplacingOccurrencesOfString:@"|" withString:@"｜"];
  text=[text stringByReplacingOccurrencesOfString:@"%" withString:@"％"];
  text=[text stringByReplacingOccurrencesOfString:@":" withString:@"："];
  return [text stringByReplacingOccurrencesOfString:@"," withString:@"，"];
}
static NSString *MNQuery(NSString *provider) {
  return [@{@"apple":@"maps://",@"baidu":@"baidumap://",@"amap":@"iosamap://"} objectForKey:provider];
}
static NSString *MNProviderTitle(NSString *provider) {
  return [@{@"apple":@"Apple地图",@"baidu":@"百度地图",@"amap":@"高德地图"} objectForKey:provider];
}
static NSURL *MNRouteURL(NSString *provider, NSDictionary *input) {
  CLLocationCoordinate2D point=CLLocationCoordinate2DMake([input[@"latitude"] doubleValue],[input[@"longitude"] doubleValue]);
  NSString *lat=[NSString stringWithFormat:@"%.8f",point.latitude], *lng=[NSString stringWithFormat:@"%.8f",point.longitude];
  NSURLComponents *url;
  if ([provider isEqual:@"baidu"]) {
    // https://lbsyun.baidu.com/docs/webapi?title=mapadjustment/uri/ios
    url=[NSURLComponents componentsWithString:@"baidumap://map/direction"];
    url.queryItems=@[[NSURLQueryItem queryItemWithName:@"origin" value:@"我的位置"],
      [NSURLQueryItem queryItemWithName:@"destination" value:[NSString stringWithFormat:@"latlng:%@,%@|name:%@",lat,lng,MNLabel(input)]],
      [NSURLQueryItem queryItemWithName:@"coord_type" value:input[@"coordinateSystem"]],
      [NSURLQueryItem queryItemWithName:@"mode" value:@"driving"],
      [NSURLQueryItem queryItemWithName:@"src" value:@"ios.mizar.navigation"]];
  } else if ([provider isEqual:@"amap"]) {
    // https://lbs.amap.com/api/amap-mobile/guide/ios/route
    // 缺省起点由高德处理；dev=1 显式声明输入是 WGS84，dev=0 是 GCJ02。
    url=[NSURLComponents componentsWithString:@"iosamap://path"];
    url.queryItems=@[[NSURLQueryItem queryItemWithName:@"sourceApplication" value:@"Mizar"],
      [NSURLQueryItem queryItemWithName:@"dlat" value:lat], [NSURLQueryItem queryItemWithName:@"dlon" value:lng],
      [NSURLQueryItem queryItemWithName:@"dname" value:MNLabel(input)],
      [NSURLQueryItem queryItemWithName:@"dev" value:[input[@"coordinateSystem"] isEqual:@"wgs84"]?@"1":@"0"],
      [NSURLQueryItem queryItemWithName:@"t" value:@"0"], [NSURLQueryItem queryItemWithName:@"m" value:@"0"]];
  } else {
    if ([input[@"coordinateSystem"] isEqual:@"wgs84"]) point=MNToGCJ(point);
    url=[NSURLComponents componentsWithString:@"https://uri.amap.com/navigation"];
    url.queryItems=@[[NSURLQueryItem queryItemWithName:@"to" value:[NSString stringWithFormat:@"%.6f,%.6f,%@",point.longitude,point.latitude,MNLabel(input)]],
      [NSURLQueryItem queryItemWithName:@"mode" value:@"car"], [NSURLQueryItem queryItemWithName:@"callnative" value:@"0"],
      [NSURLQueryItem queryItemWithName:@"src" value:@"mizar"]];
  }
  return url.URL;
}
static UIColor *MNColor(uint32_t hex) {
  return [UIColor colorWithRed:((hex>>16)&255)/255.0 green:((hex>>8)&255)/255.0 blue:(hex&255)/255.0 alpha:1];
}
static UIFont *MNFont(CGFloat size, UIFontWeight weight, UIFontTextStyle style, UITraitCollection *traits) {
  return [[UIFontMetrics metricsForTextStyle:style] scaledFontForFont:[UIFont systemFontOfSize:size weight:weight] compatibleWithTraitCollection:traits];
}
static CGFloat MNChoiceHeight(UITraitCollection *traits) {
  CGFloat text=MNFont(17,UIFontWeightMedium,UIFontTextStyleBody,traits).lineHeight
    +MNFont(12,UIFontWeightRegular,UIFontTextStyleCaption1,traits).lineHeight+4;
  return MAX(76,ceil(text)+24);
}
// 各地图使用同一个通用导航箭头；仅用淡彩区分，不仿造第三方品牌标志。
@interface MNDirectionIcon : UIView
@end
@implementation MNDirectionIcon
- (void)drawRect:(CGRect)rect {
  CGFloat scale=MIN(rect.size.width,rect.size.height)/44;
  UIBezierPath *arrow=[UIBezierPath bezierPath];
  [arrow moveToPoint:CGPointMake(31*scale,12*scale)];
  [arrow addLineToPoint:CGPointMake(23*scale,33*scale)];
  [arrow addLineToPoint:CGPointMake(19*scale,25*scale)];
  [arrow addLineToPoint:CGPointMake(11*scale,21*scale)];
  [arrow closePath];[self.tintColor setFill];[arrow fill];
}
@end
@interface MNChevron : UIView
@end
@implementation MNChevron
- (void)drawRect:(CGRect)rect {
  UIBezierPath *path=[UIBezierPath bezierPath];
  [path moveToPoint:CGPointMake(3,4)];[path addLineToPoint:CGPointMake(8,10)];[path addLineToPoint:CGPointMake(3,16)];
  path.lineWidth=1.8;path.lineCapStyle=kCGLineCapRound;path.lineJoinStyle=kCGLineJoinRound;
  [MNColor(0xB9C1CD) setStroke];[path stroke];
}
@end
@interface MNChoiceRow : UIButton
- (instancetype)initWithProvider:(NSString *)provider traits:(UITraitCollection *)traits;
@end
@implementation MNChoiceRow
- (instancetype)initWithProvider:(NSString *)provider traits:(UITraitCollection *)traits {
  if((self=[super initWithFrame:CGRectZero])) {
    self.backgroundColor=UIColor.whiteColor;self.layer.cornerRadius=16;self.clipsToBounds=YES;
    self.isAccessibilityElement=YES;self.accessibilityTraits=UIAccessibilityTraitButton;
    self.accessibilityLabel=[NSString stringWithFormat:@"%@，打开 App 规划路线",MNProviderTitle(provider)];
    MNDirectionIcon *icon=[MNDirectionIcon new];icon.translatesAutoresizingMaskIntoConstraints=NO;
    icon.layer.cornerRadius=14;icon.clipsToBounds=YES;icon.userInteractionEnabled=NO;
    if([provider isEqual:@"apple"]){icon.backgroundColor=MNColor(0xEAF0F6);icon.tintColor=MNColor(0x72839A);}
    else if([provider isEqual:@"baidu"]){icon.backgroundColor=MNColor(0xFFF0EE);icon.tintColor=MNColor(0xE57F78);}
    else {icon.backgroundColor=MNColor(0xEDF3FF);icon.tintColor=MNColor(0x7395E7);}
    UILabel *name=[UILabel new];name.text=MNProviderTitle(provider);name.textColor=MNColor(0x20242B);
    name.font=MNFont(17,UIFontWeightMedium,UIFontTextStyleBody,traits);name.adjustsFontForContentSizeCategory=YES;
    name.numberOfLines=1;name.lineBreakMode=NSLineBreakByTruncatingTail;
    UILabel *detail=[UILabel new];detail.text=@"打开 App 规划路线";detail.textColor=MNColor(0x87909E);
    detail.font=MNFont(12,UIFontWeightRegular,UIFontTextStyleCaption1,traits);detail.adjustsFontForContentSizeCategory=YES;
    detail.numberOfLines=1;detail.lineBreakMode=NSLineBreakByTruncatingTail;
    UIStackView *text=[[UIStackView alloc]initWithArrangedSubviews:@[name,detail]];
    text.axis=UILayoutConstraintAxisVertical;text.spacing=4;text.translatesAutoresizingMaskIntoConstraints=NO;
    text.userInteractionEnabled=NO;text.accessibilityElementsHidden=YES;
    MNChevron *chevron=[MNChevron new];chevron.backgroundColor=UIColor.clearColor;
    chevron.translatesAutoresizingMaskIntoConstraints=NO;chevron.userInteractionEnabled=NO;
    [self addSubview:icon];[self addSubview:text];[self addSubview:chevron];
    [NSLayoutConstraint activateConstraints:@[
      [self.heightAnchor constraintGreaterThanOrEqualToConstant:MNChoiceHeight(traits)],
      [icon.leadingAnchor constraintEqualToAnchor:self.leadingAnchor constant:16],
      [icon.centerYAnchor constraintEqualToAnchor:self.centerYAnchor],
      [icon.widthAnchor constraintEqualToConstant:44],[icon.heightAnchor constraintEqualToConstant:44],
      [text.leadingAnchor constraintEqualToAnchor:icon.trailingAnchor constant:14],
      [text.centerYAnchor constraintEqualToAnchor:self.centerYAnchor],
      [text.topAnchor constraintGreaterThanOrEqualToAnchor:self.topAnchor constant:12],
      [text.bottomAnchor constraintLessThanOrEqualToAnchor:self.bottomAnchor constant:-12],
      [text.trailingAnchor constraintEqualToAnchor:chevron.leadingAnchor constant:-12],
      [chevron.trailingAnchor constraintEqualToAnchor:self.trailingAnchor constant:-16],
      [chevron.centerYAnchor constraintEqualToAnchor:self.centerYAnchor],
      [chevron.widthAnchor constraintEqualToConstant:12],[chevron.heightAnchor constraintEqualToConstant:20]
    ]];
  }
  return self;
}
- (void)setHighlighted:(BOOL)highlighted {
  [super setHighlighted:highlighted];self.backgroundColor=MNColor(highlighted?0xEEF1F6:0xFFFFFF);
}
@end
@interface MNChooser : UIViewController <UIAdaptivePresentationControllerDelegate>
@property(nonatomic,copy) NSArray<NSString *> *providers;
@property(nonatomic,copy) NSString *heading;
@property(nonatomic,copy) NSString *destination;
@property(nonatomic) CGFloat sheetWidth;
@property(nonatomic,copy) void(^choose)(NSString *);
@property(nonatomic,copy) void(^closed)(void);
@property(nonatomic,copy) void(^appeared)(void);
@property(nonatomic) BOOL reportedClosed;
- (CGFloat)contentHeightForTraits:(UITraitCollection *)traits;
@end
@implementation MNChooser
- (CGFloat)contentHeightForTraits:(UITraitCollection *)traits {
  UIFont *subtitleFont=MNFont(13,UIFontWeightRegular,UIFontTextStyleSubheadline,traits);
  CGFloat width=MAX(160,self.sheetWidth-40);
  CGRect subtitle=[self.destination boundingRectWithSize:CGSizeMake(width,CGFLOAT_MAX)
    options:NSStringDrawingUsesLineFragmentOrigin|NSStringDrawingUsesFontLeading
    attributes:@{NSFontAttributeName:subtitleFont} context:nil];
  CGFloat subtitleHeight=ceil(MIN(subtitleFont.lineHeight*2,MAX(subtitleFont.lineHeight,subtitle.size.height)));
  CGFloat titleHeight=ceil(MNFont(20,UIFontWeightSemibold,UIFontTextStyleHeadline,traits).lineHeight);
  CGFloat rows=MNChoiceHeight(traits)*self.providers.count+10*MAX(0,(NSInteger)self.providers.count-1);
  CGFloat cancelHeight=MAX(52,ceil(MNFont(16,UIFontWeightMedium,UIFontTextStyleBody,traits).lineHeight)+24);
  // detent 高度不含系统底部安全区；与下面的真实约束保持一致，避免两项时大块留白。
  return 24+titleHeight+6+subtitleHeight+16+rows+12+cancelHeight+20;
}
- (void)viewDidLoad {
  [super viewDidLoad];self.presentationController.delegate=self;
  self.overrideUserInterfaceStyle=UIUserInterfaceStyleLight;self.view.backgroundColor=MNColor(0xF6F7FA);
  UIScrollView *scroll=[UIScrollView new];scroll.translatesAutoresizingMaskIntoConstraints=NO;
  scroll.contentInsetAdjustmentBehavior=UIScrollViewContentInsetAdjustmentNever;
  scroll.showsVerticalScrollIndicator=NO;scroll.alwaysBounceVertical=NO;[self.view addSubview:scroll];
  UILabel *title=[UILabel new];title.text=self.heading.length?self.heading:@"选择导航地图";
  title.font=MNFont(20,UIFontWeightSemibold,UIFontTextStyleHeadline,self.traitCollection);
  title.textColor=MNColor(0x20242B);title.numberOfLines=1;title.lineBreakMode=NSLineBreakByTruncatingTail;
  title.adjustsFontForContentSizeCategory=YES;
  UILabel *subtitle=[UILabel new];subtitle.text=self.destination;subtitle.textColor=MNColor(0x87909E);
  subtitle.font=MNFont(13,UIFontWeightRegular,UIFontTextStyleSubheadline,self.traitCollection);
  subtitle.numberOfLines=2;subtitle.lineBreakMode=NSLineBreakByTruncatingTail;subtitle.adjustsFontForContentSizeCategory=YES;
  UIStackView *header=[[UIStackView alloc]initWithArrangedSubviews:@[title,subtitle]];
  header.axis=UILayoutConstraintAxisVertical;header.spacing=6;
  UIStackView *options=[UIStackView new];options.axis=UILayoutConstraintAxisVertical;options.spacing=10;
  for(NSUInteger index=0;index<self.providers.count;index++) {
    NSString *provider=self.providers[index];MNChoiceRow *button=[[MNChoiceRow alloc]initWithProvider:provider traits:self.traitCollection];
    button.accessibilityIdentifier=[@"mizar-map-" stringByAppendingString:provider];button.tag=index;
    [button addTarget:self action:@selector(select:) forControlEvents:UIControlEventTouchUpInside];[options addArrangedSubview:button];
  }
  UIButton *cancel=[UIButton buttonWithType:UIButtonTypeSystem];[cancel setTitle:@"取消" forState:UIControlStateNormal];
  [cancel setTitleColor:MNColor(0x667080) forState:UIControlStateNormal];cancel.backgroundColor=UIColor.whiteColor;
  cancel.layer.cornerRadius=16;cancel.clipsToBounds=YES;cancel.accessibilityIdentifier=@"mizar-map-cancel";
  cancel.titleLabel.font=MNFont(16,UIFontWeightMedium,UIFontTextStyleBody,self.traitCollection);
  cancel.titleLabel.adjustsFontForContentSizeCategory=YES;
  CGFloat cancelHeight=MAX(52,ceil(cancel.titleLabel.font.lineHeight)+24);
  [cancel.heightAnchor constraintGreaterThanOrEqualToConstant:cancelHeight].active=YES;
  [cancel addTarget:self action:@selector(cancel) forControlEvents:UIControlEventTouchUpInside];
  UIStackView *stack=[[UIStackView alloc]initWithArrangedSubviews:@[header,options,cancel]];
  stack.axis=UILayoutConstraintAxisVertical;stack.spacing=12;[stack setCustomSpacing:16 afterView:header];
  stack.translatesAutoresizingMaskIntoConstraints=NO;[scroll addSubview:stack];
  [NSLayoutConstraint activateConstraints:@[
    [scroll.leadingAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.leadingAnchor],
    [scroll.trailingAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.trailingAnchor],
    [scroll.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor],
    [scroll.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.bottomAnchor],
    [stack.leadingAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.leadingAnchor constant:20],
    [stack.trailingAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.trailingAnchor constant:-20],
    [stack.topAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.topAnchor constant:24],
    [stack.bottomAnchor constraintEqualToAnchor:scroll.contentLayoutGuide.bottomAnchor constant:-20],
    [stack.widthAnchor constraintEqualToAnchor:scroll.frameLayoutGuide.widthAnchor constant:-40]
  ]];
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  CGFloat width=self.view.safeAreaLayoutGuide.layoutFrame.size.width;
  if(width>0 && fabs(self.sheetWidth-width)>1) {
    self.sheetWidth=width;
    if(@available(iOS 16.0,*))[self.sheetPresentationController invalidateDetents];
  }
}
- (void)select:(UIButton *)button {if (self.choose) self.choose(self.providers[(NSUInteger)button.tag]);}
- (void)viewDidAppear:(BOOL)animated {
  [super viewDidAppear:animated];if(self.appeared)self.appeared();
}
- (void)cancel {if (self.choose) self.choose(nil);}
- (void)reportClosed {
  if(!self.reportedClosed){self.reportedClosed=YES;if(self.closed)self.closed();}
}
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
  if(presentationController.presentedViewController==self)[self reportClosed];
}
@end

@class MNJob;
@interface MizarMapNavigation ()
@property(nonatomic,weak) UIView *viewport;
@property(nonatomic,strong) MNJob *current;
@property(nonatomic) BOOL disposed;
@end
@interface MNJob : NSObject
@property(nonatomic,strong) MizarMapNavigation *owner;
@property(nonatomic,copy) NSDictionary *input;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,strong) MNChooser *chooser;
@property(nonatomic,weak) UIWindowScene *scene;
@property(nonatomic,copy) NSString *selected;
@property(nonatomic) BOOL terminal,invoked,presenting,closing,choiceMade;
@end
@implementation MNJob @end
// 保留至自己的原生界面真正关闭/系统派发回执，不能超时后与另一个 owner 重叠。
static MNJob *MNPhysical;

@implementation MizarMapNavigation
+ (NSArray<NSString *> *)operations {return @[@"navigateToLocation",@"cancelMapNavigation"];}
+ (BOOL)handles:(NSString *)action {return [self.operations containsObject:action];}
- (instancetype)initWithViewport:(UIView *)viewport {if((self=[super init]))self.viewport=viewport;return self;}
- (void)releaseJob:(MNJob *)job {
  [job.timer invalidate];job.timer=nil;
  if (self.current==job) self.current=nil;
  if (MNPhysical==job) MNPhysical=nil;
  job.chooser.choose=nil;job.chooser.closed=nil;job.chooser.appeared=nil;job.chooser=nil;job.owner=nil;
}
- (void)replyJob:(MNJob *)job value:(NSDictionary *)value {
  if(job.terminal)return;job.terminal=YES;[job.timer invalidate];job.timer=nil;
  void(^reply)(NSDictionary *)=job.reply;job.reply=nil;MNReply(reply,value);
}
- (void)closeChooser:(MNJob *)job {
  if(job.presenting||job.closing)return;
  MNChooser *chooser=job.chooser;
  if(!chooser || !chooser.presentingViewController) {[self chooserClosed:job];return;}
  // 若系统/其他组件在其上显示了不属于导航的界面，等其离开后再关闭自己的界面。
  if(chooser.presentedViewController)return;
  job.closing=YES;
  // 只关闭本请求自己的控制器，绝不关闭后来出现的其他模态页面。
  [chooser dismissViewControllerAnimated:YES completion:^{[self chooserClosed:job];}];
}
- (void)cancelJob:(MNJob *)job code:(NSString *)code message:(NSString *)message {
  [self replyJob:job value:MNFailure(code,message)];
  if(job.invoked)return; // 外部派发不能撤回；等待该系统调用的真实完成回执后释放互斥。
  [self closeChooser:job];
}
- (void)chooserClosed:(MNJob *)job {
  if(self.current!=job || MNPhysical!=job)return;
  job.chooser.choose=nil;job.chooser.closed=nil;job.chooser.appeared=nil;job.chooser=nil;job.presenting=NO;
  if(job.terminal){[self releaseJob:job];return;}
  if(job.choiceMade && job.selected){[self launch:job provider:job.selected];return;}
  [self replyJob:job value:MNFailure(@"CANCELLED",@"已取消地图导航")];[self releaseJob:job];
}
- (BOOL)ownsActiveScene:(MNJob *)job {
  return !self.disposed && MizarSceneIsActive(self.viewport) && MizarSceneForView(self.viewport)==job.scene;
}
- (void)completed:(MNJob *)job opened:(BOOL)opened provider:(NSString *)provider browser:(BOOL)browser {
  if(self.current!=job || MNPhysical!=job)return;
  if(!job.terminal) [self replyJob:job value:opened?@{@"data":@{@"opened":@YES,@"provider":provider,@"presentation":browser?@"browser":@"external"}}:
    MNFailure(@"SYSTEM_ERROR",@"地图未接受路线规划，请返回后重试或选择其他地图")];
  [self releaseJob:job];
}
- (void)launch:(MNJob *)job provider:(NSString *)provider {
  if(self.current!=job || MNPhysical!=job || job.terminal || job.invoked)return;
  if(![self ownsActiveScene:job]){[self cancelJob:job code:@"CANCELLED" message:@"来源页面已离开前台"];return;}
  BOOL browser=[provider isEqual:@"browser"];
  @try {
    if(!browser && ![UIApplication.sharedApplication canOpenURL:[NSURL URLWithString:MNQuery(provider)]]) {
      [self replyJob:job value:MNFailure(@"UNSUPPORTED",@"所选地图当前不可用，请返回后选择其他地图")];[self releaseJob:job];return;
    }
  } @catch (__unused NSException *error) {
    [self replyJob:job value:MNFailure(@"SYSTEM_ERROR",@"无法确认所选地图可用性")];[self releaseJob:job];return;
  }
  job.invoked=YES;
  @try {
    if([provider isEqual:@"apple"]) {
      CLLocationCoordinate2D point=CLLocationCoordinate2DMake([job.input[@"latitude"] doubleValue],[job.input[@"longitude"] doubleValue]);
      if([job.input[@"coordinateSystem"] isEqual:@"gcj02"])point=MNToWGS(point);
      MKMapItem *item=[[MKMapItem alloc]initWithPlacemark:[[MKPlacemark alloc]initWithCoordinate:point]];
      item.name=MNLabel(job.input);
      // 仅传终点与驾车模式：Apple地图自行取得起点和权限，不是展示 marker。
      [item openInMapsWithLaunchOptions:@{MKLaunchOptionsDirectionsModeKey:MKLaunchOptionsDirectionsModeDriving}
        fromScene:job.scene completionHandler:^(BOOL success){dispatch_async(dispatch_get_main_queue(),^{[self completed:job opened:success provider:@"apple" browser:NO];});}];
    } else {
      NSURL *url=MNRouteURL(provider,job.input);
      [UIApplication.sharedApplication openURL:url options:@{} completionHandler:^(BOOL success){
        dispatch_async(dispatch_get_main_queue(),^{[self completed:job opened:success provider:browser?@"amap":provider browser:browser];});
      }];
    }
  } @catch (__unused NSException *error) {[self completed:job opened:NO provider:browser?@"amap":provider browser:browser];}
}
- (UIViewController *)presenter {
  UIResponder *responder=self.viewport;
  while(responder && ![responder isKindOfClass:UIViewController.class])responder=responder.nextResponder;
  UIViewController *controller=(UIViewController *)responder;
  return controller.view.window==self.viewport.window?controller:nil;
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if(self.disposed){MNReply(reply,MNFailure(@"CANCELLED",@"导航宿主已销毁"));return;}
  if([action isEqual:@"cancelMapNavigation"]) {
    if(!MNFields(args,@[@"requestId"])||!MNID(args[@"requestId"])){MNReply(reply,MNFailure(@"INVALID_ARGUMENT",@"导航请求标识无效"));return;}
    MNJob *job=self.current;
    if(job && [job.input[@"requestId"] isEqual:args[@"requestId"]])[self cancelJob:job code:@"CANCELLED" message:@"已取消地图导航"];
    MNReply(reply,@{@"data":NSNull.null});return;
  }
  if(![action isEqual:@"navigateToLocation"] || !MNInput(args)){MNReply(reply,MNFailure(@"INVALID_ARGUMENT",@"导航目的地参数无效"));return;}
  if(!MizarSceneIsActive(self.viewport)){MNReply(reply,MNFailure(@"CANCELLED",@"导航需要来源页面处于前台"));return;}
  if(MNPhysical){MNReply(reply,MNFailure(@"RESOURCE_EXHAUSTED",@"已有地图导航选择或派发尚未结束"));return;}
  // canOpenURL 的 false 也可能来自缺少查询声明；配置未知时不可冒充“均未安装”。
  id declarations=[NSBundle.mainBundle objectForInfoDictionaryKey:@"LSApplicationQueriesSchemes"];
  if(![declarations isKindOfClass:NSArray.class] || ![declarations containsObject:@"maps"]
    || ![declarations containsObject:@"baidumap"] || ![declarations containsObject:@"iosamap"]) {
    MNReply(reply,MNFailure(@"UNSUPPORTED",@"基座缺少地图应用查询配置，请更新基座"));return;
  }
  UIViewController *presenter=[self presenter];
  if(!presenter || presenter.presentedViewController){MNReply(reply,MNFailure(@"RESOURCE_EXHAUSTED",@"当前页面正在显示其他原生界面"));return;}
  NSMutableArray *available=[NSMutableArray new];
  @try {
    for(NSString *provider in @[@"apple",@"baidu",@"amap"])
      if([UIApplication.sharedApplication canOpenURL:[NSURL URLWithString:MNQuery(provider)]])[available addObject:provider];
  } @catch (__unused NSException *error) {
    MNReply(reply,MNFailure(@"SYSTEM_ERROR",@"无法确认地图应用可用性，请稍后重试"));return;
  }
  MNJob *job=[MNJob new];job.owner=self;job.input=[args copy];job.reply=reply;job.scene=MizarSceneForView(self.viewport);
  self.current=job;MNPhysical=job;__weak MNJob *weakJob=job;
  job.timer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue]/1000 repeats:NO block:^(__unused NSTimer *timer) {
    MNJob *pending=weakJob;if(pending)[pending.owner cancelJob:pending code:@"TIMEOUT" message:@"地图导航操作超时"];
  }];
  [NSRunLoop.mainRunLoop addTimer:job.timer forMode:NSRunLoopCommonModes];
  if(available.count<=1){[self launch:job provider:available.firstObject?:@"browser"];return;}
  MNChooser *chooser=[MNChooser new];chooser.providers=available;chooser.heading=args[@"title"];
  chooser.destination=[NSString stringWithFormat:@"前往 %@",MNLabel(args)];
  chooser.sheetWidth=CGRectGetWidth(presenter.view.bounds);job.chooser=chooser;
  chooser.modalPresentationStyle=UIModalPresentationPageSheet;
  if(@available(iOS 16.0,*)) {
    __weak MNChooser *weakChooser=chooser;
    chooser.sheetPresentationController.detents=@[[UISheetPresentationControllerDetent customDetentWithIdentifier:@"mizar-map-content"
      resolver:^CGFloat(id<UISheetPresentationControllerDetentResolutionContext> context) {
        MNChooser *controller=weakChooser;
        return MIN(context.maximumDetentValue,controller?[controller contentHeightForTraits:context.containerTraitCollection]:448);
      }]];
  } else {
    // iOS 15 沿用系统安全 detent；内容本身可滚动，不截断候选或取消入口。
    chooser.sheetPresentationController.detents=@[UISheetPresentationControllerDetent.mediumDetent,UISheetPresentationControllerDetent.largeDetent];
  }
  chooser.sheetPresentationController.preferredCornerRadius=28;
  chooser.sheetPresentationController.prefersScrollingExpandsWhenScrolledToEdge=NO;
  chooser.sheetPresentationController.prefersGrabberVisible=YES;
  chooser.choose=^(NSString *provider) {
    MNJob *pending=weakJob;if(!pending || pending.choiceMade || pending.terminal)return;
    pending.choiceMade=YES;pending.selected=provider;
    if(provider)[pending.owner closeChooser:pending];
    else[pending.owner cancelJob:pending code:@"CANCELLED" message:@"已取消地图导航"];
  };
  chooser.closed=^{MNJob *pending=weakJob;if(pending)[pending.owner chooserClosed:pending];};
  chooser.appeared=^{
    MNJob *pending=weakJob;
    if(pending && (pending.terminal || pending.choiceMade))[pending.owner closeChooser:pending];
  };
  job.presenting=YES;
  @try {[presenter presentViewController:chooser animated:YES completion:^{
    if(self.current!=job)return;job.presenting=NO;
    if(job.terminal||job.choiceMade)[self closeChooser:job];
  }];} @catch (__unused NSException *failure) {
    job.presenting=NO;[self replyJob:job value:MNFailure(@"SYSTEM_ERROR",@"无法显示地图选择器")];[self releaseJob:job];
  }
}
- (void)background {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self background];});return;}
  MNJob *job=self.current;if(job && !job.invoked)[self cancelJob:job code:@"CANCELLED" message:@"来源页面已进入后台"];
}
- (void)dispose {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}
  self.disposed=YES;MNJob *job=self.current;if(job)[self cancelJob:job code:@"CANCELLED" message:@"导航宿主已销毁"];
}
@end
