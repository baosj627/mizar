#import "MizarWebViewOwner.h"
#import "MizarWebViewPolicy.h"
#import "MizarWebViewRetirement.h"
#import "MizarSceneLifecycle.h"
#import "MizarEditorAssets.h"
#import <WebKit/WebKit.h>
#import <Security/Security.h>
static NSDictionary *Failure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned packaged WebView did not complete."}};}
@class MizarPackagedWebController;
// Unknown cleanup/dismissal must retain the exact controller and physical slot.
static MizarPackagedWebController *Physical;
@interface MizarEditorSchemeTask:NSObject
@property(nonatomic,strong)MizarEditorAssetReader *reader;
@property(atomic,assign)BOOL stopped;
@end
@implementation MizarEditorSchemeTask @end
@interface MizarPackagedWebController:UIViewController<WKScriptMessageHandler,WKURLSchemeHandler,WKNavigationDelegate>{MizarWebViewRetirementState _cleanup;}
@property(nonatomic,copy)NSDictionary *input;
@property(nonatomic,strong)MizarWebViewPolicy *policy;
@property(nonatomic,strong)WKWebView *web;
@property(nonatomic,copy)NSString *nonce;
@property(nonatomic,copy)NSString *entry;
@property(nonatomic,copy)NSString *prefix;
@property(nonatomic,copy)NSString *document;
@property(nonatomic,copy)NSString *message;
@property(nonatomic,copy)void(^emit)(NSDictionary *);
@property(nonatomic,copy)void(^created)(NSDictionary *);
@property(nonatomic,copy)void(^postReply)(NSDictionary *);
@property(nonatomic,copy)void(^reloadReply)(NSDictionary *);
@property(nonatomic,copy)NSString *reloadPrevious;
@property(nonatomic,copy)NSString *reloadId;
@property(nonatomic,assign)NSUInteger reloadCount;
@property(nonatomic,strong)NSMutableSet<NSString *> *documents;
@property(nonatomic,strong)NSMutableSet<NSString *> *nonces;
@property(nonatomic,strong)NSMutableArray<void(^)(NSDictionary *)> *closes;
@property(nonatomic,strong)NSTimer *creationTimer;
@property(nonatomic,strong)NSTimer *postTimer;
@property(nonatomic,copy)NSDictionary *pendingReady;
@property(nonatomic,copy)NSString *closingCode;
@property(nonatomic,assign)BOOL presenting;
@property(nonatomic,assign)BOOL started;
@property(nonatomic,assign)BOOL initialized;
@property(nonatomic,assign)BOOL ready;
@property(atomic,assign)BOOL closing;
@property(atomic,assign)BOOL retired;
@property(nonatomic,assign)BOOL cleanupComplete;
@property(nonatomic,assign)BOOL dismissalStarted;
@property(nonatomic,assign)BOOL dismissalUnknown;
@property(nonatomic,assign)BOOL dismissed;
@property(nonatomic,assign)NSUInteger sequence;
@property(nonatomic,strong)MizarEditorAssets *editorAssets;
@property(nonatomic,strong)NSMapTable<id<WKURLSchemeTask>,MizarEditorSchemeTask *> *imageTasks;
@property(nonatomic,assign)BOOL imageStreamCleanupUnknown;
- (BOOL)isEntry:(NSURL *)URL;
- (void)finish:(NSString *)code;
- (void)closeFailed;
- (void)completeRetirement;
- (void)completeReady:(NSDictionary *)packet;
- (void)post:(NSDictionary *)input reply:(void(^)(NSDictionary *))reply;
- (void)reload:(NSDictionary *)input reply:(void(^)(NSDictionary *))reply;
@end
@interface MizarWebViewOwner()
@property(nonatomic,weak)UIView *viewport;
@property(nonatomic,copy)void(^emit)(NSDictionary *);
@property(nonatomic,strong)MizarPackagedWebController *current;
@property(nonatomic,assign)BOOL disposed;
@property(nonatomic,strong)MizarEditorAssets *editorAssets;
@end
@implementation MizarPackagedWebController
- (BOOL)isEntry:(NSURL *)URL{return [URL.absoluteString isEqual:self.entry]||[URL.absoluteString isEqual:[[self.entry componentsSeparatedByString:@"#"]firstObject]];}
- (void)viewDidLoad{[super viewDidLoad];self.view.backgroundColor=UIColor.systemBackgroundColor;if(self.closing||self.retired)return;if(!self.closes)self.closes=[NSMutableArray new];self.document=@"";self.message=@"";WKWebViewConfiguration *configuration=[WKWebViewConfiguration new];configuration.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;configuration.preferences.javaScriptCanOpenWindowsAutomatically=NO;[configuration setURLSchemeHandler:self forURLScheme:@"mizar-webview"];[configuration.userContentController addScriptMessageHandler:self name:@"MizarPackagedWebView"];self.web=[[WKWebView alloc]initWithFrame:CGRectZero configuration:configuration];self.web.navigationDelegate=self;self.web.translatesAutoresizingMaskIntoConstraints=NO;[self.view addSubview:self.web];UILayoutGuide *safe=self.view.safeAreaLayoutGuide;[NSLayoutConstraint activateConstraints:@[[self.web.topAnchor constraintEqualToAnchor:safe.topAnchor],[self.web.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],[self.web.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],[self.web.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]]];UIButton *close=[UIButton buttonWithType:UIButtonTypeClose];close.accessibilityLabel=@"关闭应用内页面";close.translatesAutoresizingMaskIntoConstraints=NO;[close addTarget:self action:@selector(closeButton) forControlEvents:UIControlEventTouchUpInside];[self.view addSubview:close];[NSLayoutConstraint activateConstraints:@[[close.topAnchor constraintEqualToAnchor:safe.topAnchor constant:6],[close.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor constant:-8],[close.widthAnchor constraintEqualToConstant:44],[close.heightAnchor constraintEqualToConstant:44]]];
  NSString *prefix=[@"^mizar-webview://document" stringByAppendingString:self.prefix];NSArray *rules=@[@{@"trigger":@{@"url-filter":@".*"},@"action":@{@"type":@"block"}},@{@"trigger":@{@"url-filter":prefix},@"action":@{@"type":@"ignore-previous-rules"}},@{@"trigger":@{@"url-filter":@"^data:image/"},@"action":@{@"type":@"ignore-previous-rules"}}];NSData *bytes=[NSJSONSerialization dataWithJSONObject:rules options:0 error:NULL];__weak typeof(self) weak=self;[WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:@"mizar-packaged-webview-v1" encodedContentRuleList:[[NSString alloc]initWithData:bytes encoding:NSUTF8StringEncoding] completionHandler:^(WKContentRuleList *list,NSError *error){dispatch_async(dispatch_get_main_queue(),^{MizarPackagedWebController *owner=weak;if(!owner||owner.closing||owner.retired)return;if(!list||error){[owner finish:@"UNSUPPORTED"];return;}[owner.web.configuration.userContentController addContentRuleList:list];[owner.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:owner.entry]]];});}];[NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:nil];
}
- (void)closeButton{[self finish:@"CANCELLED"];}
- (void)background:(NSNotification *)note{if(MizarSceneNotificationOwnsView(note,self.view))[self finish:@"CANCELLED"];}
- (void)webView:(WKWebView *)web startURLSchemeTask:(id<WKURLSchemeTask>)task{
  (void)web;NSString *imagePrefix=[@"mizar-webview://document" stringByAppendingFormat:@"%@_editor-image/",self.prefix],*url=task.request.URL.absoluteString;
  if(!self.closing&&!self.retired&&self.editorAssets&&[self.input[@"target"]isEqual:@"mizar-editor"]&&[task.request.HTTPMethod isEqual:@"GET"]&&[url hasPrefix:imagePrefix]){
    NSString *identifier=[url substringFromIndex:imagePrefix.length];if([identifier rangeOfString:@"\\Aeditor-asset-[a-f0-9]{32}\\z" options:NSRegularExpressionSearch].location==NSNotFound){[task didFailWithError:[NSError errorWithDomain:@"MizarEditorImage" code:1 userInfo:nil]];return;}
    MizarEditorAssetReader *reader=[self.editorAssets open:identifier request:self.input[@"requestId"]];if(!reader){[task didFailWithError:[NSError errorWithDomain:@"MizarEditorImage" code:2 userInfo:nil]];return;}
    if(!self.imageTasks)self.imageTasks=[NSMapTable strongToStrongObjectsMapTable];MizarEditorSchemeTask *job=[MizarEditorSchemeTask new];job.reader=reader;[self.imageTasks setObject:job forKey:task];
    @try{[task didReceiveResponse:[[NSURLResponse alloc]initWithURL:task.request.URL MIMEType:reader.mimeType expectedContentLength:reader.size textEncodingName:nil]];}@catch(__unused NSException *failure){job.stopped=YES;}
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{@autoreleasepool{uint8_t buffer[32768];NSInteger count=0;BOOL failed=NO;
      while(!job.stopped&&(count=[reader read:buffer maximum:sizeof(buffer)])>0){NSData *chunk=[NSData dataWithBytes:buffer length:(NSUInteger)count];dispatch_sync(dispatch_get_main_queue(),^{if(!job.stopped){@try{[task didReceiveData:chunk];}@catch(__unused NSException *failure){job.stopped=YES;}}});}
      if(count<0)failed=YES;memset(buffer,0,sizeof(buffer));BOOL streamClosed=[reader close];if(!streamClosed)failed=YES;dispatch_async(dispatch_get_main_queue(),^{if(streamClosed)[self.imageTasks removeObjectForKey:task];else{self.imageStreamCleanupUnknown=YES;[self closeFailed];}if(self.closing)[self completeRetirement];if(job.stopped)return;@try{if(failed)[task didFailWithError:[NSError errorWithDomain:@"MizarEditorImage" code:3 userInfo:nil]];else[task didFinish];}@catch(__unused NSException *failure){};});
    }});return;
  }
  NSString *relative=[self.policy resource:task.request.URL prefix:self.prefix resources:self.input[@"resources"]];NSURL *root=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"MizarResources/mizar-webview" isDirectory:YES],*file=relative?[root URLByAppendingPathComponent:relative]:nil;NSDictionary *attributes=file?[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:NULL]:nil;NSData *bytes=file&&[attributes[NSFileSize]unsignedLongLongValue]<=2097152?[NSData dataWithContentsOfURL:file options:0 error:NULL]:nil;if(self.closing||self.retired||!bytes||![self.policy verify:bytes path:relative]){[task didFailWithError:[NSError errorWithDomain:@"MizarPackagedWebView" code:1 userInfo:nil]];return;}NSString *mime=[relative hasSuffix:@".html"]?@"text/html":[relative hasSuffix:@".js"]?@"application/javascript":[relative hasSuffix:@".css"]?@"text/css":[relative hasSuffix:@".svg"]?@"image/svg+xml":[relative hasSuffix:@".png"]?@"image/png":[relative hasSuffix:@".jpg"]||[relative hasSuffix:@".jpeg"]?@"image/jpeg":[relative hasSuffix:@".webp"]?@"image/webp":@"text/plain";[task didReceiveResponse:[[NSURLResponse alloc]initWithURL:task.request.URL MIMEType:mime expectedContentLength:bytes.length textEncodingName:@"UTF-8"]];[task didReceiveData:bytes];[task didFinish];
}
- (void)webView:(WKWebView *)web stopURLSchemeTask:(id<WKURLSchemeTask>)task{(void)web;[self.imageTasks objectForKey:task].stopped=YES;}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void(^)(WKNavigationActionPolicy))decision{(void)web;BOOL allowed=action.targetFrame.isMainFrame&&[self isEntry:action.request.URL]&&!self.started;decision(allowed?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);if(!allowed)[self finish:@"CANCELLED"];}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation{(void)web;(void)navigation;if(self.started){[self finish:@"CANCELLED"];return;}self.started=YES;}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web{(void)web;[self finish:@"SYSTEM_ERROR"];}
- (void)send:(NSDictionary *)packet{if(self.closing||self.retired||![self isEntry:self.web.URL])return;NSDictionary *envelope=@{@"mizarPackagedWebView":@YES,@"nonce":self.nonce,@"message":packet};NSData *bytes=[NSJSONSerialization dataWithJSONObject:envelope options:NSJSONWritingWithoutEscapingSlashes error:NULL];if(!bytes||bytes.length>65536){[self finish:@"INVALID_ARGUMENT"];return;}NSString *script=[@"window.__mizarWebViewContextReceive&&window.__mizarWebViewContextReceive(" stringByAppendingFormat:@"%@)",[[NSString alloc]initWithData:bytes encoding:NSUTF8StringEncoding]];NSString *nonce=[self.nonce copy],*document=[self.document copy];__weak typeof(self) weak=self;[self.web evaluateJavaScript:script completionHandler:^(__unused id value,NSError *error){MizarPackagedWebController *owner=weak;if(error&&[owner.nonce isEqual:nonce]&&[owner.document isEqual:document])[owner finish:@"SYSTEM_ERROR"];}];}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)script{(void)controller;if(self.closing||self.retired||Physical!=self||!script.frameInfo.isMainFrame||![self isEntry:script.frameInfo.request.URL]||![self isEntry:self.web.URL]||![script.body isKindOfClass:NSString.class]||[script.body length]>65536)return;NSData *bytes=[script.body dataUsingEncoding:NSUTF8StringEncoding];if(bytes.length>65536)return;NSDictionary *envelope=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL];if(!MizarWebViewFields(envelope,@[@"mizarPackagedWebView",@"nonce",@"message"],3)||envelope[@"mizarPackagedWebView"]!=(__bridge id)kCFBooleanTrue||![self.nonce isEqual:envelope[@"nonce"]])return;NSDictionary *packet=envelope[@"message"];if(![packet isKindOfClass:NSDictionary.class]||!MizarWebViewID(packet[@"documentId"]))return;NSString *type=packet[@"type"];
  if([type isEqual:@"webview-ready"]){if(!MizarWebViewFields(packet,@[@"type",@"documentId"],2))return;if(self.document.length&&![self.document isEqual:packet[@"documentId"]]){[self finish:@"CANCELLED"];return;}if(self.initialized)return;self.document=packet[@"documentId"];self.initialized=YES;[self send:@{@"type":@"webview-init",@"requestId":self.input[@"requestId"],@"target":self.input[@"target"],@"documentId":self.document}];return;}
  if(![self.document isEqual:packet[@"documentId"]]||![self.input[@"requestId"]isEqual:packet[@"requestId"]])return;
  if([type isEqual:@"webview-initialized"]&&!self.ready){if(!self.initialized||!MizarWebViewFields(packet,@[@"type",@"requestId",@"target",@"documentId",@"timestamp"],5)||![self.input[@"target"]isEqual:packet[@"target"]]||!MizarWebViewInteger(packet[@"timestamp"],9007199254740991))return;if(self.presenting)self.pendingReady=packet;else[self completeReady:packet];return;}
  if(!self.ready)return;BOOL ack=[type isEqual:@"webview-ack"],nack=[type isEqual:@"webview-nack"];if((ack||nack)&&self.postReply&&[self.message isEqual:packet[@"messageId"]]&&MizarWebViewInteger(packet[@"timestamp"],9007199254740991)){if(!MizarWebViewFields(packet,@[@"type",@"requestId",@"documentId",@"messageId",@"timestamp",ack?@"received":@"errorCode"],6)||(ack?packet[@"received"]!=(__bridge id)kCFBooleanTrue:![@[@"INVALID_ARGUMENT",@"UNSUPPORTED",@"RESOURCE_EXHAUSTED"]containsObject:packet[@"errorCode"]]))return;void(^reply)(NSDictionary *)=self.postReply;self.postReply=nil;[self.postTimer invalidate];self.postTimer=nil;reply(ack?@{@"data":@{@"requestId":self.input[@"requestId"],@"documentId":self.document,@"messageId":self.message,@"received":@YES,@"timestamp":packet[@"timestamp"]}}:Failure(packet[@"errorCode"]));return;}
  NSString *channel=packet[@"channel"];if([type isEqual:@"webview-message"]&&MizarWebViewFields(packet,@[@"type",@"requestId",@"documentId",@"sequence",@"channel",@"data",@"timestamp"],7)&&MizarWebViewInteger(packet[@"sequence"],9007199254740991)&&[packet[@"sequence"]unsignedLongLongValue]>self.sequence&&MizarWebViewInteger(packet[@"timestamp"],9007199254740991)&&[channel isKindOfClass:NSString.class]&&[channel rangeOfString:@"\\A[A-Za-z][A-Za-z0-9_.:-]{0,63}\\z" options:NSRegularExpressionSearch].location!=NSNotFound&&MizarWebViewData(packet[@"data"])){self.sequence=[packet[@"sequence"]unsignedIntegerValue];@try{self.emit(@{@"requestId":self.input[@"requestId"],@"documentId":self.document,@"sequence":@(self.sequence),@"type":@"message",@"message":@{@"channel":channel,@"data":packet[@"data"]},@"timestamp":packet[@"timestamp"],@"errorCode":NSNull.null});}@catch(__unused NSException *ignored){}}
}
- (void)completeReady:(NSDictionary *)packet{if(self.closing||self.retired||self.presenting||self.ready)return;if([self.documents containsObject:self.document]||(self.reloadReply&&(!MizarSceneIsForeground(self.view)||[self.document isEqual:self.reloadPrevious]))){[self finish:@"CANCELLED"];return;}self.ready=YES;if(!self.documents)self.documents=[NSMutableSet new];[self.documents addObject:self.document];if(!self.reloadReply)self.nonces=[NSMutableSet new];[self.nonces addObject:self.nonce];[self.creationTimer invalidate];self.creationTimer=nil;NSMutableDictionary *result=[@{@"requestId":self.input[@"requestId"],@"target":self.input[@"target"],@"documentId":self.document,@"messaging":@YES,@"source":@"wkwebview",@"timestamp":packet[@"timestamp"]}mutableCopy];if(self.reloadReply){result[@"previousDocumentId"]=self.reloadPrevious;result[@"reloadId"]=self.reloadId;result[@"reloaded"]=@YES;void(^callback)(NSDictionary *)=self.reloadReply;self.reloadReply=nil;callback(@{@"data":result});}else if(self.created){void(^callback)(NSDictionary *)=self.created;self.created=nil;callback(@{@"data":result});}self.pendingReady=nil;}
- (void)post:(NSDictionary *)input reply:(void(^)(NSDictionary *))reply{NSString *channel=input[@"channel"];if(!MizarWebViewFields(input,@[@"requestId",@"documentId",@"messageId",@"channel",@"data"],5)||!MizarWebViewID(input[@"requestId"])||!MizarWebViewID(input[@"documentId"])||!MizarWebViewID(input[@"messageId"])||![channel isKindOfClass:NSString.class]||[channel rangeOfString:@"\\A[A-Za-z][A-Za-z0-9_.:-]{0,63}\\z" options:NSRegularExpressionSearch].location==NSNotFound||!MizarWebViewData(input[@"data"])||[NSJSONSerialization dataWithJSONObject:input options:0 error:NULL].length>65536){reply(Failure(@"INVALID_ARGUMENT"));return;}if(self.closing||self.retired||!self.ready||![self isEntry:self.web.URL]||![self.input[@"requestId"]isEqual:input[@"requestId"]]||![self.document isEqual:input[@"documentId"]]){reply(Failure(@"CANCELLED"));return;}if(self.postReply){reply(Failure(@"RESOURCE_EXHAUSTED"));return;}self.postReply=reply;self.message=input[@"messageId"];__weak typeof(self) weak=self;self.postTimer=[NSTimer scheduledTimerWithTimeInterval:8 repeats:NO block:^(__unused NSTimer *timer){[weak finish:@"TIMEOUT"];}];NSMutableDictionary *packet=[input mutableCopy];packet[@"type"]=@"webview-post";[self send:packet];}
- (void)reload:(NSDictionary *)input reply:(void(^)(NSDictionary *))reply{
  if(!MizarWebViewFields(input,@[@"requestId",@"documentId",@"reloadId",@"timeout"],4)||!MizarWebViewID(input[@"requestId"])||!MizarWebViewID(input[@"documentId"])||!MizarWebViewID(input[@"reloadId"])||!MizarWebViewInteger(input[@"timeout"],600000)||[input[@"timeout"]unsignedLongLongValue]<1){reply(Failure(@"INVALID_ARGUMENT"));return;}
  if([self.input[@"target"]isEqual:@"mizar-editor"]){reply(Failure(@"UNSUPPORTED"));return;}if(self.reloadReply||self.reloadCount>=32){reply(Failure(@"RESOURCE_EXHAUSTED"));return;}
  if(self.closing||self.retired||Physical!=self||!self.ready||self.presenting||![self isEntry:self.web.URL]||!MizarSceneIsForeground(self.view)||![self.input[@"requestId"]isEqual:input[@"requestId"]]||![self.document isEqual:input[@"documentId"]]){reply(Failure(@"CANCELLED"));return;}
  unsigned char bytes[16];if(SecRandomCopyBytes(kSecRandomDefault,sizeof(bytes),bytes)!=errSecSuccess){reply(Failure(@"UNSUPPORTED"));return;}NSMutableString *nonce=[NSMutableString new];for(NSUInteger n=0;n<sizeof(bytes);n++)[nonce appendFormat:@"%02x",bytes[n]];if([self.nonces containsObject:nonce]){reply(Failure(@"SYSTEM_ERROR"));return;}
  [self send:@{@"type":@"webview-retire",@"requestId":self.input[@"requestId"],@"documentId":self.document}];
  self.reloadReply=[reply copy];self.reloadPrevious=self.document;self.reloadId=input[@"reloadId"];self.reloadCount++;self.ready=NO;self.started=NO;self.initialized=NO;self.pendingReady=nil;self.document=@"";self.sequence=0;
  void(^oldPost)(NSDictionary *)=self.postReply;self.postReply=nil;self.message=@"";[self.postTimer invalidate];self.postTimer=nil;
  self.nonce=nonce;[self.nonces addObject:nonce];self.prefix=[NSString stringWithFormat:@"/r/%@/%@/",self.input[@"requestId"],self.reloadId];self.entry=[NSString stringWithFormat:@"mizar-webview://document%@%@#nonce=%@",self.prefix,self.input[@"entry"],nonce];
  @try{if(oldPost)oldPost(Failure(@"CANCELLED"));}@catch(__unused NSException *error){}
  __weak typeof(self) weak=self;self.creationTimer=[NSTimer scheduledTimerWithTimeInterval:[input[@"timeout"]doubleValue]/1000 repeats:NO block:^(__unused NSTimer *timer){[weak finish:@"TIMEOUT"];}];
  @try{[self.web stopLoading];[self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:self.entry]]];}@catch(__unused NSException *error){[self finish:@"SYSTEM_ERROR"];}
}
- (void)closeFailed{NSArray<void(^)(NSDictionary *)> *waiters=[self.closes copy];[self.closes removeAllObjects];for(void(^reply)(NSDictionary *)in waiters){@try{reply(Failure(@"SYSTEM_ERROR"));}@catch(__unused NSException *ignored){}}}
- (void)completeRetirement{
  if(self.retired||!self.cleanupComplete||!self.dismissed)return;
  if(self.imageStreamCleanupUnknown){[self closeFailed];return;}
  if(self.imageTasks.count)return; // Real worker/FD close, not logical stop.
  self.retired=YES;self.web=nil;[self.editorAssets unbind:self.input[@"requestId"]];
  void(^oldPost)(NSDictionary *)=self.postReply;
  void(^oldCreated)(NSDictionary *)=self.created;
  void(^oldReload)(NSDictionary *)=self.reloadReply;
  self.postReply=nil;self.created=nil;self.reloadReply=nil;
  NSArray<void(^)(NSDictionary *)> *waiters=[self.closes copy];[self.closes removeAllObjects];
  NSDictionary *event=self.ready?@{@"requestId":self.input[@"requestId"],@"documentId":self.document,@"sequence":@(++self.sequence),@"type":@"closed",@"message":NSNull.null,@"timestamp":@((NSUInteger)(NSDate.date.timeIntervalSince1970*1000)),@"errorCode":NSNull.null}:nil;
  void(^oldEmit)(NSDictionary *)=self.emit;
  self.input=nil;self.policy=nil;self.emit=nil;self.nonce=@"";
  if(Physical==self)Physical=nil;
  @try{if(event&&oldEmit)oldEmit(event);}@catch(__unused NSException *ignored){}
  @try{if(oldPost)oldPost(Failure(self.closingCode));}@catch(__unused NSException *ignored){}
  @try{if(oldCreated)oldCreated(Failure(self.closingCode));}@catch(__unused NSException *ignored){}
  @try{if(oldReload)oldReload(Failure(self.closingCode));}@catch(__unused NSException *ignored){}
  for(void(^reply)(NSDictionary *)in waiters){@try{reply(@{@"data":@{@"closed":@YES}});}@catch(__unused NSException *ignored){}}
}
- (void)finish:(NSString *)code{
  if(self.retired)return;
  if(!self.closing){self.closing=YES;for(MizarEditorSchemeTask *job in self.imageTasks.objectEnumerator)job.stopped=YES;self.closingCode=code;[self.creationTimer invalidate];self.creationTimer=nil;[self.postTimer invalidate];self.postTimer=nil;}
  if(self.presenting)return;
  if(!self.cleanupComplete){
    WKWebView *old=self.web;
    BOOL actual=MizarWebViewRetireStep(&_cleanup,0,^{[NSNotificationCenter.defaultCenter removeObserver:self];})
      &&MizarWebViewRetireStep(&_cleanup,1,^{[old stopLoading];})
      &&MizarWebViewRetireStep(&_cleanup,2,^{old.navigationDelegate=nil;})
      &&MizarWebViewRetireStep(&_cleanup,3,^{[old.configuration.userContentController removeScriptMessageHandlerForName:@"MizarPackagedWebView"];})
      &&MizarWebViewRetireStep(&_cleanup,4,^{[old.configuration.userContentController removeAllContentRuleLists];})
      &&MizarWebViewRetireStep(&_cleanup,5,^{[old removeFromSuperview];});
    if(!actual){[self closeFailed];return;}
    self.cleanupComplete=YES;
  }
  if(self.dismissed){[self completeRetirement];return;}
  if(self.dismissalStarted){if(self.dismissalUnknown)[self closeFailed];return;}
  self.dismissalStarted=YES;
  @try{[self dismissViewControllerAnimated:NO completion:^{self.dismissed=YES;self.dismissalUnknown=NO;[self completeRetirement];}];}
  @catch(__unused NSException *failure){self.dismissalUnknown=YES;[self closeFailed];}
}
@end
@implementation MizarWebViewOwner
+ (BOOL)editorAvailable { @try {
  NSURL *root=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"MizarResources/mizar-webview" isDirectory:YES];
  NSData *data=[NSData dataWithContentsOfURL:[root URLByAppendingPathComponent:@"manifest.json"] options:0 error:NULL];if(!data||data.length>65536)return NO;
  MizarWebViewPolicy *policy=[[MizarWebViewPolicy alloc]initWithData:data];if(!policy)return NO;
  NSArray *resources=@[@"editor.html",@"editor.css",@"editor.js",@"channel.js"];BOOL valid=NO;
  NSDictionary *definition=[policy declaration:@{@"requestId":@"editor-probe",@"target":@"mizar-editor",@"entry":@"editor.html",@"resources":resources,@"timeout":@1} valid:&valid];if(!valid||!definition)return NO;
  for(NSString *name in resources){NSURL *file=[root URLByAppendingPathComponent:name];NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:NULL];if(!attributes||[attributes[NSFileSize]unsignedLongLongValue]>2097152)return NO;NSData *bytes=[NSData dataWithContentsOfURL:file options:0 error:NULL];if(!bytes||![policy verify:bytes path:name])return NO;}return YES;
 } @catch(NSException *error){(void)error;return NO;} }
