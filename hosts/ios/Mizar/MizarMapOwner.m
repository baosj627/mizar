#import "MizarMapOwner.h"
#import "MizarSceneLifecycle.h"
#import <CoreLocation/CoreLocation.h>
#import <WebKit/WebKit.h>
#include <math.h>
// Sealed-resource and document/request checks adapted from MizarLocalMapPolicy
// and the original local map WKWebView container (Copyright 2026 Mizar).
// No provider.json, Key, account headers, business URL or native HTTP proxy copied.
static NSString *const MapEntry=@"mizar-map://picker/index.html";
static NSDictionary *MapFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Local map operation could not complete."}};}
static BOOL MapID(id value,NSUInteger max){return [value isKindOfClass:NSString.class]&&[value length]>0&&[value length]<=max&&[value rangeOfString:@"\\A[A-Za-z0-9_.:-]+\\z" options:NSRegularExpressionSearch].location!=NSNotFound;}
static BOOL MapNumber(id value,double max){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&fabs([value doubleValue])<=max;}
static BOOL MapFields(NSDictionary *value,NSArray *allowed){if(![value isKindOfClass:NSDictionary.class])return NO;for(id key in value)if(![allowed containsObject:key])return NO;return YES;}
static NSString *MapResource(NSURL *URL){NSURLComponents *parts=[NSURLComponents componentsWithURL:URL resolvingAgainstBaseURL:NO];if(![parts.scheme isEqual:@"mizar-map"]||![parts.host isEqual:@"picker"]||parts.user||parts.password||parts.port||parts.query||parts.fragment)return nil;NSDictionary *files=@{@"/index.html":@"index.html",@"/picker.js":@"picker.js",@"/picker.css":@"picker.css",@"/core.js":@"core.js",@"/tianditu.js":@"tianditu.js",@"/context.js":@"context.js",@"/leaflet/leaflet.js":@"leaflet/leaflet.js",@"/leaflet/leaflet.css":@"leaflet/leaflet.css",@"/leaflet/LICENSE.txt":@"leaflet/LICENSE.txt"};return files[parts.percentEncodedPath];}
// WKContentRuleList 不支持正则分支（|）；一条无效规则会导致整个地图窗口在加载前退出。
// 路径末尾分别匹配完整 URL 和查询串，不能用前缀匹配放宽天地图的资源边界。
static NSArray<NSDictionary *> *MapContentRules(void) {
  NSMutableArray<NSDictionary *> *rules = [NSMutableArray arrayWithObject:
    @{@"trigger": @{@"url-filter": @".*"}, @"action": @{@"type": @"block"}}];
  void (^allow)(NSString *) = ^(NSString *filter) {
    [rules addObject:@{@"trigger": @{@"url-filter": filter}, @"action": @{@"type": @"ignore-previous-rules"}}];
  };
  allow(@"^mizar-map://picker/");
  allow(@"^data:image/");
  for (NSString *layer in @[@"vec", @"cva"]) {
    allow([NSString stringWithFormat:@"^https://t[0-7]\\.tianditu\\.gov\\.cn/%@_c/wmts\\?", layer]);
  }
  void (^allowAPI)(NSString *) = ^(NSString *path) {
    NSString *filter = [@"^https://api\\.tianditu\\.gov\\.cn/" stringByAppendingString:path];
    allow([filter stringByAppendingString:@"$"]);
    allow([filter stringByAppendingString:@"\\?"]);
  };
  for (NSString *path in @[@"api", @"qv", @"apiserver/ajaxproxy", @"v4\\.0/components\\.js",
                           @"v4\\.0/service\\.js", @"v4\\.0/military\\.js"]) {
    allowAPI(path);
  }
  for (NSString *directory in @[@"css", @"image"]) {
    for (NSString *extension in @[@"css", @"png", @"jpg", @"gif", @"svg"]) {
      allowAPI([NSString stringWithFormat:@"v4\\.0/%@/[A-Za-z0-9_./-]+\\.%@", directory, extension]);
    }
  }
  return rules;
}
static NSDictionary *MapDocumentConfig(NSDictionary *config) {
  NSMutableDictionary *init = [config mutableCopy];
  init[@"navigationSupported"] = @NO;
  if ([config[@"mode"] isEqual:@"choose"]) {
    // 打开地图只读授权状态，未授权时仍可手动选点，不再次触发系统授权。
    CLAuthorizationStatus status = [CLLocationManager new].authorizationStatus;
    BOOL authorized = status == kCLAuthorizationStatusAuthorizedWhenInUse ||
                      status == kCLAuthorizationStatusAuthorizedAlways;
    init[@"locateOnOpen"] = authorized ? @YES : @NO;
  }
  return init;
}
@class MizarMapController;
static __weak MizarMapController *MapPhysicalOwner;
@interface MizarMapController:UIViewController<WKScriptMessageHandler,WKURLSchemeHandler,WKNavigationDelegate>
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) NSDictionary *config;
@property(nonatomic,copy) NSString *document;
@property(nonatomic,copy) NSString *locationID;
@property(nonatomic,copy) NSString *locationQuery;
@property(nonatomic,copy) MizarMapLocationPort location;
@property(nonatomic,copy) void (^completion)(NSDictionary *result);
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic) BOOL retired,started;
@property(nonatomic) BOOL presenting;
@property(nonatomic,strong) NSDictionary *pendingResult;
@property(nonatomic,copy) void (^mapEmit)(NSDictionary *event);
@property(nonatomic,copy) void (^commandReply)(NSDictionary *result);
@property(nonatomic,copy) NSString *commandID,*commandOperation;
@property(nonatomic,strong) NSTimer *commandTimer;
@property(nonatomic,strong) NSMutableArray *closeReplies;
@property(nonatomic) BOOL contextReady;
@property(nonatomic) NSUInteger contextSequence,contextRevision;
@property(nonatomic,strong) NSDictionary *pendingContextReady;
- (BOOL)contextMessage:(NSDictionary *)message;
- (void)contextCommand:(NSDictionary *)input reply:(void (^)(NSDictionary *result))reply;
- (void)contextClose:(void (^)(NSDictionary *result))reply;
- (void)contextRetired:(NSDictionary *)result;
- (void)finish:(NSDictionary *)result;
@end
@interface MizarMapOwner ()
@property(nonatomic,weak) UIView *viewport;
@property(nonatomic,copy) MizarMapLocationPort location;
@property(nonatomic,strong) MizarMapController *current;
@property(nonatomic) BOOL disposed;
@property(nonatomic,copy) void (^mapEmit)(NSDictionary *event);
@end
@implementation MizarMapController
- (void)viewDidLoad{
  [super viewDidLoad];self.view.backgroundColor=UIColor.whiteColor;self.document=@"";self.locationID=@"";if(!self.closeReplies)self.closeReplies=[NSMutableArray new];
  WKWebViewConfiguration *config=[WKWebViewConfiguration new];config.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;config.preferences.javaScriptCanOpenWindowsAutomatically=NO;[config setURLSchemeHandler:self forURLScheme:@"mizar-map"];[config.userContentController addScriptMessageHandler:self name:@"MizarLocationPicker"];
  self.web=[[WKWebView alloc]initWithFrame:CGRectZero configuration:config];self.web.translatesAutoresizingMaskIntoConstraints=NO;self.web.navigationDelegate=self;[self.view addSubview:self.web];UILayoutGuide *safe=self.view.safeAreaLayoutGuide;[NSLayoutConstraint activateConstraints:@[[self.web.topAnchor constraintEqualToAnchor:safe.topAnchor],[self.web.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],[self.web.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],[self.web.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]]];
  NSArray *rules = MapContentRules();
  NSData *JSON=[NSJSONSerialization dataWithJSONObject:rules options:0 error:NULL];__weak typeof(self) weak=self;
  [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:@"mizar-sealed-map-v1" encodedContentRuleList:[[NSString alloc]initWithData:JSON encoding:NSUTF8StringEncoding] completionHandler:^(WKContentRuleList *list,NSError *error){dispatch_async(dispatch_get_main_queue(),^{MizarMapController *owner=weak;if(!owner||owner.retired)return;if(!list||error){[owner finish:MapFailure(@"UNSUPPORTED")];return;}[owner.web.configuration.userContentController addContentRuleList:list];[owner.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:MapEntry]]];});}];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:nil];
}
- (void)background:(NSNotification *)note{if(MizarSceneNotificationOwnsView(note,self.view))[self finish:MapFailure(@"CANCELLED")];}
- (void)webView:(WKWebView *)web startURLSchemeTask:(id<WKURLSchemeTask>)task{(void)web;NSString *relative=MapResource(task.request.URL);NSURL *root=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"MizarResources/local-map" isDirectory:YES];NSURL *file=relative?[root URLByAppendingPathComponent:relative]:nil;NSDictionary *attributes=file?[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:NULL]:nil;NSData *data=file&&[attributes[NSFileSize]unsignedLongLongValue]<=2097152?[NSData dataWithContentsOfURL:file options:0 error:NULL]:nil;if(!data||self.retired){[task didFailWithError:[NSError errorWithDomain:@"MizarMap" code:1 userInfo:nil]];return;}NSString *mime=[relative hasSuffix:@".js"]?@"application/javascript":[relative hasSuffix:@".css"]?@"text/css":[relative hasSuffix:@".html"]?@"text/html":@"text/plain";[task didReceiveResponse:[[NSURLResponse alloc]initWithURL:task.request.URL MIMEType:mime expectedContentLength:data.length textEncodingName:@"UTF-8"]];[task didReceiveData:data];[task didFinish];}
- (void)webView:(WKWebView *)web stopURLSchemeTask:(id<WKURLSchemeTask>)task{(void)web;(void)task;}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision{(void)web;BOOL entry=[action.request.URL.absoluteString isEqual:MapEntry]&&action.targetFrame.isMainFrame&&!self.started;decision(entry?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);if(!entry&&action.targetFrame.isMainFrame)[self finish:MapFailure(@"CANCELLED")];}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation{(void)web;(void)navigation;if(self.started){[self finish:MapFailure(@"CANCELLED")];return;}self.started=YES;}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
  [self webView:web didFailNavigation:navigation withError:error];
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
  if (web != self.web) return;
  BOOL cancelled = [error.domain isEqual:NSURLErrorDomain] && error.code == NSURLErrorCancelled;
  [self finish:MapFailure(cancelled ? @"CANCELLED" : @"SYSTEM_ERROR")];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web{(void)web;[self finish:MapFailure(@"SYSTEM_ERROR")];}
