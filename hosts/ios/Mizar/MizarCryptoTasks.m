#import "MizarCryptoTasks.h"
#import <CommonCrypto/CommonDigest.h>
#import <CommonCrypto/CommonHMAC.h>
#include <math.h>

static NSString *const TaskMessage=@"Owned cryptographic work or cleanup did not complete.";
static void Wipe(void *memory,size_t size){volatile uint8_t *bytes=memory;while(size--)*bytes++=0;}
static NSDictionary *Failure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":TaskMessage}};}
static NSObject *Gate(void){static NSObject *lock;static dispatch_once_t once;dispatch_once(&once,^{lock=[NSObject new];});return lock;}
@interface CryptoJob : NSObject {
@public CC_SHA512_CTX sha;CCHmacContext mac;
}
@property(nonatomic,copy) NSString *identifier,*algorithm,*encoded,*encodedKey,*cancelled;
@property(nonatomic) NSUInteger size,keySize;
@property(nonatomic) NSTimeInterval deadline;
@property(nonatomic,strong) NSMutableData *input,*key,*output;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@end
@implementation CryptoJob @end
static NSMutableSet<CryptoJob *> *Physical(void){static NSMutableSet<CryptoJob *> *jobs;static dispatch_once_t once;dispatch_once(&once,^{jobs=[NSMutableSet new];});return jobs;}
static BOOL Fields(NSDictionary *args,NSArray<NSString *> *keys){if(![args isKindOfClass:NSDictionary.class]||args.count!=keys.count)return NO;for(NSString *key in keys)if(!args[key])return NO;return YES;}
static BOOL Integer(id value,NSUInteger min,NSUInteger max){if(![value isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID())return NO;double number=[value doubleValue];return isfinite(number)&&number==floor(number)&&number>=min&&number<=max;}
static BOOL Identifier(id value){if(![value isKindOfClass:NSString.class]||[value length]<1||[value length]>160)return NO;NSCharacterSet *allowed=[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"];return [value rangeOfCharacterFromSet:allowed.invertedSet].location==NSNotFound;}
static int B64(unichar value){if(value>='A'&&value<='Z')return value-'A';if(value>='a'&&value<='z')return value-'a'+26;if(value>='0'&&value<='9')return value-'0'+52;if(value=='+')return 62;if(value=='/')return 63;return -1;}
static BOOL Base64(id value,NSUInteger size){if(![value isKindOfClass:NSString.class])return NO;NSString *text=value;NSUInteger length=text.length,padding=length==0?0:[text hasSuffix:@"=="]?2:[text hasSuffix:@"="]?1:0;if(length%4||length!=4*((size+2)/3)||length/4*3-padding!=size)return NO;
  for(NSUInteger i=0;i<length-padding;i++)if(B64([text characterAtIndex:i])<0)return NO;
  if(length){int last=B64([text characterAtIndex:length-padding-1]);if((padding==2&&(last&15))||(padding==1&&(last&3)))return NO;}return YES;
}
static NSMutableData *Decode(NSString *text,NSUInteger size){NSMutableData *result=[NSMutableData dataWithLength:size];uint8_t *bytes=result.mutableBytes;NSUInteger target=0;for(NSUInteger offset=0;offset<text.length;offset+=4){uint32_t bits=0;for(NSUInteger n=0;n<4;n++){unichar value=[text characterAtIndex:offset+n];bits=(bits<<6)|(value=='='?0:(uint32_t)B64(value));}if(target<size)bytes[target++]=(uint8_t)(bits>>16);if(target<size)bytes[target++]=(uint8_t)(bits>>8);if(target<size)bytes[target++]=(uint8_t)bits;}return result;}
@interface MizarCryptoTasks ()
@property(nonatomic,strong) dispatch_queue_t queue;
@property(nonatomic,strong) NSMutableDictionary<NSString *,CryptoJob *> *owned;
@property(nonatomic) BOOL disposed;
@end
@implementation MizarCryptoTasks
+ (NSArray<NSString *> *)operations{return @[@"getCryptoTaskCapabilities",@"cryptoDigest",@"cryptoHmac",@"cancelCryptoTask"];}
- (instancetype)initWithQueue:(dispatch_queue_t)queue {self=[super init];if(self){_queue=queue;_owned=[NSMutableDictionary new];}return self;}
- (NSDictionary *)capabilities {return @{@"digest":self.disposed?@[]:@[@"SHA-384",@"SHA-512"],@"hmac":self.disposed?@[]:@[@"HMAC-SHA256"],@"source":@"ios-security",@"maxMessageBytes":@2097152,@"maxKeyBytes":@4096,@"maxPhysicalTasks":@4};}
- (NSString *)check:(CryptoJob *)job {@synchronized(Gate()){if(self.disposed)return @"CANCELLED";if(job.cancelled)return job.cancelled;if(NSProcessInfo.processInfo.systemUptime>=job.deadline)return @"TIMEOUT";return nil;}}
- (void)deliver:(void(^)(NSDictionary *))reply result:(NSDictionary *)result {@try{if(reply)reply(result);}@catch(__unused NSException *ignored){/* Never log input/key; callback errors cannot keep/refund OS work. */}}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply {
  NSTimeInterval receivedAt=NSProcessInfo.processInfo.systemUptime;
  @try{
    if([action isEqual:@"getCryptoTaskCapabilities"]){[self deliver:reply result:Fields(args,@[])?@{@"data":self.capabilities}:Failure(@"INVALID_ARGUMENT")];return;}
    if([action isEqual:@"cancelCryptoTask"]){if(!Fields(args,@[@"requestId"])||!Identifier(args[@"requestId"])){[self deliver:reply result:Failure(@"INVALID_ARGUMENT")];return;}BOOL requested;@synchronized(Gate()){CryptoJob *job=self.owned[args[@"requestId"]];requested=job!=nil;if(job&&!job.cancelled)job.cancelled=@"CANCELLED";}[self deliver:reply result:@{@"data":@{@"requested":@(requested)}}];return;}
    BOOL hmac=[action isEqual:@"cryptoHmac"];NSArray *fields=hmac?@[@"algorithm",@"key",@"keySize",@"data",@"size",@"requestId",@"timeout"]:@[@"algorithm",@"data",@"size",@"requestId",@"timeout"];
    if(!hmac&&![action isEqual:@"cryptoDigest"]){[self deliver:reply result:Failure(@"UNSUPPORTED")];return;}
    if(!Fields(args,fields)||!Identifier(args[@"requestId"])||!Integer(args[@"size"],0,2097152)||!Integer(args[@"timeout"],1,120000)||(hmac&&!Integer(args[@"keySize"],1,4096))){[self deliver:reply result:Failure(@"INVALID_ARGUMENT")];return;}
    NSString *algorithm=args[@"algorithm"];if(![algorithm isKindOfClass:NSString.class]||(hmac?![algorithm isEqual:@"HMAC-SHA256"]:![@[@"SHA-384",@"SHA-512"]containsObject:algorithm])){[self deliver:reply result:Failure(@"UNSUPPORTED")];return;}
    NSUInteger size=[args[@"size"]unsignedIntegerValue],keySize=hmac?[args[@"keySize"]unsignedIntegerValue]:0;if(!Base64(args[@"data"],size)||(hmac&&!Base64(args[@"key"],keySize))){[self deliver:reply result:Failure(@"INVALID_ARGUMENT")];return;}
    CryptoJob *job=[CryptoJob new];job.identifier=[args[@"requestId"]copy];job.algorithm=algorithm;job.encoded=[args[@"data"]copy];job.encodedKey=hmac?[args[@"key"]copy]:nil;job.size=size;job.keySize=keySize;job.reply=reply;job.deadline=receivedAt+[args[@"timeout"]doubleValue]/1000.0;
    @synchronized(Gate()){if(self.disposed){[self deliver:reply result:Failure(@"CANCELLED")];return;}if(NSProcessInfo.processInfo.systemUptime>=job.deadline){[self deliver:reply result:Failure(@"TIMEOUT")];return;}if(self.owned[job.identifier]){[self deliver:reply result:Failure(@"INVALID_ARGUMENT")];return;}if(Physical().count>=4){[self deliver:reply result:Failure(@"RESOURCE_EXHAUSTED")];return;}if(!self.queue){[self deliver:reply result:Failure(@"UNSUPPORTED")];return;}self.owned[job.identifier]=job;[Physical()addObject:job];}
    // No dispatch-block cancellation: even a queued cancellation must reach
    // real cleanup before either this owner's or process-wide slot is freed.
    dispatch_async(self.queue,^{[self work:job];});
  }@catch(__unused NSException *error){[self deliver:reply result:Failure(@"SYSTEM_ERROR")];}
}
- (void)work:(CryptoJob *)job {
  NSString *code;NSDictionary *receipt;
  @try{
    code=[self check:job];if(code)return;
    job.input=Decode(job.encoded,job.size);job.encoded=nil;if(!job.input||job.input.length!=job.size){code=@"INVALID_ARGUMENT";return;}
    if(job.keySize){job.key=Decode(job.encodedKey,job.keySize);job.encodedKey=nil;if(!job.key||job.key.length!=job.keySize){code=@"INVALID_ARGUMENT";return;}}
    code=[self check:job];if(code)return;
    BOOL hmac=[job.algorithm isEqual:@"HMAC-SHA256"],sha384=[job.algorithm isEqual:@"SHA-384"];
    if(hmac)CCHmacInit(&job->mac,kCCHmacAlgSHA256,job.key.bytes,job.key.length);else if((sha384?CC_SHA384_Init(&job->sha):CC_SHA512_Init(&job->sha))!=1){code=@"SYSTEM_ERROR";return;}
    for(NSUInteger offset=0;offset<job.input.length;offset+=16384){code=[self check:job];if(code)return;CC_LONG count=(CC_LONG)MIN((NSUInteger)16384,job.input.length-offset);const uint8_t *bytes=(const uint8_t *)job.input.bytes+offset;
      if(hmac)CCHmacUpdate(&job->mac,bytes,count);else if((sha384?CC_SHA384_Update(&job->sha,bytes,count):CC_SHA512_Update(&job->sha,bytes,count))!=1){code=@"SYSTEM_ERROR";return;}}
    code=[self check:job];if(code)return;NSUInteger count=hmac?32:sha384?48:64;job.output=[NSMutableData dataWithLength:count];
    if(hmac)CCHmacFinal(&job->mac,job.output.mutableBytes);else if((sha384?CC_SHA384_Final(job.output.mutableBytes,&job->sha):CC_SHA512_Final(job.output.mutableBytes,&job->sha))!=1){code=@"SYSTEM_ERROR";return;}
    code=[self check:job];if(code)return;NSMutableString *hex=[NSMutableString stringWithCapacity:count*2];const uint8_t *bytes=job.output.bytes;for(NSUInteger index=0;index<count;index++)[hex appendFormat:@"%02x",bytes[index]];
    receipt=@{@"algorithm":job.algorithm,@"hash":hex,@"size":@(job.size),@"source":@"ios-security"};
  }@catch(__unused NSException *error){code=@"SYSTEM_ERROR";}
  @finally{
    if(job.input.length)Wipe(job.input.mutableBytes,job.input.length);if(job.key.length)Wipe(job.key.mutableBytes,job.key.length);if(job.output.length)Wipe(job.output.mutableBytes,job.output.length);Wipe(&job->sha,sizeof(job->sha));Wipe(&job->mac,sizeof(job->mac));
    job.input=nil;job.key=nil;job.output=nil;job.encoded=nil;job.encodedKey=nil;void(^reply)(NSDictionary *);
    @synchronized(Gate()){NSString *late=[self check:job];if(late)code=late;reply=job.reply;job.reply=nil;if(self.owned[job.identifier]==job)[self.owned removeObjectForKey:job.identifier];[Physical()removeObject:job];}
    [self deliver:reply result:code?Failure(code):@{@"data":receipt?:NSNull.null}];
  }
}
- (void)dispose {@synchronized(Gate()){if(self.disposed)return;self.disposed=YES;for(CryptoJob *job in self.owned.allValues)if(!job.cancelled)job.cancelled=@"CANCELLED";}}
@end