+ (NSArray<NSString *> *)operations{return @[@"createWebViewContext",@"webViewContextPostMessage",@"closeWebViewContext",@"reloadWebViewContext",@"prepareEditorImage",@"bindEditorImages",@"releaseEditorImages"];}
- (void)setEditorAssets:(MizarEditorAssets *)assets{if(_editorAssets&&_editorAssets!=assets)[NSException raise:NSInternalInconsistencyException format:@"Original editor pool cannot be replaced."];_editorAssets=assets;}
- (instancetype)initWithViewport:(UIView *)viewport emit:(void(^)(NSDictionary *))emit{if((self=[super init])){self.viewport=viewport;self.emit=emit;}return self;}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{if([@[@"prepareEditorImage",@"bindEditorImages",@"releaseEditorImages"]containsObject:action]){
    if(!self.editorAssets){reply(Failure(@"UNSUPPORTED"));return;}
    BOOL preparing=[action isEqual:@"prepareEditorImage"],binding=[action isEqual:@"bindEditorImages"];NSArray *keys=preparing?@[@"requestId",@"fileId"]:binding?@[@"requestId",@"assetIds"]:@[@"assetIds"];
    if(!MizarWebViewFields(args,keys,keys.count)){reply(Failure(@"INVALID_ARGUMENT"));return;}
    MizarPackagedWebController *owner=self.current;
    if((preparing||binding)&&(!MizarWebViewID(args[@"requestId"])||!owner||owner.closing||owner.retired||!owner.ready||Physical!=owner||![owner.input[@"target"]isEqual:@"mizar-editor"]||![owner.input[@"requestId"]isEqual:args[@"requestId"]]||![owner isEntry:owner.web.URL])){reply(Failure(@"CANCELLED"));return;}
    if(preparing){NSString *identifier=args[@"fileId"];if(![identifier isKindOfClass:NSString.class]||!identifier.length||identifier.length>256){reply(Failure(@"INVALID_ARGUMENT"));return;}__weak MizarPackagedWebController *exact=owner;[self.editorAssets prepare:identifier alive:^BOOL{MizarPackagedWebController *current=exact;return current&&!current.closing&&!current.retired;} reply:reply];return;}
    NSArray *ids=args[@"assetIds"];if(![ids isKindOfClass:NSArray.class]||ids.count>8){reply(Failure(@"INVALID_ARGUMENT"));return;}NSMutableSet *seen=[NSMutableSet new];for(id identifier in ids){if(![identifier isKindOfClass:NSString.class]||[identifier rangeOfString:@"\\Aeditor-asset-[a-f0-9]{32}\\z" options:NSRegularExpressionSearch].location==NSNotFound||[seen containsObject:identifier]){reply(Failure(@"INVALID_ARGUMENT"));return;}[seen addObject:identifier];}
    if(binding){NSString *code=nil;BOOL settled=[self.editorAssets bind:ids request:args[@"requestId"] error:&code];reply(settled?@{@"data":@{@"bound":@YES}}:Failure(code?:@"MEDIA_ERROR"));}
    else reply([self.editorAssets releaseAssets:ids]?@{@"data":@{@"released":@YES}}:Failure(@"RESOURCE_EXHAUSTED"));return;
  }
  if(self.disposed&&![action isEqual:@"closeWebViewContext"]){reply(Failure(@"CANCELLED"));return;}if([action isEqual:@"reloadWebViewContext"]){if(!self.current){reply(Failure(@"CANCELLED"));return;}[self.current reload:args reply:reply];return;}if([action isEqual:@"webViewContextPostMessage"]){if(!self.current){reply(Failure(@"CANCELLED"));return;}[self.current post:args reply:reply];return;}if([action isEqual:@"closeWebViewContext"]){if(!MizarWebViewFields(args,@[@"requestId",@"documentId"],0)||!MizarWebViewID(args[@"requestId"])||(args[@"documentId"]&&!MizarWebViewID(args[@"documentId"]))){reply(Failure(@"INVALID_ARGUMENT"));return;}MizarPackagedWebController *owner=self.current;if([owner.input[@"requestId"]isEqual:args[@"requestId"]]&&Physical==owner){if(args[@"documentId"]&&![args[@"documentId"]isEqual:owner.document]){reply(Failure(@"CANCELLED"));return;}if(!owner.closes)owner.closes=[NSMutableArray new];if(owner.closes.count>=16){reply(Failure(@"RESOURCE_EXHAUSTED"));return;}[owner.closes addObject:[reply copy]];[owner finish:@"CANCELLED"];}else reply(@{@"data":@{@"closed":@YES}});return;}
  if(![action isEqual:@"createWebViewContext"]){reply(Failure(@"INVALID_ARGUMENT"));return;}if(!self.emit){reply(Failure(@"UNSUPPORTED"));return;}NSURL *manifestURL=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"MizarResources/mizar-webview/manifest.json"];NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:manifestURL.path error:NULL];NSData *bytes=[attributes[NSFileSize]unsignedLongLongValue]<=65536?[NSData dataWithContentsOfURL:manifestURL options:0 error:NULL]:nil;MizarWebViewPolicy *policy=bytes?[[MizarWebViewPolicy alloc]initWithData:bytes]:nil;if(!policy){reply(Failure(@"NOT_INITIALIZED"));return;}BOOL valid=NO;NSDictionary *declared=[policy declaration:args valid:&valid];if(!valid){reply(Failure(@"INVALID_ARGUMENT"));return;}if(!declared){reply(Failure(@"NOT_INITIALIZED"));return;}if(Physical){reply(Failure(@"RESOURCE_EXHAUSTED"));return;}UIResponder *responder=self.viewport;while(responder&&![responder isKindOfClass:UIViewController.class])responder=responder.nextResponder;UIViewController *presenter=(UIViewController *)responder;if(!presenter||presenter.presentedViewController||!MizarSceneIsForeground(self.viewport)){reply(Failure(@"RESOURCE_EXHAUSTED"));return;}unsigned char random[16];if(SecRandomCopyBytes(kSecRandomDefault,sizeof(random),random)!=errSecSuccess){reply(Failure(@"UNSUPPORTED"));return;}NSMutableString *nonce=[NSMutableString new];for(NSUInteger n=0;n<sizeof(random);n++)[nonce appendFormat:@"%02x",random[n]];MizarPackagedWebController *owner=[MizarPackagedWebController new];owner.editorAssets=self.editorAssets;owner.input=[args copy];owner.policy=policy;owner.emit=self.emit;owner.nonce=nonce;owner.prefix=[NSString stringWithFormat:@"/r/%@/",args[@"requestId"]];owner.entry=[NSString stringWithFormat:@"mizar-webview://document%@%@#nonce=%@",owner.prefix,args[@"entry"],nonce];owner.modalPresentationStyle=UIModalPresentationFullScreen;owner.presenting=YES;self.current=owner;Physical=owner;__weak typeof(self) weak=self;owner.created=^(NSDictionary *result){MizarWebViewOwner *runtime=weak;if(owner.retired&&runtime.current==owner)runtime.current=nil;reply(result);};owner.creationTimer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"]doubleValue]/1000 repeats:NO block:^(__unused NSTimer *timer){[owner finish:@"TIMEOUT"];}];[presenter presentViewController:owner animated:NO completion:^{owner.presenting=NO;if(owner.closing)[owner finish:owner.closingCode];else if(owner.pendingReady)[owner completeReady:owner.pendingReady];}];
}
- (void)dispose{self.disposed=YES;[self.editorAssets dispose];[self.current finish:@"CANCELLED"];}
@end
