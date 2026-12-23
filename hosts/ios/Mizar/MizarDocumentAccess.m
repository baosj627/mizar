#import "MizarDocumentAccess.h"
#import "MizarDocumentGrantStore.h"
#import "MizarCaptureService.h"
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include <errno.h>
static NSDictionary *DAError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Document access could not complete."}};}
static BOOL DAText(id text,NSUInteger maximum){return [text isKindOfClass:NSString.class]&&[text length]&&[text lengthOfBytesUsingEncoding:NSUTF8StringEncoding]<=maximum&&[text rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location==NSNotFound;}
static BOOL DAKeys(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class])return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static BOOL DAInteger(id value,NSUInteger maximum){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=1&&[value unsignedLongLongValue]<=maximum;}
static BOOL DANamespace(id value){return DAText(value,1024)&&[value canBeConvertedToEncoding:NSASCIIStringEncoding];}
static BOOL DAPattern(NSString *value,NSString *pattern){NSRegularExpression *regex=[NSRegularExpression regularExpressionWithPattern:pattern options:0 error:NULL];return [regex firstMatchInString:value options:0 range:NSMakeRange(0,value.length)]!=nil;}
@interface DASession:NSObject<UIDocumentPickerDelegate,UIAdaptivePresentationControllerDelegate>
@property(nonatomic,strong) MizarDocumentAccess *owner;
@property(nonatomic,strong) id<MizarImageFiles> files;
@property(nonatomic,copy) NSString *action,*requestId,*namespace,*fileId,*suggestedName,*mimeType;
@property(nonatomic,strong) NSArray<NSString *> *extensions;
@property(nonatomic,strong) NSURL *source,*temporaryDirectory,*temporaryFile;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(nonatomic,strong) UIDocumentPickerViewController *controller;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,strong) NSTimer *cleanupTimer;
@property(nonatomic,assign) uint64_t sourceDevice,sourceInode,sourceSize,temporaryDevice,temporaryInode,temporaryDirectoryDevice,temporaryDirectoryInode;
@property(atomic,assign) BOOL cancelled;
@property(nonatomic,assign) BOOL terminal,working,uiPending,presenting,closing;
- (void)cancel:(NSString *)code;
- (void)finish:(NSDictionary *)result;
- (void)closeUI;
- (void)cleanup;
- (void)retryCleanup;
@end
@interface MizarDocumentAccess()
@property(nonatomic,weak) id<MizarImageFiles> files;
@property(nonatomic,strong) MizarDocumentGrantStore *store;
@property(nonatomic,copy) UIViewController *(^presenter)(void);
@property(nonatomic,copy) BOOL(^commit)(NSString *,NSURL *);
@property(nonatomic,copy) BOOL(^active)(void);
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,strong) DASession *session;
@property(atomic,assign) BOOL disposed;
@property(nonatomic,assign) NSUInteger importing;
- (void)picked:(DASession *)session urls:(NSArray<NSURL *> *)urls;
- (BOOL)alive;
@end
@implementation DASession
- (void)finish:(NSDictionary *)result{if(self.terminal)return;self.terminal=YES;[self.timer invalidate];self.timer=nil;void(^reply)(NSDictionary *)=self.reply;self.reply=nil;@try{if(reply)reply(result);}@catch(__unused NSException *error){/* A detached consumer cannot retain the native picker. */}@finally{[self cleanup];}}
- (void)cancel:(NSString *)code{self.cancelled=YES;[self finish:DAError(code)];[self closeUI];}
- (void)closeUI{if(self.presenting||self.closing)return;if(self.controller.presentingViewController){self.closing=YES;[self.controller dismissViewControllerAnimated:NO completion:^{self.closing=NO;self.uiPending=NO;[self cleanup];}];}else{self.uiPending=NO;[self cleanup];}}
- (void)cleanup{
  if(!self.terminal||self.working||self.uiPending||self.presenting||self.closing)return;
  // Physical UI/IO ended. Source is borrowed, not owned by scratch cleanup.
  if(self.source){[self.files imageReleaseFile:self.fileId];self.source=nil;}
  struct stat info;
  if(self.temporaryFile){if(lstat(self.temporaryFile.fileSystemRepresentation,&info)==0){if(!S_ISREG(info.st_mode)||(uint64_t)info.st_dev!=self.temporaryDevice||(uint64_t)info.st_ino!=self.temporaryInode){[self retryCleanup];return;}if(unlink(self.temporaryFile.fileSystemRepresentation)!=0){[self retryCleanup];return;}}else if(errno!=ENOENT){[self retryCleanup];return;}}
  if(self.temporaryDirectory){if(lstat(self.temporaryDirectory.fileSystemRepresentation,&info)==0){if(!S_ISDIR(info.st_mode)||(uint64_t)info.st_dev!=self.temporaryDirectoryDevice||(uint64_t)info.st_ino!=self.temporaryDirectoryInode){[self retryCleanup];return;}if(rmdir(self.temporaryDirectory.fileSystemRepresentation)!=0){[self retryCleanup];return;}}else if(errno!=ENOENT){[self retryCleanup];return;}}
  [self.cleanupTimer invalidate];self.cleanupTimer=nil;
  self.temporaryFile=nil;self.temporaryDirectory=nil;
  MizarDocumentAccess *owner=self.owner;self.files=nil;self.controller=nil;[MizarCaptureService releasePicker:self];if(owner.session==self)owner.session=nil;self.owner=nil;
}
- (void)retryCleanup{if(self.cleanupTimer)return;__weak DASession *weak=self;self.cleanupTimer=[NSTimer scheduledTimerWithTimeInterval:10 repeats:NO block:^(__unused NSTimer *timer){DASession *session=weak;session.cleanupTimer=nil;[session cleanup];}];}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller{if(controller==self.controller)[self cancel:@"CANCELLED"];}
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController{if(presentationController.presentedViewController!=self.controller)return;self.uiPending=NO;[self cancel:@"CANCELLED"];}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls{if(controller!=self.controller||self.terminal||self.working)return;[self.owner picked:self urls:urls];}
@end
@implementation MizarDocumentAccess
+ (BOOL)handles:(NSString *)action{return [@[@"exportManagedFile",@"chooseFileAccess",@"cancelFileAccess",@"listFileAccess",@"importFileAccess",@"releaseFileAccess"] containsObject:action];}
- (instancetype)initWithFiles:(id<MizarImageFiles>)files root:(NSURL *)root presenter:(UIViewController *(^)(void))presenter commit:(BOOL(^)(NSString *,NSURL *))commit active:(BOOL(^)(void))active foreground:(BOOL(^)(void))foreground{if((self=[super init])){self.files=files;self.store=[[MizarDocumentGrantStore alloc]initWithRoot:root];self.presenter=presenter;self.commit=commit;self.active=active;self.foreground=foreground;}return self;}
- (BOOL)alive{return !self.disposed&&self.active&&self.active();}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!self.alive){reply(DAError(@"CANCELLED"));return;}
  if([action isEqual:@"cancelFileAccess"]){if(!DAKeys(args,@[@"requestId"])||args.count!=1||!DAText(args[@"requestId"],160)||!DAPattern(args[@"requestId"],@"\\A[A-Za-z0-9_.:-]+\\z")){reply(DAError(@"INVALID_ARGUMENT"));return;}if([self.session.requestId isEqual:args[@"requestId"]])[self.session cancel:@"CANCELLED"];reply(@{@"data":NSNull.null});return;}
  if([action isEqual:@"chooseFileAccess"]||[action isEqual:@"exportManagedFile"]){[self choose:action args:args reply:reply];return;}
  BOOL listing=[action isEqual:@"listFileAccess"],removing=[action isEqual:@"releaseFileAccess"],importing=[action isEqual:@"importFileAccess"];
  if(!DAKeys(args,@[@"namespace",@"grantId",@"maxBytes"])||!DANamespace(args[@"namespace"])||(listing&&args.count!=1)||((removing||importing)&&(!DAText(args[@"grantId"],160)||![[NSUUID alloc]initWithUUIDString:args[@"grantId"]]))||(removing&&args.count!=2)||(importing&&(args.count!=3||!DAInteger(args[@"maxBytes"],50*1024*1024)))||(!listing&&!removing&&!importing)){reply(DAError(@"INVALID_ARGUMENT"));return;}
  if(importing){if(!self.foreground||!self.foreground()){reply(DAError(@"CANCELLED"));return;}[self import:args reply:reply];return;}
  NSString *namespace=args[@"namespace"],*identifier=args[@"grantId"];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{NSString *code=nil;id result=listing?[self.store list:namespace error:&code]:[self.store remove:identifier namespace:namespace error:&code];dispatch_async(dispatch_get_main_queue(),^{if(!self.alive){reply(DAError(@"CANCELLED"));return;}reply(result?@{@"data":listing?@{@"grants":result}:@{@"released":result,@"scope":@"namespace",@"osPermissionRevoked":@NO}}:DAError(code?:@"MEDIA_ERROR"));});});
}
- (void)choose:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  DASession *session=[DASession new];session.owner=self;session.files=self.files;session.action=action;session.reply=reply;NSUInteger timeout=120000;
  if([action isEqual:@"chooseFileAccess"]){NSArray *extensions=args[@"extensions"]?:@[];id limit=args[@"timeout"]?:@120000;
    if(!DAKeys(args,@[@"namespace",@"requestId",@"timeout",@"extensions"])||!DANamespace(args[@"namespace"])||!DAText(args[@"requestId"],160)||!DAPattern(args[@"requestId"],@"\\A[A-Za-z0-9_.:-]+\\z")||!DAInteger(limit,600000)||![extensions isKindOfClass:NSArray.class]||extensions.count>20||(args[@"extensions"]&&!extensions.count)){reply(DAError(@"INVALID_ARGUMENT"));return;}
    for(id extension in extensions)if(![extension isKindOfClass:NSString.class]||!DAPattern(extension,@"\\A[a-z0-9]{1,16}\\z")){reply(DAError(@"INVALID_ARGUMENT"));return;}
    session.namespace=args[@"namespace"];session.requestId=args[@"requestId"];session.extensions=extensions;timeout=[limit unsignedIntegerValue];
  }else{
    if(!DAKeys(args,@[@"fileId",@"suggestedName",@"mimeType",@"requestId",@"timeout"])||args.count!=5||!DAText(args[@"requestId"],160)||!DAPattern(args[@"requestId"],@"\\A[A-Za-z0-9_.:-]+\\z")||!DAInteger(args[@"timeout"],600000)||!DAText(args[@"fileId"],256)||!DAText(args[@"suggestedName"],255)||!DAText(args[@"mimeType"],127)||[args[@"suggestedName"] isEqual:@"."]||[args[@"suggestedName"] isEqual:@".."]||[args[@"suggestedName"] containsString:@"/"]||[args[@"suggestedName"] containsString:@"\\"]||!DAPattern(args[@"mimeType"],@"\\A[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+\\z")){reply(DAError(@"INVALID_ARGUMENT"));return;}
    session.requestId=args[@"requestId"];timeout=[args[@"timeout"] unsignedIntegerValue];session.fileId=args[@"fileId"];session.suggestedName=args[@"suggestedName"];session.mimeType=args[@"mimeType"];
  }
  if(!self.foreground||!self.foreground()){reply(DAError(@"CANCELLED"));return;}
  [self.session cleanup];UIViewController *presenter=self.presenter?self.presenter():nil;
  if(self.session||!presenter||!presenter.view.window||presenter.presentedViewController||!self.alive||![MizarCaptureService acquirePicker:session]){reply(DAError(@"RESOURCE_EXHAUSTED"));return;}
  self.session=session;__weak DASession *weak=session;session.timer=[NSTimer scheduledTimerWithTimeInterval:timeout/1000.0 repeats:NO block:^(__unused NSTimer *timer){[weak cancel:@"TIMEOUT"];}];
  if([action isEqual:@"exportManagedFile"]){session.source=[self.files imageAcquireFile:session.fileId];if(!session.source){[session cancel:@"INVALID_ARGUMENT"];return;}struct stat info;if(lstat(session.source.fileSystemRepresentation,&info)!=0||!S_ISREG(info.st_mode)||info.st_size<0){[session cancel:@"MEDIA_ERROR"];return;}if(info.st_size>50*1024*1024){[session cancel:@"RESOURCE_EXHAUSTED"];return;}session.sourceDevice=(uint64_t)info.st_dev;session.sourceInode=(uint64_t)info.st_ino;session.sourceSize=(uint64_t)info.st_size;[self prepareExport:session];return;}
  session.controller=[[UIDocumentPickerViewController alloc]initForOpeningContentTypes:@[UTTypeData] asCopy:NO];session.controller.allowsMultipleSelection=NO;[self present:session];
}
- (void)present:(DASession *)session{if(!self.alive||session.cancelled){[session cancel:@"CANCELLED"];return;}UIViewController *presenter=self.presenter();if(!presenter.view.window||presenter.presentedViewController){[session cancel:@"RESOURCE_EXHAUSTED"];return;}session.controller.delegate=session;session.uiPending=YES;session.presenting=YES;[presenter presentViewController:session.controller animated:YES completion:^{session.presenting=NO;if(session.terminal)[session closeUI];}];session.controller.presentationController.delegate=session;}
- (void)prepareExport:(DASession *)session{
  session.working=YES;dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{NSString *code=nil;int source=-1,target=-1;struct stat initial,final;NSURL *directory=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:[@"mizar-export-" stringByAppendingString:NSUUID.UUID.UUIDString]] isDirectory:YES];NSURL *file=[directory URLByAppendingPathComponent:session.suggestedName];
    source=open(session.source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);if(source<0||fstat(source,&initial)!=0||!S_ISREG(initial.st_mode)||initial.st_size<0||(uint64_t)initial.st_dev!=session.sourceDevice||(uint64_t)initial.st_ino!=session.sourceInode||(uint64_t)initial.st_size!=session.sourceSize)code=@"MEDIA_ERROR";
    // One shared physical picker owns at most 50 MiB scratch bytes. This copy is
    // not a second persistent store or part of the 256 MiB managed-media ledger.
    if(!code&&mkdir(directory.fileSystemRepresentation,0700)!=0)code=@"MEDIA_ERROR";if(!code){struct stat directoryInfo;session.temporaryDirectory=directory;if(lstat(directory.fileSystemRepresentation,&directoryInfo)!=0||!S_ISDIR(directoryInfo.st_mode))code=@"MEDIA_ERROR";else{session.temporaryDirectoryDevice=(uint64_t)directoryInfo.st_dev;session.temporaryDirectoryInode=(uint64_t)directoryInfo.st_ino;target=open(file.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);if(target<0)code=@"MEDIA_ERROR";else{session.temporaryFile=file;struct stat created;if(fstat(target,&created)!=0||!S_ISREG(created.st_mode))code=@"MEDIA_ERROR";else{session.temporaryDevice=(uint64_t)created.st_dev;session.temporaryInode=(uint64_t)created.st_ino;}}}}
    uint8_t buffer[65536];off_t total=0;while(!code){if(session.cancelled||!self.alive){code=@"CANCELLED";break;}ssize_t count=read(source,buffer,sizeof(buffer));if(count<0&&errno==EINTR)continue;if(count<0||count>initial.st_size-total){code=@"MEDIA_ERROR";break;}if(!count)break;ssize_t offset=0;while(offset<count){ssize_t written=write(target,buffer+offset,(size_t)(count-offset));if(written<0&&errno==EINTR)continue;if(written<=0){code=@"MEDIA_ERROR";break;}offset+=written;}if(code)break;total+=count;}
    if(!code&&(total!=initial.st_size||fstat(source,&final)!=0||final.st_size!=initial.st_size||final.st_ino!=initial.st_ino||fsync(target)!=0))code=@"MEDIA_ERROR";if(source>=0)close(source);if(target>=0&&close(target)!=0&&!code)code=@"MEDIA_ERROR";
    dispatch_async(dispatch_get_main_queue(),^{session.working=NO;if(code||!self.alive||session.cancelled){[session cancel:code?:@"CANCELLED"];[session cleanup];return;}session.controller=[[UIDocumentPickerViewController alloc]initForExportingURLs:@[file] asCopy:YES];[self present:session];});
  });
}
- (void)picked:(DASession *)session urls:(NSArray<NSURL *> *)urls{
  if(urls.count!=1||![urls.firstObject isKindOfClass:NSURL.class]||!urls.firstObject.isFileURL){[session cancel:@"MEDIA_ERROR"];return;}
  if([session.action isEqual:@"exportManagedFile"]){[session finish:@{@"data":@{@"saved":@YES,@"source":@"ios-document-picker"}}];[session closeUI];return;}
  NSURL *url=urls.firstObject;session.working=YES;[session closeUI];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{__block NSString *code=nil;__block NSData *bookmark=nil;NSString *name=url.lastPathComponent;
    if(!DAText(name,1024)||(session.extensions.count&&![session.extensions containsObject:name.pathExtension.lowercaseString]))code=@"MEDIA_ERROR";
    BOOL scoped=!code&&[url startAccessingSecurityScopedResource];if(!code&&!scoped)code=@"PERMISSION_DENIED";
    @try{if(!code){NSFileCoordinator *coordinator=[[NSFileCoordinator alloc]initWithFilePresenter:nil];NSError *error=nil;[coordinator coordinateReadingItemAtURL:url options:NSFileCoordinatorReadingWithoutChanges error:&error byAccessor:^(NSURL *actual){NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:actual.path error:NULL];if(!attributes||![attributes[NSFileType] isEqual:NSFileTypeRegular]){code=@"MEDIA_ERROR";return;}NSError *failure=nil;bookmark=[url bookmarkDataWithOptions:NSURLBookmarkCreationMinimalBookmark includingResourceValuesForKeys:nil relativeToURL:nil error:&failure];if(!bookmark.length||failure)code=@"PERMISSION_DENIED";else if(bookmark.length>65536)code=@"RESOURCE_EXHAUSTED";}];if(error&&!code)code=@"MEDIA_ERROR";}}@finally{if(scoped)[url stopAccessingSecurityScopedResource];}
    dispatch_async(dispatch_get_main_queue(),^{session.working=NO;if(code||session.cancelled||!self.alive){[session cancel:code?:@"CANCELLED"];[session cleanup];return;}NSString *failure=nil;NSDictionary *grant=[self.store add:bookmark namespace:session.namespace name:name mime:nil error:&failure];[session finish:grant?@{@"data":@{@"grant":grant}}:DAError(failure?:@"MEDIA_ERROR")];[session cleanup];});
  });
}
- (void)import:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(self.importing>=4){reply(DAError(@"RESOURCE_EXHAUSTED"));return;}self.importing++;NSString *namespace=args[@"namespace"],*grantId=args[@"grantId"],*identifier=NSUUID.UUID.UUIDString;NSUInteger maximum=[args[@"maxBytes"] unsignedIntegerValue];id<MizarImageFiles> files=self.files;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{NSString *code=nil;NSDictionary *record=[self.store record:grantId namespace:namespace error:&code];NSData *bookmark=record?[[NSData alloc]initWithBase64EncodedString:record[@"bookmark"] options:0]:nil;BOOL stale=NO;NSError *error=nil;NSURL *source=bookmark?[NSURL URLByResolvingBookmarkData:bookmark options:NSURLBookmarkResolutionWithoutUI relativeToURL:nil bookmarkDataIsStale:&stale error:&error]:nil;
    if(!code&&(!source.isFileURL||stale||error))code=@"PERMISSION_DENIED";BOOL scoped=!code&&[source startAccessingSecurityScopedResource];if(!code&&!scoped)code=@"PERMISSION_DENIED";__block NSString *failure=code;__block NSURL *target=nil;__block NSUInteger total=0;__block BOOL reserved=NO;
    @try{if(!failure){NSFileCoordinator *coordinator=[[NSFileCoordinator alloc]initWithFilePresenter:nil];NSError *coordination=nil;[coordinator coordinateReadingItemAtURL:source options:NSFileCoordinatorReadingWithoutChanges error:&coordination byAccessor:^(NSURL *actual){int input=open(actual.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW),output=-1;struct stat before,after;BOOL regular=input>=0&&fstat(input,&before)==0&&S_ISREG(before.st_mode)&&before.st_size>=0;if(!regular)failure=@"MEDIA_ERROR";else if((uint64_t)before.st_size>maximum)failure=@"RESOURCE_EXHAUSTED";
      if(!failure){dispatch_sync(dispatch_get_main_queue(),^{if(self.alive)reserved=[files imageReserveFile:identifier maximum:(unsigned long long)before.st_size];if(reserved)target=[[files ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-document-%@.bin",identifier]];});if(!reserved)failure=self.alive?@"RESOURCE_EXHAUSTED":@"CANCELLED";}
      if(!failure){output=open(target.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);if(output<0)failure=@"MEDIA_ERROR";}
      uint8_t bytes[65536];while(!failure){if(!self.alive){failure=@"CANCELLED";break;}ssize_t count=read(input,bytes,sizeof(bytes));if(count<0&&errno==EINTR)continue;if(count<0||(NSUInteger)count>maximum-total||(uint64_t)count>(uint64_t)before.st_size-total){failure=@"MEDIA_ERROR";break;}if(!count)break;ssize_t offset=0;while(offset<count){ssize_t written=write(output,bytes+offset,(size_t)(count-offset));if(written<0&&errno==EINTR)continue;if(written<=0){failure=@"MEDIA_ERROR";break;}offset+=written;}if(failure)break;total+=(NSUInteger)count;}
      if(!failure&&(total!=(NSUInteger)before.st_size||fstat(input,&after)!=0||before.st_ino!=after.st_ino||before.st_size!=after.st_size||fsync(output)!=0))failure=@"MEDIA_ERROR";if(input>=0)close(input);if(output>=0&&close(output)!=0&&!failure)failure=@"MEDIA_ERROR";
    }];if(coordination&&!failure)failure=@"MEDIA_ERROR";}}@finally{if(scoped)[source stopAccessingSecurityScopedResource];}
    dispatch_async(dispatch_get_main_queue(),^{self.importing--;if(!self.alive)failure=@"CANCELLED";if(!failure&&!self.commit(identifier,target))failure=@"MEDIA_ERROR";if(failure){if(reserved)[files imageDiscardFile:identifier url:target];reply(DAError(failure));return;}reply(@{@"data":@{@"id":identifier,@"path":target.absoluteString,@"size":@(total)}});});
  });
}
- (void)background{[self.session cancel:@"CANCELLED"];}
- (void)dispose{self.disposed=YES;[self.session cancel:@"CANCELLED"];}
@end
