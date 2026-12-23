#import "MizarDocumentShare.h"
#import "MizarCaptureService.h"
#import <QuickLook/QuickLook.h>
#import <ImageIO/ImageIO.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
static NSDictionary *DSError(NSString *code){return @{ @"data":NSNull.null,@"error":@{@"code":code,@"message":@"System document/share operation did not complete."} };}
static BOOL DSKeys(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class])return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static BOOL DSText(id value,NSUInteger max,BOOL lines){if(![value isKindOfClass:NSString.class]||![value length]||[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>max)return NO;NSMutableCharacterSet *forbidden=[NSCharacterSet.controlCharacterSet mutableCopy];if(lines)[forbidden removeCharactersInString:@"\n\r\t"];return [value rangeOfCharacterFromSet:forbidden].location==NSNotFound;}
static BOOL DSTime(id value){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=1&&[value unsignedLongLongValue]<=600000;}
@class DSSession;
@interface MizarDocumentShare()
@property(nonatomic,strong) id<MizarImageFiles> files;
@property(nonatomic,copy) UIViewController *(^presenter)(void);
@property(nonatomic,copy) BOOL(^active)(void),(^foreground)(void);
@property(nonatomic,strong) DSSession *session;
@property(atomic,assign) BOOL disposed;
- (BOOL)alive;
- (void)present:(DSSession *)session items:(NSArray *)items;
@end
@interface DSSession:NSObject<QLPreviewControllerDataSource,QLPreviewControllerDelegate,UIAdaptivePresentationControllerDelegate>
@property(nonatomic,strong) MizarDocumentShare *owner;
@property(nonatomic,strong) id<MizarImageFiles> files;
@property(nonatomic,copy) NSString *action,*requestId,*fileId,*fileType,*snapshotId;
@property(nonatomic,strong) NSURL *source,*snapshotURL;
@property(nonatomic,strong) UIViewController *controller;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(atomic,assign) BOOL cancelled;
@property(nonatomic,assign) BOOL working,presenting,uiPending,closing,closed,registered;
- (void)ack:(NSDictionary *)data;
- (void)cancel:(NSString *)code;
- (void)close;
- (void)cleanup;
@end
@implementation DSSession
- (void)ack:(NSDictionary *)data{[self.timer invalidate];self.timer=nil;void(^reply)(NSDictionary *)=self.reply;self.reply=nil;if(reply)reply(@{@"data":data});}
- (void)cancel:(NSString *)code{self.cancelled=YES;[self.timer invalidate];self.timer=nil;void(^reply)(NSDictionary *)=self.reply;self.reply=nil;if(reply)reply(DSError(code));[self close];}
- (void)close{if(self.presenting||self.closing)return;if(self.controller.presentingViewController){self.closing=YES;[self.controller dismissViewControllerAnimated:NO completion:^{self.closing=NO;self.uiPending=NO;self.closed=YES;[self cleanup];}];}else{self.uiPending=NO;self.closed=YES;[self cleanup];}}
- (void)cleanup{if(self.working||self.presenting||self.closing||self.uiPending||!self.closed)return;if(self.source){[self.files imageReleaseFile:self.fileId];self.source=nil;}if(self.snapshotURL){[self.files imageDiscardFile:self.snapshotId url:self.snapshotURL];self.snapshotURL=nil;}[self.timer invalidate];self.timer=nil;[MizarCaptureService releasePicker:self];if(self.owner.session==self)self.owner.session=nil;self.controller=nil;self.files=nil;self.owner=nil;}
- (NSInteger)numberOfPreviewItemsInPreviewController:(QLPreviewController *)controller{return 1;}
- (id<QLPreviewItem>)previewController:(QLPreviewController *)controller previewItemAtIndex:(NSInteger)index{return self.snapshotURL;}
- (void)previewControllerDidDismiss:(QLPreviewController *)controller{self.uiPending=NO;self.closed=YES;[self cleanup];}
- (void)presentationControllerDidDismiss:(UIPresentationController *)controller{self.uiPending=NO;self.closed=YES;if(self.reply)[self cancel:@"CANCELLED"];else [self cleanup];}
@end
@implementation MizarDocumentShare
+ (BOOL)handles:(NSString *)action{return [@[@"openDocument",@"share",@"cancelDocumentShare"] containsObject:action];}
- (instancetype)initWithFiles:(id<MizarImageFiles>)files presenter:(UIViewController *(^)(void))presenter active:(BOOL(^)(void))active foreground:(BOOL(^)(void))foreground{if((self=[super init])){self.files=files;self.presenter=presenter;self.active=active;self.foreground=foreground;}return self;}
- (BOOL)alive{return !self.disposed&&self.active&&self.active();}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(![MizarDocumentShare handles:action]){reply(DSError(@"UNSUPPORTED"));return;}
  if(!self.alive){reply(DSError(@"CANCELLED"));return;}
  if([action isEqual:@"cancelDocumentShare"]){if(!DSKeys(args,@[@"requestId"])||args.count!=1||!DSText(args[@"requestId"],160,NO)){reply(DSError(@"INVALID_ARGUMENT"));return;}if([self.session.requestId isEqual:args[@"requestId"]])[self.session cancel:@"CANCELLED"];reply(@{@"data":NSNull.null});return;}
  BOOL document=[action isEqual:@"openDocument"];NSArray *allowed=document?@[@"requestId",@"timeout",@"fileId",@"fileType"]:@[@"requestId",@"timeout",@"text",@"url",@"title",@"imageFileId",@"fileId",@"fileType"];
  if(!DSKeys(args,allowed)||!DSText(args[@"requestId"],160,NO)||!DSTime(args[@"timeout"])){reply(DSError(@"INVALID_ARGUMENT"));return;}
  BOOL file=document||args[@"fileId"]!=nil; NSString *fileId=file?args[@"fileId"]:args[@"imageFileId"],*type=args[@"fileType"];
  if(!document&&((args[@"fileId"]&&args[@"imageFileId"])||(args[@"fileType"]&&!args[@"fileId"])||(args[@"fileId"]&&![@[@"pdf",@"text",@"doc",@"docx",@"xls",@"xlsx",@"ppt",@"pptx",@"zip",@"mp4",@"m4a"] containsObject:type]))){reply(DSError(@"INVALID_ARGUMENT"));return;}
  if(document&&(!DSText(fileId,256,NO)||![@[@"pdf",@"text",@"doc",@"docx",@"xls",@"xlsx",@"ppt",@"pptx"] containsObject:type])){reply(DSError(@"INVALID_ARGUMENT"));return;}
  if(!document){if((fileId&&!DSText(fileId,256,NO))||(args[@"text"]&&!DSText(args[@"text"],16384,YES))||(args[@"title"]&&!DSText(args[@"title"],255,NO))||(!fileId&&!args[@"text"]&&!args[@"url"])){reply(DSError(@"INVALID_ARGUMENT"));return;}if(args[@"url"]){NSURLComponents *url=DSText(args[@"url"],8192,NO)?[NSURLComponents componentsWithString:args[@"url"]]:nil;if(![url.scheme.lowercaseString isEqual:@"https"]||!url.host.length||url.user||url.password||[args[@"url"] containsString:@"\\"]){reply(DSError(@"INVALID_ARGUMENT"));return;}}}
  if(!self.foreground||!self.foreground()){reply(DSError(@"CANCELLED"));return;}UIViewController *presenter=self.presenter?self.presenter():nil;
  if(self.session||!presenter||presenter.presentedViewController||!presenter.view.window){reply(DSError(@"RESOURCE_EXHAUSTED"));return;}
  DSSession *session=[DSSession new];session.owner=self;session.files=self.files;session.action=action;session.requestId=args[@"requestId"];session.fileId=fileId;session.fileType=type;session.reply=reply;
  if(![MizarCaptureService acquirePicker:session]){reply(DSError(@"RESOURCE_EXHAUSTED"));return;}self.session=session;
  session.timer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue]/1000 repeats:NO block:^(__unused NSTimer *timer){[session cancel:@"TIMEOUT"];}];
  NSMutableArray *items=[NSMutableArray array];if(args[@"text"])[items addObject:args[@"text"]];if(args[@"url"])[items addObject:[NSURL URLWithString:args[@"url"]]];
  if(!fileId){[self present:session items:items];return;}
  session.source=[self.files imageAcquireFile:fileId];if(!session.source){[session cancel:@"INVALID_ARGUMENT"];return;}struct stat identity;if(lstat(session.source.fileSystemRepresentation,&identity)!=0||!S_ISREG(identity.st_mode)||identity.st_nlink!=1||identity.st_size<0){[session cancel:@"MEDIA_ERROR"];return;}if(identity.st_size>(file?52428800:2097152)||!file&&identity.st_size==0){[session cancel:@"RESOURCE_EXHAUSTED"];return;}
  if(file){session.snapshotId=NSUUID.UUID.UUIDString.lowercaseString;session.snapshotURL=[[self.files ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-document-%@.%@",session.snapshotId,[type isEqual:@"text"]?@"txt":type]];if(![self.files imageReserveFile:session.snapshotId maximum:(unsigned long long)identity.st_size]){[session cancel:@"RESOURCE_EXHAUSTED"];return;}}
  session.working=YES;dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{NSString *failure=nil;UIImage *image=nil;int input=-1,output=-1;
    @try{input=open(session.source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat opened;if(input<0||fstat(input,&opened)||opened.st_dev!=identity.st_dev||opened.st_ino!=identity.st_ino||opened.st_size!=identity.st_size)@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];
      if(file){output=open(session.snapshotURL.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(output<0)@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];unsigned char bytes[65536];ssize_t count;off_t total=0;while((count=read(input,bytes,sizeof(bytes)))>0){if(session.cancelled||count>identity.st_size-total)@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];ssize_t offset=0;while(offset<count){ssize_t written=write(output,bytes+offset,(size_t)(count-offset));if(written<=0)@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];offset+=written;}total+=count;}if(count<0||total!=identity.st_size||fsync(output))@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];}
      else{NSMutableData *data=[NSMutableData dataWithLength:(NSUInteger)identity.st_size];unsigned char *bytes=data.mutableBytes;NSUInteger offset=0;while(offset<data.length){ssize_t count=read(input,bytes+offset,data.length-offset);if(count<=0||session.cancelled)@throw [NSException exceptionWithName:@"image" reason:nil userInfo:nil];offset+=(NSUInteger)count;}CGImageSourceRef source=CGImageSourceCreateWithData((__bridge CFDataRef)data,NULL);if(!source)@throw [NSException exceptionWithName:@"image" reason:nil userInfo:nil];CFStringRef actual=CGImageSourceGetType(source);NSDictionary *properties=CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source,0,NULL));BOOL valid=actual&&(CFEqual(actual,CFSTR("public.png"))||CFEqual(actual,CFSTR("public.jpeg")));NSUInteger width=[properties[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue],height=[properties[(__bridge NSString *)kCGImagePropertyPixelHeight] unsignedIntegerValue];CFRelease(source);if(!valid||!width||!height||width>4096||height>4096||width*height>16777216)@throw [NSException exceptionWithName:@"image" reason:nil userInfo:nil];image=[UIImage imageWithData:data];if(!image)@throw [NSException exceptionWithName:@"image" reason:nil userInfo:nil];}
      struct stat end;if(fstat(input,&end)||end.st_size!=identity.st_size||end.st_dev!=identity.st_dev||end.st_ino!=identity.st_ino)@throw [NSException exceptionWithName:@"file" reason:nil userInfo:nil];
    }@catch(__unused NSException *error){failure=session.cancelled?@"CANCELLED":@"MEDIA_ERROR";}@finally{if(output>=0&&close(output)!=0)failure=@"MEDIA_ERROR";if(input>=0&&close(input)!=0)failure=@"MEDIA_ERROR";}
    dispatch_async(dispatch_get_main_queue(),^{session.working=NO;if(session.source){[session.files imageReleaseFile:session.fileId];session.source=nil;}if(session.cancelled||!self.alive){[session cancel:@"CANCELLED"];return;}if(failure){[session cancel:failure];return;}if(file){ // Image registration intentionally rejects zero-byte media. A real
      // empty document keeps its existing zero-byte reservation and private
      // snapshot until OS completion; cleanup discards that exact owned copy.
      if(identity.st_size>0&&![session.files imageRegisterFile:session.snapshotId url:session.snapshotURL]){[session cancel:@"MEDIA_ERROR"];return;}session.registered=identity.st_size>0;if(!document)[items addObject:session.snapshotURL];}else if(image)[items addObject:image];[self present:session items:items];});
  });
}
- (void)present:(DSSession *)session items:(NSArray *)items{
  if(session.cancelled||!self.alive||!self.foreground()){[session cancel:@"CANCELLED"];return;}UIViewController *presenter=self.presenter();if(!presenter||presenter.presentedViewController||!presenter.view.window){[session cancel:@"RESOURCE_EXHAUSTED"];return;}
  if([session.action isEqual:@"openDocument"]){if(![QLPreviewController canPreviewItem:session.snapshotURL]){[session cancel:@"UNSUPPORTED"];return;}QLPreviewController *preview=[QLPreviewController new];preview.dataSource=session;preview.delegate=session;session.controller=preview;}
  else{UIActivityViewController *activity=[[UIActivityViewController alloc]initWithActivityItems:items applicationActivities:nil];activity.completionWithItemsHandler=^(__unused UIActivityType type,BOOL completed,__unused NSArray *returned,NSError *error){if(error)[session cancel:@"SYSTEM_ERROR"];else if(!completed)[session cancel:@"CANCELLED"];else{[session ack:@{@"handedOff":@YES,@"source":@"ios-activity",@"acknowledgement":@"system-completed"}];[session close];}};activity.popoverPresentationController.sourceView=presenter.view;activity.popoverPresentationController.sourceRect=CGRectMake(CGRectGetMidX(presenter.view.bounds),CGRectGetMidY(presenter.view.bounds),1,1);session.controller=activity;}
  session.uiPending=YES;session.presenting=YES;@try{[presenter presentViewController:session.controller animated:YES completion:^{session.presenting=NO;session.controller.presentationController.delegate=session;if(session.cancelled){[session close];return;}if([session.action isEqual:@"openDocument"])[session ack:@{@"opened":@YES,@"source":@"ios-quick-look",@"acknowledgement":@"system-opened"}];}];}@catch(__unused NSException *error){session.presenting=NO;session.uiPending=NO;[session cancel:@"SYSTEM_ERROR"];}
}
- (void)dispose{self.disposed=YES;[self.session cancel:@"CANCELLED"];}
@end
