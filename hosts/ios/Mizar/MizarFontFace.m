#import "MizarFontFace.h"
#import "MizarFontFormat.h"
#import <Lynx/LynxFontFaceManager.h>
#import <UIKit/UIKit.h>
#import <CoreText/CoreText.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <unistd.h>
static NSDictionary *FFError(NSString *code){return @{@"error":@{@"code":code,@"message":@"Owned font registration did not complete; process caches may retain their budget."}};}
static void FFReply(void(^reply)(NSDictionary*),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *ignored){}}
static BOOL FFFields(id value,NSArray *keys){if(![value isKindOfClass:NSDictionary.class])return NO;for(id key in value)if(![keys containsObject:key])return NO;return YES;}
static BOOL FFString(id value,NSString *pattern){return [value isKindOfClass:NSString.class]&&[[NSPredicate predicateWithFormat:@"SELF MATCHES %@",pattern]evaluateWithObject:value];}
static BOOL FFSame(struct stat a,struct stat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size;}
@interface FFJob:NSObject
@property(nonatomic,strong) id<MizarFontFiles> files;
@property(nonatomic,copy) NSString *alias,*token;
@property(nonatomic,strong) NSURL *url;
@property(nonatomic,strong) UIFont *font;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(nonatomic,assign) NSUInteger size;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(nonatomic,assign) BOOL terminal,pinned,registered;
@end
@implementation FFJob @end
@interface MizarFontFace()
@property(nonatomic,strong) id<MizarFontFiles> files;
@property(nonatomic,copy) BOOL(^active)(void);
@property(nonatomic,strong) NSMutableSet<FFJob*> *jobs;
@property(nonatomic,assign) NSUInteger families;
@property(nonatomic,assign) BOOL disposed;
@end
@implementation MizarFontFace
static NSUInteger FFProcessBytes;
+ (NSMutableDictionary<NSString*,FFJob*>*)process{static NSMutableDictionary *value;static dispatch_once_t once;dispatch_once(&once,^{value=[NSMutableDictionary new];});return value;}
+ (NSMutableSet<FFJob*>*)unknown{static NSMutableSet *value;static dispatch_once_t once;dispatch_once(&once,^{value=[NSMutableSet new];});return value;}
+ (BOOL)handles:(NSString*)action{return [@[@"getFontCapabilities",@"loadFontFace"]containsObject:action];}
- (instancetype)initWithFiles:(id<MizarFontFiles>)files active:(BOOL(^)(void))active{if((self=[super init])){self.files=files;self.active=active;self.jobs=[NSMutableSet new];}return self;}
- (NSString*)issue:(FFJob*)job{if(self.disposed||!self.active||!self.active())return @"CANCELLED";if(job&&(job.terminal||NSProcessInfo.processInfo.systemUptime>=job.deadline))return job.terminal?@"CANCELLED":@"TIMEOUT";return nil;}
- (void)cancel:(FFJob*)job code:(NSString*)code{if(job.terminal)return;job.terminal=YES;FFReply(job.reply,FFError(code));job.reply=nil;}
- (void)finish:(FFJob*)job code:(NSString*)code{
  [job.timer invalidate];job.timer=nil;@try{if(job.token){if(job.pinned||![job.files fontReleaseLease:job.token]){job.pinned=YES;code=@"MEDIA_ERROR";}else job.token=nil;}}@catch(__unused NSException *failure){job.pinned=YES;code=@"MEDIA_ERROR";}
  [self.jobs removeObject:job];if(job.pinned)[MizarFontFace.unknown addObject:job];else {job.files=nil;job.url=nil;}
  if(job.alias&&!job.registered&&!job.pinned&&MizarFontFace.process[job.alias]==job){[MizarFontFace.process removeObjectForKey:job.alias];FFProcessBytes-=job.size;self.families--;job.font=nil;}
  if(job.terminal)return;NSString *retired=[self issue:job];job.terminal=YES;FFReply(job.reply,code||retired?FFError(code?:retired):@{@"data":@{@"family":job.alias,@"source":@"ios-lynx-font",@"scope":@"runtime-family",@"physicalLifetime":@"process-cache"}});job.reply=nil;
}
- (void)invoke:(NSString*)action args:(NSDictionary*)args reply:(void(^)(NSDictionary*))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}__block FFJob *job=nil;
  @try{NSString *issue=[self issue:nil];if(issue){FFReply(reply,FFError(issue));return;}LynxFontFaceManager *manager=LynxFontFaceManager.sharedManager;BOOL available=[manager respondsToSelector:@selector(registerFont:forName:)]&&[manager respondsToSelector:@selector(getRegisteredUIFont:fontSize:)];if([action isEqual:@"getFontCapabilities"]){if(!FFFields(args,@[])||args.count){FFReply(reply,FFError(@"INVALID_ARGUMENT"));return;}FFReply(reply,@{@"data":@{@"available":@(available),@"supportedFormats":available?@[@"ttf",@"otf"]:@[],@"maxBytes":@2097152,@"maxRuntimeFamilies":@8,@"maxProcessFamilies":@32,@"maxProcessBytes":@67108864,@"source":@"ios-lynx-font",@"scope":@"runtime-family",@"physicalLifetime":@"process-cache"}});return;}if(![action isEqual:@"loadFontFace"]||!available){FFReply(reply,FFError(@"UNSUPPORTED"));return;}
    id timeout=args[@"timeout"];if(!FFFields(args,@[@"fileId",@"family",@"timeout"])||!FFString(args[@"fileId"],@"[A-Za-z0-9_.:-]{1,256}")||!FFString(args[@"family"],@"[A-Za-z0-9][A-Za-z0-9-]{0,47}")||(timeout&&(![timeout isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)timeout)==CFBooleanGetTypeID()||[timeout doubleValue]!=[timeout unsignedIntegerValue]||[timeout unsignedIntegerValue]<1||[timeout unsignedIntegerValue]>120000))){FFReply(reply,FFError(@"INVALID_ARGUMENT"));return;}
    if(MizarFontFace.unknown.count>=32){FFReply(reply,FFError(@"RESOURCE_EXHAUSTED"));return;}NSDictionary *lease=[self.files fontAcquireFile:args[@"fileId"]];if(![lease[@"url"]isKindOfClass:NSURL.class]||![lease[@"url"]isFileURL]||!FFString(lease[@"token"],@"[0-9a-f-]{36}")){FFReply(reply,FFError(@"INVALID_ARGUMENT"));return;}job=[FFJob new];job.files=self.files;job.url=lease[@"url"];job.token=lease[@"token"];job.reply=reply;job.deadline=NSProcessInfo.processInfo.systemUptime+(timeout?[timeout doubleValue]/1000:30);struct stat before={0};
    if(lstat(job.url.fileSystemRepresentation,&before)||!S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<1||before.st_size>2097152){[self finish:job code:before.st_size>2097152?@"RESOURCE_EXHAUSTED":@"MEDIA_ERROR"];return;}job.size=(NSUInteger)before.st_size;if(self.families>=8||MizarFontFace.process.count>=32||job.size>67108864-FFProcessBytes){[self finish:job code:@"RESOURCE_EXHAUSTED"];return;}
    for(NSUInteger attempt=0;attempt<8;attempt++){NSString *alias=[NSString stringWithFormat:@"mzfont_%@_%@",[NSUUID.UUID.UUIDString.lowercaseString substringToIndex:8],args[@"family"]];if(!MizarFontFace.process[alias]&&![manager getRegisteredUIFont:alias fontSize:16]){job.alias=alias;break;}}if(!job.alias){[self finish:job code:@"RESOURCE_EXHAUSTED"];return;}MizarFontFace.process[job.alias]=job;FFProcessBytes+=job.size;self.families++;[self.jobs addObject:job];__weak FFJob *weak=job;job.timer=[NSTimer scheduledTimerWithTimeInterval:MAX(.001,job.deadline-NSProcessInfo.processInfo.systemUptime) repeats:NO block:^(__unused NSTimer *timer){FFJob *current=weak;if(current)[self cancel:current code:@"TIMEOUT"];}];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{NSString *code=nil;NSMutableData *parser=nil;UIFont *font=nil;int descriptor=open(job.url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat actual;
      @try{if(descriptor<0||fstat(descriptor,&actual)||!S_ISREG(actual.st_mode)||actual.st_nlink!=1||!FFSame(before,actual))code=@"MEDIA_ERROR";if(!code){parser=[NSMutableData dataWithLength:job.size];NSUInteger offset=0;while(offset<parser.length){if(NSProcessInfo.processInfo.systemUptime>=job.deadline){code=@"TIMEOUT";break;}ssize_t readCount=read(descriptor,(uint8_t*)parser.mutableBytes+offset,MIN((NSUInteger)65536,parser.length-offset));if(readCount<0&&errno==EINTR)continue;if(readCount<=0){code=@"MEDIA_ERROR";break;}offset+=(NSUInteger)readCount;}uint8_t extra;struct stat after;if(!code&&(read(descriptor,&extra,1)!=0||fstat(descriptor,&after)||!FFSame(actual,after)||!MizarFontFormat(parser)))code=@"MEDIA_ERROR";}
        if(!code){NSData *privateData=[parser copy];CFArrayRef descriptors=CTFontManagerCreateFontDescriptorsFromData((__bridge CFDataRef)privateData);if(!descriptors||CFArrayGetCount(descriptors)!=1)code=@"MEDIA_ERROR";else {CTFontRef created=CTFontCreateWithFontDescriptor((CTFontDescriptorRef)CFArrayGetValueAtIndex(descriptors,0),16,NULL);if(!created||CTFontGetGlyphCount(created)<1){if(created)CFRelease(created);code=@"MEDIA_ERROR";}else font=(__bridge_transfer UIFont*)created;}if(descriptors)CFRelease(descriptors);}
      }@catch(__unused NSException *failure){code=@"MEDIA_ERROR";}@finally{if(parser.length)memset(parser.mutableBytes,0,parser.length);parser=nil;if(descriptor>=0&&close(descriptor)){job.pinned=YES;code=@"MEDIA_ERROR";}}
      dispatch_async(dispatch_get_main_queue(),^{NSString *final=code?:[self issue:job];job.font=font;@try{if(!final&&job.token){if(![job.files fontReleaseLease:job.token]){job.pinned=YES;final=@"MEDIA_ERROR";}else job.token=nil;}if(!final){final=[self issue:job];if(!final){if([manager getRegisteredUIFont:job.alias fontSize:16])final=@"RESOURCE_EXHAUSTED";else {job.registered=YES;[manager registerFont:job.font forName:job.alias];UIFont *actualFont=[manager getRegisteredUIFont:job.alias fontSize:16];if(!actualFont||![actualFont.fontName isEqual:job.font.fontName])final=@"MEDIA_ERROR";}}}}@catch(__unused NSException *failure){job.pinned=YES;final=@"MEDIA_ERROR";}[self finish:job code:final];});
    });
  }@catch(__unused NSException *failure){if(job)[self finish:job code:@"MEDIA_ERROR"];else FFReply(reply,FFError(@"MEDIA_ERROR"));}
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;for(FFJob *job in self.jobs.allObjects)[self cancel:job code:@"CANCELLED"];} // No unsafe CT/Lynx unregister of live typography.
@end
