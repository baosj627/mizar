#import "MizarClipboardImage.h"
#import <UIKit/UIKit.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>

static NSString *const CIOrigin=@"ios-pasteboard";
static NSDictionary *CIError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Clipboard image operation did not complete."}};}
static void CICallback(void(^reply)(NSDictionary *),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *ignored){}}
static BOOL CIInteger(id value,NSUInteger maximum){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=1&&[value unsignedLongLongValue]<=maximum;}
static BOOL CIIdentifier(id value){if(![value isKindOfClass:NSString.class]||[value length]<1||[value length]>256)return NO;return [value rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"] invertedSet]].location==NSNotFound;}
static NSString *CICode(NSDictionary *envelope){id error=envelope[@"error"];if(!error)return nil;if(![error isKindOfClass:NSDictionary.class]||![error[@"code"] isKindOfClass:NSString.class])return @"MEDIA_ERROR";return error[@"code"];}
@class MizarClipboardImage;
@interface CIJob:NSObject
@property(nonatomic,strong) MizarClipboardImage *owner;
@property(nonatomic,strong) id<MizarImageFiles> files;
@property(nonatomic,copy,nullable) void(^reply)(NSDictionary *);
@property(nonatomic,strong,nullable) NSTimer *timer;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(nonatomic,assign) NSUInteger maximum;
@property(nonatomic,assign) BOOL terminal,finished,pinned,borrowed;
@property(nonatomic,copy,nullable) NSString *raw,*normalized,*borrowedId;
@property(nonatomic,strong,nullable) NSURL *url;
@property(nonatomic,assign) dev_t device;
@property(nonatomic,assign) ino_t inode;
@property(nonatomic,assign) off_t size;
@end
@implementation CIJob @end
@interface MizarClipboardImage()
@property(nonatomic,weak) id<MizarImageFiles> files;
@property(nonatomic,strong) MizarManagedFileWriter *writer;
@property(nonatomic,strong) MizarImageProcessor *images;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,copy) BOOL(^retire)(NSString *);
@property(nonatomic,assign) BOOL disposed;
@end
@implementation MizarClipboardImage
+ (NSMutableSet<CIJob *> *)jobs{static NSMutableSet<CIJob *> *jobs;static dispatch_once_t once;dispatch_once(&once,^{jobs=[NSMutableSet new];});return jobs;}
+ (BOOL)handles:(NSString *)action{return [@[@"getClipboardTypes",@"getClipboardImage",@"setClipboardImage"] containsObject:action];}
- (instancetype)initWithFiles:(id<MizarImageFiles>)files writer:(MizarManagedFileWriter *)writer images:(MizarImageProcessor *)images foreground:(BOOL(^)(void))foreground retire:(BOOL(^)(NSString *))retire{if((self=[super init])){self.files=files;self.writer=writer;self.images=images;self.foreground=foreground;self.retire=retire;}return self;}
- (NSString *)issue:(CIJob *)job{if(self.disposed||!self.foreground||!self.foreground()||job.terminal)return @"CANCELLED";if(job&&NSProcessInfo.processInfo.systemUptime>=job.deadline)return @"TIMEOUT";return nil;}
- (void)cancel:(CIJob *)job code:(NSString *)code{if(job.terminal)return;job.terminal=YES;[job.timer invalidate];job.timer=nil;void(^reply)(NSDictionary *)=job.reply;job.reply=nil;CICallback(reply,CIError(code));}
- (BOOL)retireId:(NSString *)identifier{if(!identifier)return YES;@try{return self.retire&&self.retire(identifier);}@catch(__unused NSException *ignored){return NO;}}
- (void)finish:(CIJob *)job value:(NSDictionary *)value code:(NSString *)code{
  if(job.finished)return;job.finished=YES;[job.timer invalidate];job.timer=nil;
  if(job.borrowed&&!job.pinned){@try{[self.files imageReleaseFile:job.borrowedId];job.borrowed=NO;}@catch(__unused NSException *ignored){job.pinned=YES;code=@"MEDIA_ERROR";}}
  if(![self retireId:job.raw]){job.pinned=YES;code=@"MEDIA_ERROR";}
  NSString *issue=[self issue:job];if(!code)code=issue;BOOL handoff=!code&&[value[@"image"] isKindOfClass:NSDictionary.class];
  if(!handoff&&![self retireId:job.normalized]){job.pinned=YES;code=@"MEDIA_ERROR";}
  if(!job.pinned)[MizarClipboardImage.jobs removeObject:job];
  if(job.terminal)return;job.terminal=YES;void(^reply)(NSDictionary *)=job.reply;job.reply=nil;CICallback(reply,code?CIError(code):@{@"data":value});
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  __block CIJob *job=nil;
  @try{
    NSString *issue=[self issue:nil];if(issue){CICallback(reply,CIError(issue));return;}
    if(![args isKindOfClass:NSDictionary.class]){CICallback(reply,CIError(@"INVALID_ARGUMENT"));return;}
    UIPasteboard *board=UIPasteboard.generalPasteboard;
    if([action isEqual:@"getClipboardTypes"]){if(args.count){CICallback(reply,CIError(@"INVALID_ARGUMENT"));return;}NSMutableArray *types=[NSMutableArray new];if(board.hasStrings)[types addObject:@"text"];if([board containsPasteboardTypes:@[@"public.html"]])[types addObject:@"html"];if(board.hasImages)[types addObject:@"image"];if(board.hasURLs)[types addObject:@"uri"];if(!types.count&&board.pasteboardTypes.count)[types addObject:@"other"];issue=[self issue:nil];CICallback(reply,issue?CIError(issue):@{@"data":@{@"types":types,@"source":CIOrigin,@"metadataOnly":@YES}});return;}
    if(![MizarClipboardImage handles:action]){CICallback(reply,CIError(@"UNSUPPORTED"));return;}
    BOOL write=[action isEqual:@"setClipboardImage"];NSArray *allowed=write?@[@"fileId"]:@[@"maxBytes",@"timeout"];for(NSString *key in args)if(![allowed containsObject:key]){CICallback(reply,CIError(@"INVALID_ARGUMENT"));return;}
    if(write&&(args.count!=1||!CIIdentifier(args[@"fileId"]))){CICallback(reply,CIError(@"INVALID_ARGUMENT"));return;}
    if((args[@"maxBytes"]&&!CIInteger(args[@"maxBytes"],2097152))||(args[@"timeout"]&&!CIInteger(args[@"timeout"],120000))){CICallback(reply,CIError(@"INVALID_ARGUMENT"));return;}
    if(MizarClipboardImage.jobs.count>=4){CICallback(reply,CIError(@"RESOURCE_EXHAUSTED"));return;}
    job=[CIJob new];job.owner=self;job.files=self.files;job.reply=reply;job.maximum=args[@"maxBytes"]?[args[@"maxBytes"] unsignedIntegerValue]:2097152;NSUInteger timeout=args[@"timeout"]?[args[@"timeout"] unsignedIntegerValue]:120000;job.deadline=NSProcessInfo.processInfo.systemUptime+(double)timeout/1000;[MizarClipboardImage.jobs addObject:job];__weak CIJob *weakJob=job;job.timer=[NSTimer scheduledTimerWithTimeInterval:(double)timeout/1000 repeats:NO block:^(__unused NSTimer *timer){CIJob *pending=weakJob;if(pending)[self cancel:pending code:@"TIMEOUT"];}];
    if(write){[self normalize:job source:args[@"fileId"] write:YES];return;}
    if(!board.hasImages){[self finish:job value:@{@"image":NSNull.null,@"source":CIOrigin} code:nil];return;}
    NSString *type=[board containsPasteboardTypes:@[@"public.png"]]?@"public.png":[board containsPasteboardTypes:@[@"public.jpeg"]]?@"public.jpeg":nil;
    if(!type){[self finish:job value:nil code:@"UNSUPPORTED"];return;}
    // Only this explicit call loads content (iOS 16+ may prompt). Never use
    // board.image merely to inspect its type or to bypass the existing codec.
    NSData *bytes=[board dataForPasteboardType:type];issue=[self issue:job];
    if(issue||![bytes isKindOfClass:NSData.class]||bytes.length<8||bytes.length>job.maximum){[self finish:job value:nil code:issue?:(!bytes?@"SYSTEM_ERROR":bytes.length>job.maximum?@"RESOURCE_EXHAUSTED":@"MEDIA_ERROR")];return;}
    [self.writer invoke:@{@"data":[bytes base64EncodedStringWithOptions:0],@"encoding":@"base64"} reply:^(NSDictionary *envelope){@try{if(![envelope isKindOfClass:NSDictionary.class]){[self finish:job value:nil code:@"MEDIA_ERROR"];return;}NSDictionary *raw=envelope[@"data"];NSString *identifier=[raw isKindOfClass:NSDictionary.class]?raw[@"id"]:nil;if(CIIdentifier(identifier))job.raw=identifier;NSString *code=CICode(envelope);if(code||!job.raw){[self finish:job value:nil code:code?:@"MEDIA_ERROR"];return;}[self normalize:job source:job.raw write:NO];}@catch(__unused NSException *failure){[self finish:job value:nil code:@"MEDIA_ERROR"];}}];
  }@catch(__unused NSException *failure){if(job)[self finish:job value:nil code:@"MEDIA_ERROR"];else CICallback(reply,CIError(@"MEDIA_ERROR"));}
}
- (void)normalize:(CIJob *)job source:(NSString *)source write:(BOOL)write{
  NSString *issue=[self issue:job];if(issue){[self finish:job value:nil code:issue];return;}
  NSUInteger timeout=MAX((NSUInteger)1,(NSUInteger)((job.deadline-NSProcessInfo.processInfo.systemUptime)*1000));
  @try{[self.images invoke:@"compressImage" args:@{@"requestId":NSUUID.UUID.UUIDString,@"fileId":source,@"format":@"png",@"timeout":@(timeout)} reply:^(NSDictionary *envelope){@try{
    if(![envelope isKindOfClass:NSDictionary.class]){[self finish:job value:nil code:@"MEDIA_ERROR"];return;}NSDictionary *image=envelope[@"data"];NSString *code=CICode(envelope);
    if([image isKindOfClass:NSDictionary.class]&&CIIdentifier(image[@"id"])&&![image[@"id"] isEqual:source])job.normalized=image[@"id"];
    if(!code&&(!job.normalized||![image[@"path"] isKindOfClass:NSString.class]||![image[@"path"] length]||[image[@"path"] length]>8192||![image[@"type"] isEqual:@"image"]||![image[@"mimeType"] isEqual:@"image/png"]||!CIInteger(image[@"size"],job.maximum)||!CIInteger(image[@"width"],8192)||!CIInteger(image[@"height"],8192)||[image[@"width"] unsignedLongLongValue]*[image[@"height"] unsignedLongLongValue]>24000000))code=@"MEDIA_ERROR";
    if(!code)code=[self issue:job];if(code){[self finish:job value:nil code:code];return;}
    if(!write){[self finish:job value:@{@"image":image,@"source":CIOrigin} code:nil];return;}
    [self publish:job expected:[image[@"size"] unsignedIntegerValue]];
  }@catch(__unused NSException *failure){[self finish:job value:nil code:@"MEDIA_ERROR"];}}];}@catch(__unused NSException *failure){[self finish:job value:nil code:@"MEDIA_ERROR"];}
}
- (void)publish:(CIJob *)job expected:(NSUInteger)expected{
  job.url=[self.files imageAcquireFile:job.normalized];if(!job.url.isFileURL){[self finish:job value:nil code:@"MEDIA_ERROR"];return;}job.borrowed=YES;job.borrowedId=job.normalized;struct stat before;
  if(lstat(job.url.fileSystemRepresentation,&before)!=0||!S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size!=(off_t)expected){[self finish:job value:nil code:@"MEDIA_ERROR"];return;}job.device=before.st_dev;job.inode=before.st_ino;job.size=before.st_size;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{NSMutableData *bytes=nil;NSString *code=nil;int fd=open(job.url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat actual;
    if(fd<0||fstat(fd,&actual)!=0||!S_ISREG(actual.st_mode)||actual.st_nlink!=1||actual.st_dev!=job.device||actual.st_ino!=job.inode||actual.st_size!=job.size)code=@"MEDIA_ERROR";
    if(!code){bytes=[NSMutableData dataWithLength:(NSUInteger)actual.st_size];NSUInteger offset=0;while(offset<bytes.length){ssize_t count=read(fd,(uint8_t *)bytes.mutableBytes+offset,MIN((NSUInteger)65536,bytes.length-offset));if(count<0&&errno==EINTR)continue;if(count<=0){code=@"MEDIA_ERROR";break;}offset+=(NSUInteger)count;}struct stat after;if(!code&&(fstat(fd,&after)!=0||after.st_size!=actual.st_size||after.st_ino!=actual.st_ino))code=@"MEDIA_ERROR";}
    if(fd>=0&&close(fd)!=0){job.pinned=YES;code=@"MEDIA_ERROR";} // one close attempt; no blind retry after EINTR
    dispatch_async(dispatch_get_main_queue(),^{NSString *final=code?:[self issue:job];@try{if(!final){[UIPasteboard.generalPasteboard setData:bytes forPasteboardType:@"public.png"];final=[self issue:job];}}@catch(__unused NSException *failure){final=@"MEDIA_ERROR";}@finally{if(bytes.length)memset(bytes.mutableBytes,0,bytes.length);}
      [self finish:job value:@{@"written":@YES,@"source":CIOrigin} code:final];
    });
  });
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;for(CIJob *job in MizarClipboardImage.jobs.allObjects)if(job.owner==self)[self cancel:job code:@"CANCELLED"];}
@end