- (void)send:(NSString *)name value:(NSDictionary *)value{if(self.retired||![self.web.URL.absoluteString isEqual:MapEntry])return;NSData *json=[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingWithoutEscapingSlashes error:NULL];if(!json)return;NSString *script=[NSString stringWithFormat:@"window.%@&&window.%@(%@)",name,name,[[NSString alloc]initWithData:json encoding:NSUTF8StringEncoding]];[self.web evaluateJavaScript:script completionHandler:nil];}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)script{(void)controller;if(self.retired||self.pendingResult||!script.frameInfo.isMainFrame||![script.frameInfo.request.URL.absoluteString isEqual:MapEntry]||![self.web.URL.absoluteString isEqual:MapEntry]||![script.body isKindOfClass:NSString.class]||[script.body length]>([self.config[@"mode"]isEqual:@"context"]?65536:16384))return;NSData *bytes=[script.body dataUsingEncoding:NSUTF8StringEncoding];NSDictionary *message=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL];if(![message isKindOfClass:NSDictionary.class]||!MapID(message[@"documentId"],160))return;NSString *doc=message[@"documentId"],*type=message[@"type"],*request=self.config[@"requestId"];
  if ([type isEqual:@"map-ready"]) {
    if (self.document.length) return;
    self.document = doc;
    [self send:@"__mizarLocalMapInit" value:MapDocumentConfig(self.config)];
    return;
  }
  if(![self.document isEqual:doc]||![message[@"requestId"]isEqual:request])return;
  if([self.config[@"mode"]isEqual:@"context"]&&[self contextMessage:message])return;
  if([type isEqual:@"cancel"]){[self finish:[self.config[@"mode"]isEqual:@"open"]?@{@"data":@{@"opened":@YES}}:MapFailure(@"CANCELLED")];return;}
  if([type isEqual:@"locate"]){NSString *query=message[@"queryId"];if(!MapID(query,80)||self.locationID.length)return;self.locationID=[@"map-gps-" stringByAppendingString:NSUUID.UUID.UUIDString];self.locationQuery=query;NSString *identifier=self.locationID;__weak typeof(self) weak=self;self.location(@"getLocation",@{@"requestId":identifier,@"accuracy":@"high",@"timeout":@12000},^(NSDictionary *result){MizarMapController *owner=weak;if(!owner||owner.retired||![owner.locationID isEqual:identifier]||![owner.document isEqual:doc])return;owner.locationID=@"";owner.locationQuery=@"";NSMutableDictionary *reply=[@{@"documentId":doc,@"requestId":request,@"queryId":query,@"ok":(result[@"error"]==nil?@YES:@NO)}mutableCopy];if(!result[@"error"])reply[@"data"]=result[@"data"];[owner send:@"__mizarMapLocationReply" value:reply];});return;}
  if([type isEqual:@"location-cancel"]){if([self.locationQuery isEqual:message[@"queryId"]])[self cancelLocation];return;}
  NSDictionary *selected=message[@"payload"];if([type isEqual:@"success"]&&[self.config[@"mode"]isEqual:@"choose"]&&[selected isKindOfClass:NSDictionary.class]&&MapNumber(selected[@"latitude"],90)&&MapNumber(selected[@"longitude"],180)&&[selected[@"coordinateSystem"]isEqual:@"WGS84"]&&[selected[@"projection"]isEqual:@"EPSG:4326"]&&[selected[@"provider"]isEqual:@"tianditu"]){NSString *name=selected[@"name"],*address=selected[@"address"];if(![name isKindOfClass:NSString.class]||![address isKindOfClass:NSString.class]||name.length>1000||address.length>1000)return;[self finish:@{@"data":@{@"latitude":selected[@"latitude"],@"longitude":selected[@"longitude"],@"name":name,@"address":address,@"coordinateSystem":@"wgs84",@"provider":@"tianditu"}}];}
}
- (BOOL)contextMessage:(NSDictionary *)message{
  NSString *type=message[@"type"];if(![type isKindOfClass:NSString.class]||![type hasPrefix:@"map-context-"])return NO;
  if([type isEqual:@"map-context-ready"]&&!self.contextReady){NSDictionary *payload=message[@"payload"];if(![payload isKindOfClass:NSDictionary.class]||![payload[@"capabilities"]isKindOfClass:NSDictionary.class]||![payload[@"view"]isKindOfClass:NSDictionary.class]){[self finish:MapFailure(@"SYSTEM_ERROR")];return YES;}if(self.presenting){self.pendingContextReady=message;return YES;}self.contextReady=YES;[self.timer invalidate];self.timer=nil;if(self.completion)self.completion(@{@"data":@{@"requestId":self.config[@"requestId"],@"documentId":self.document,@"capabilities":payload[@"capabilities"],@"view":payload[@"view"]}});return YES;}
  if(!self.contextReady)return YES;
  if([type isEqual:@"map-context-reply"]&&self.commandReply&&[self.commandID isEqual:message[@"commandId"]]&&[self.commandOperation isEqual:message[@"operation"]]){void(^reply)(NSDictionary *)=self.commandReply;self.commandReply=nil;[self.commandTimer invalidate];self.commandTimer=nil;if(message[@"ok"]==(__bridge id)kCFBooleanTrue&&message[@"result"])reply(@{@"data":@{@"requestId":self.config[@"requestId"],@"documentId":self.document,@"commandId":self.commandID,@"operation":self.commandOperation,@"result":message[@"result"]}});else{NSString *code=message[@"errorCode"];reply(MapFailure([@[@"INVALID_ARGUMENT",@"UNSUPPORTED",@"TIMEOUT",@"CANCELLED",@"RESOURCE_EXHAUSTED"]containsObject:code]?code:@"SYSTEM_ERROR"));}return YES;}
  if([type isEqual:@"map-context-event"]&&MapNumber(message[@"sequence"],9007199254740991)&&[message[@"sequence"]doubleValue]>self.contextSequence&&floor([message[@"sequence"]doubleValue])==[message[@"sequence"]doubleValue]){NSDictionary *payload=message[@"payload"];if(![payload isKindOfClass:NSDictionary.class]||![@[@"ready",@"viewchange",@"overlaychange",@"click",@"closed",@"error"]containsObject:payload[@"type"]])return YES;self.contextSequence=[message[@"sequence"]unsignedIntegerValue];if(MapNumber(payload[@"revision"],9007199254740991))self.contextRevision=[payload[@"revision"]unsignedIntegerValue];NSMutableDictionary *event=[payload mutableCopy];event[@"requestId"]=self.config[@"requestId"];event[@"documentId"]=self.document;event[@"sequence"]=@(self.contextSequence);@try{if(self.mapEmit)self.mapEmit(event);}@catch(__unused NSException *ignored){}}
  return YES;
}
- (void)contextCommand:(NSDictionary *)input reply:(void (^)(NSDictionary *))reply{
  if(!MapFields(input,@[@"requestId",@"documentId",@"commandId",@"operation",@"payload"])||input.count!=5||!MapID(input[@"requestId"],160)||!MapID(input[@"documentId"],160)||!MapID(input[@"commandId"],160)||![@[@"getCenter",@"getRegion",@"getScale",@"getView",@"setView",@"fitBounds",@"getOverlays",@"setMarkers",@"setPolylines",@"setPolygons"]containsObject:input[@"operation"]]||[NSJSONSerialization dataWithJSONObject:input options:0 error:NULL].length>65536){reply(MapFailure(@"INVALID_ARGUMENT"));return;}
  if(self.retired||self.pendingResult||!self.contextReady||![self.config[@"requestId"]isEqual:input[@"requestId"]]||![self.document isEqual:input[@"documentId"]]){reply(MapFailure(@"CANCELLED"));return;}if(self.commandReply){reply(MapFailure(@"RESOURCE_EXHAUSTED"));return;}
  self.commandID=input[@"commandId"];self.commandOperation=input[@"operation"];self.commandReply=reply;__weak typeof(self) weak=self;self.commandTimer=[NSTimer scheduledTimerWithTimeInterval:8 repeats:NO block:^(__unused NSTimer *timer){[weak finish:MapFailure(@"TIMEOUT")];}];[self send:@"__mizarMapContextCommand" value:input];
}
- (void)contextClose:(void (^)(NSDictionary *))reply{if(self.closeReplies.count>=16){reply(MapFailure(@"RESOURCE_EXHAUSTED"));return;}if(!self.closeReplies)self.closeReplies=[NSMutableArray new];[self.closeReplies addObject:[reply copy]];[self finish:MapFailure(@"CANCELLED")];}
- (void)contextRetired:(NSDictionary *)result{[self.commandTimer invalidate];self.commandTimer=nil;void(^command)(NSDictionary *)=self.commandReply;self.commandReply=nil;if(command)command(result[@"error"]?result:MapFailure(@"CANCELLED"));if(self.contextReady&&self.mapEmit){@try{self.mapEmit(@{@"requestId":self.config[@"requestId"],@"documentId":self.document,@"sequence":@(++self.contextSequence),@"type":@"closed",@"view":NSNull.null,@"point":NSNull.null,@"overlayId":NSNull.null,@"revision":@(self.contextRevision),@"timestamp":@((NSUInteger)(NSDate.date.timeIntervalSince1970*1000)),@"errorCode":NSNull.null});}@catch(__unused NSException *ignored){}}for(void(^reply)(NSDictionary *) in self.closeReplies)reply(@{@"data":@{@"closed":@YES}});[self.closeReplies removeAllObjects];self.mapEmit=nil;}
- (void)cancelLocation{NSString *identifier=self.locationID;self.locationID=@"";self.locationQuery=@"";if(identifier.length)self.location(@"cancelLocationRequest",@{@"requestId":identifier},^(__unused NSDictionary *reply){});}
- (void)finish:(NSDictionary *)result{if(self.retired)return;if(self.presenting){if(!self.pendingResult)self.pendingResult=result;return;}self.retired=YES;[self cancelLocation];[self.timer invalidate];self.timer=nil;[NSNotificationCenter.defaultCenter removeObserver:self];[self.web stopLoading];self.web.navigationDelegate=nil;[self.web.configuration.userContentController removeScriptMessageHandlerForName:@"MizarLocationPicker"];[self.web.configuration.userContentController removeAllContentRuleLists];[self.web removeFromSuperview];self.web=nil;void(^complete)(void)=^{if(MapPhysicalOwner==self)MapPhysicalOwner=nil;void(^reply)(NSDictionary *)=self.completion;self.completion=nil;[self contextRetired:result];self.config=nil;self.location=nil;if(reply)reply(result);};if(self.presentingViewController)[self dismissViewControllerAnimated:NO completion:complete];else complete();}
@end
@implementation MizarMapOwner
+ (NSArray<NSString *> *)operations{return @[@"chooseLocation",@"openLocation",@"cancelMap",@"createMapContext",@"mapContextCommand",@"closeMapContext"];}
- (instancetype)initWithViewport:(UIView *)viewport location:(MizarMapLocationPort)location{if((self=[super init])){self.viewport=viewport;self.location=location;}return self;}
- (instancetype)initWithViewport:(UIView *)viewport location:(MizarMapLocationPort)location emit:(void (^)(NSDictionary *))emit{if((self=[self initWithViewport:viewport location:location]))self.mapEmit=emit;return self;}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply{
  if(self.disposed&&![action isEqual:@"closeMapContext"]){reply(MapFailure(@"CANCELLED"));return;}
  if([action isEqual:@"mapContextCommand"]){if(!self.current||![self.current.config[@"mode"]isEqual:@"context"]){reply(MapFailure(@"CANCELLED"));return;}[self.current contextCommand:args reply:reply];return;}
  if([action isEqual:@"closeMapContext"]){if(!MapFields(args,@[@"requestId",@"documentId"])||!MapID(args[@"requestId"],160)||(args[@"documentId"]&&!MapID(args[@"documentId"],160))){reply(MapFailure(@"INVALID_ARGUMENT"));return;}if([self.current.config[@"requestId"]isEqual:args[@"requestId"]]){if(![self.current.config[@"mode"]isEqual:@"context"]||(args[@"documentId"]&&![self.current.document isEqual:args[@"documentId"]])){reply(MapFailure(@"CANCELLED"));return;}[self.current contextClose:reply];}else reply(@{@"data":@{@"closed":@YES}});return;}
  if([action isEqual:@"cancelMap"]){if(!MapFields(args,@[@"requestId"])||args.count!=1||!MapID(args[@"requestId"],160)){reply(MapFailure(@"INVALID_ARGUMENT"));return;}if([self.current.config[@"requestId"]isEqual:args[@"requestId"]])[self.current finish:MapFailure(@"CANCELLED")];reply(@{@"data":NSNull.null});return;}
  NSString *mode=[action isEqual:@"chooseLocation"]?@"choose":[action isEqual:@"openLocation"]?@"open":[action isEqual:@"createMapContext"]?@"context":@"";
  BOOL valid=MapFields(args,@[@"requestId",@"mode",@"key",@"provider",@"coordinateSystem",@"inputCoordinateSystem",@"projection",@"version",@"sdkUrl",@"vectorTileUrl",@"labelTileUrl",@"latitude",@"longitude",@"name",@"address",@"title",@"timeout",@"zoom"])&&mode.length&&[args[@"mode"]isEqual:mode]&&MapID(args[@"requestId"],160)&&MapID(args[@"key"],256)&&[args[@"provider"]isEqual:@"tianditu"]&&[args[@"coordinateSystem"]isEqual:@"WGS84"]&&[args[@"inputCoordinateSystem"]isEqual:@"wgs84"]&&[args[@"projection"]isEqual:@"EPSG:4326"]&&[args[@"version"]isEqual:@1]&&[args[@"sdkUrl"]isEqual:@"https://api.tianditu.gov.cn/api"]&&[args[@"vectorTileUrl"]isEqual:@"https://t0.tianditu.gov.cn/vec_c/wmts"]&&[args[@"labelTileUrl"]isEqual:@"https://t0.tianditu.gov.cn/cva_c/wmts"]&&MapNumber(args[@"timeout"],600000)&&[args[@"timeout"]doubleValue]>=1&&floor([args[@"timeout"]doubleValue])==[args[@"timeout"]doubleValue];
  if((![mode isEqual:@"choose"]||args[@"latitude"]||args[@"longitude"])&&(!MapNumber(args[@"latitude"],90)||!MapNumber(args[@"longitude"],180)))valid=NO;for(NSString *field in @[@"name",@"address",@"title"])if(![args[field]isKindOfClass:NSString.class]||[args[field]length]>([field isEqual:@"title"]?80:1000))valid=NO;
  if([mode isEqual:@"context"]){if(!MapNumber(args[@"zoom"],17)||[args[@"zoom"]doubleValue]<0)valid=NO;if(!self.mapEmit){reply(MapFailure(@"UNSUPPORTED"));return;}}else if(args[@"zoom"])valid=NO;
  if(!valid){reply(MapFailure(@"INVALID_ARGUMENT"));return;}if(MapPhysicalOwner){reply(MapFailure(@"RESOURCE_EXHAUSTED"));return;}
  UIResponder *responder=self.viewport;while(responder&&![responder isKindOfClass:UIViewController.class])responder=responder.nextResponder;UIViewController *presenter=(UIViewController *)responder;if(!presenter||presenter.presentedViewController||!MizarSceneIsForeground(self.viewport)){reply(MapFailure(@"RESOURCE_EXHAUSTED"));return;}
  MizarMapController *map=[MizarMapController new];map.config=[args copy];map.location=self.location;if([mode isEqual:@"context"])map.mapEmit=self.mapEmit;
  // 选点的「回到当前位置」通过原 Lynx 窗口检查前台归属；覆盖显示，不能移除来源视图。
  map.modalPresentationStyle = [mode isEqual:@"choose"] ? UIModalPresentationOverFullScreen : UIModalPresentationFullScreen;
  self.current=map;MapPhysicalOwner=map;__weak typeof(self) weak=self;map.completion=^(NSDictionary *result){MizarMapOwner *owner=weak;if(map.retired&&owner.current==map)owner.current=nil;reply(result);};map.timer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"]doubleValue]/1000 repeats:NO block:^(__unused NSTimer *timer){[map finish:MapFailure(@"TIMEOUT")];}];map.presenting=YES;[presenter presentViewController:map animated:NO completion:^{map.presenting=NO;NSDictionary *pending=map.pendingResult;map.pendingResult=nil;if(pending)[map finish:pending];else if(map.pendingContextReady){NSDictionary *ready=map.pendingContextReady;map.pendingContextReady=nil;[map contextMessage:ready];}}];
}
- (void)dispose{if(self.disposed)return;self.disposed=YES;[self.current finish:MapFailure(@"CANCELLED")];self.location=nil;}
@end
