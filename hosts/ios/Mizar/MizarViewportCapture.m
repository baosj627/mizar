#import "MizarViewportCapture.h"
#import "MizarManagedFileWriter.h"
#import <ImageIO/ImageIO.h>
#include <math.h>
static BOOL ViewportBusy=NO;
static id ViewportUnknownOwner;
static NSDictionary *ViewportFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Viewport capture could not complete."}};}
@implementation MizarViewportPixels
- (instancetype)initWithImage:(CGImageRef)image width:(double)width height:(double)height{if((self=[super init])){_image=image?CGImageRetain(image):NULL;_viewportWidth=width;_viewportHeight=height;}return self;}
- (void)dealloc{if(_image)CGImageRelease(_image);}
@end
@interface MizarViewportTask:NSObject
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,copy) void (^reply)(NSDictionary *);
@property(nonatomic,strong) MizarViewportPixels *pixels;
@property(nonatomic,strong) MizarManagedFileWriter *writer;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,copy) NSString *ownedID;
@property(atomic,assign) BOOL cancelled;
@property(nonatomic,assign) BOOL settled;
@end
@implementation MizarViewportTask @end
typedef struct {__unsafe_unretained NSMutableData *data;__unsafe_unretained MizarViewportTask *task;BOOL exceeded,cancelled;} ViewportWriter;
static size_t ViewportPNGWrite(void *raw,const void *bytes,size_t count){ViewportWriter *writer=raw;if(writer->task.cancelled){writer->cancelled=YES;return 0;}if(count>2097152-writer->data.length){writer->exceeded=YES;return 0;}[writer->data appendBytes:bytes length:count];return count;}
@interface MizarViewportCapture()
@property(nonatomic,strong) id<MizarViewportSource> source;
@property(nonatomic,weak) id<MizarImageFiles> files;
@property(nonatomic,copy) BOOL (^retire)(NSString *);
@property(nonatomic,strong) MizarViewportTask *task;
@property(atomic,assign) BOOL disposed;
@end
@implementation MizarViewportCapture
+ (NSArray<NSString *> *)operations{return @[@"captureViewport",@"cancelViewportCapture"];}
+ (BOOL)handles:(NSString *)action{return [[self operations] containsObject:action];}
- (instancetype)initWithSource:(id<MizarViewportSource>)source files:(id<MizarImageFiles>)files retire:(BOOL (^)(NSString *))retire{if((self=[super init])){self.source=source;self.files=files;self.retire=retire;}return self;}
- (void)settle:(MizarViewportTask *)task result:(NSDictionary *)result{if(task.settled)return;task.settled=YES;void(^reply)(NSDictionary *)=task.reply;task.reply=nil;@try{if(reply)reply(result);}@catch(__unused NSException *failure){/* A retired callback cannot retain or resurrect an owner. */}}
- (void)cancel:(MizarViewportTask *)task code:(NSString *)code{task.cancelled=YES;[self settle:task result:ViewportFailure(code)];}
- (void)finish:(MizarViewportTask *)task image:(NSDictionary *)image error:(NSString *)code uncertain:(BOOL)uncertain{
  [task.timer invalidate];task.timer=nil;
  if(!code&&(self.disposed||task.cancelled||![self.source current:task.pixels]))code=@"CANCELLED";
  if(code&&image){@try{if(!self.retire||!self.retire(image[@"id"]))uncertain=YES;}@catch(__unused NSException *failure){uncertain=YES;}}
  if(uncertain){ViewportUnknownOwner=self;[self cancel:task code:@"MEDIA_ERROR"];return;}
  NSDictionary *result=nil;
  if(!code){double width=task.pixels.viewportWidth,height=task.pixels.viewportHeight;result=@{@"data":@{@"image":image,@"viewport":@{@"width":@(width),@"height":@(height)},@"scaleX":@([image[@"width"] doubleValue]/width),@"scaleY":@([image[@"height"] doubleValue]/height),@"source":@"ios-view-hierarchy",@"scope":@"framework-viewport",@"nativeSurfaces":@"not-guaranteed"}};}
  task.pixels=nil;task.writer=nil;if(self.task==task)self.task=nil;ViewportBusy=NO;[self settle:task result:code?ViewportFailure(code):result];
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if(![args isKindOfClass:NSDictionary.class]){reply(ViewportFailure(@"INVALID_ARGUMENT"));return;}
  BOOL cancel=[action isEqual:@"cancelViewportCapture"];NSString *identifier=args[@"requestId"];
  if(![self.class handles:action]||![args isKindOfClass:NSDictionary.class]||args.count!=(cancel?1:2)||![identifier isKindOfClass:NSString.class]||!identifier.length||identifier.length>128||[identifier rangeOfString:@"^[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location==NSNotFound||(!cancel&&(!args[@"timeout"]||CFGetTypeID((__bridge CFTypeRef)args[@"timeout"])==CFBooleanGetTypeID()||![args[@"timeout"] isKindOfClass:NSNumber.class]))){reply(ViewportFailure(@"INVALID_ARGUMENT"));return;}
  if(cancel){if([self.task.identifier isEqual:identifier])[self cancel:self.task code:@"CANCELLED"];reply(@{@"data":NSNull.null});return;}
  double timeout=[args[@"timeout"] doubleValue];if(!isfinite(timeout)||timeout<1||timeout>30000||floor(timeout)!=timeout||![[NSSet setWithArray:args.allKeys] isEqual:[NSSet setWithArray:@[@"requestId",@"timeout"]]]){reply(ViewportFailure(@"INVALID_ARGUMENT"));return;}
  if(self.disposed||!self.source.active){reply(ViewportFailure(@"CANCELLED"));return;}if(ViewportBusy||self.task){reply(ViewportFailure(@"RESOURCE_EXHAUSTED"));return;}ViewportBusy=YES;
  MizarViewportTask *task=[MizarViewportTask new];task.identifier=identifier;task.reply=reply;self.task=task;NSString *code=nil;
  @try{task.pixels=[self.source capture:&code];}@catch(__unused NSException *failure){code=@"MEDIA_ERROR";}
  size_t width=task.pixels.image?CGImageGetWidth(task.pixels.image):0,height=task.pixels.image?CGImageGetHeight(task.pixels.image):0;
  if(!code&&(!task.pixels||!width||!height||!isfinite(task.pixels.viewportWidth)||!isfinite(task.pixels.viewportHeight)||task.pixels.viewportWidth<=0||task.pixels.viewportHeight<=0))code=@"MEDIA_ERROR";
  if(!code&&(width>8192||height>8192||width*height>24000000||CGImageGetBytesPerRow(task.pixels.image)*height>200ULL*1024*1024))code=@"RESOURCE_EXHAUSTED";
  if(code){[self finish:task image:nil error:code uncertain:NO];return;}
  __weak typeof(self) weak=self;__weak MizarViewportTask *weakTask=task;
  task.timer=[NSTimer scheduledTimerWithTimeInterval:timeout/1000.0 repeats:NO block:^(__unused NSTimer *timer){MizarViewportCapture *owner=weak;MizarViewportTask *current=weakTask;if(owner&&current)[owner cancel:current code:@"TIMEOUT"];}];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
    NSMutableData *data=[NSMutableData new];ViewportWriter buffer={data,task,NO,NO};CGDataConsumerCallbacks callbacks={ViewportPNGWrite,NULL};CGDataConsumerRef consumer=CGDataConsumerCreate(&buffer,&callbacks);CGImageDestinationRef destination=consumer?CGImageDestinationCreateWithDataConsumer(consumer,CFSTR("public.png"),1,NULL):NULL;BOOL encoded=NO;
    @try{if(destination&&!task.cancelled&&!self.disposed){CGImageDestinationAddImage(destination,task.pixels.image,NULL);encoded=CGImageDestinationFinalize(destination);}}@catch(__unused NSException *failure){}@finally{if(destination)CFRelease(destination);if(consumer)CGDataConsumerRelease(consumer);}
    NSString *error=task.cancelled||self.disposed?@"CANCELLED":buffer.exceeded?@"RESOURCE_EXHAUSTED":!encoded||!data.length?@"MEDIA_ERROR":nil;
    dispatch_async(dispatch_get_main_queue(),^{
      if(error||task.cancelled||self.disposed||![self.source current:task.pixels]){[self finish:task image:nil error:error?:@"CANCELLED" uncertain:NO];return;}
      id<MizarImageFiles> files=self.files;
      task.writer=[[MizarManagedFileWriter alloc]initWithFiles:files commit:^BOOL(NSString *resource,NSURL *url){return [files imageRegisterFile:resource url:url];} discard:^BOOL(NSString *resource,NSURL *url){[files imageDiscardFile:resource url:url];MizarViewportCapture *owner=weak;return owner&&owner.retire?owner.retire(resource):NO;} active:^BOOL{MizarViewportCapture *owner=weak;MizarViewportTask *current=weakTask;return owner&&current&&!owner.disposed&&!current.cancelled;}];
      [task.writer invoke:@{@"data":[data base64EncodedStringWithOptions:0],@"encoding":@"base64"} reply:^(NSDictionary *receipt){NSDictionary *image=receipt[@"data"];NSString *failure=receipt[@"error"][@"code"];if(!failure&&[image isKindOfClass:NSDictionary.class]){NSMutableDictionary *result=[image mutableCopy];result[@"type"]=@"image";result[@"mimeType"]=@"image/png";result[@"width"]=@(width);result[@"height"]=@(height);task.ownedID=result[@"id"];[self finish:task image:result error:nil uncertain:NO];}else [self finish:task image:nil error:failure?:@"MEDIA_ERROR" uncertain:[failure isEqual:@"MEDIA_ERROR"]];}];
    });
  });
}
- (void)dispose{self.disposed=YES;if(self.task)[self cancel:self.task code:@"CANCELLED"];}
- (void)background{if(self.task)[self cancel:self.task code:@"CANCELLED"];}
@end
