#import "MizarDownloadCheckpoints.h"
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#if MIZAR_RUST_FILE
#include "../../../plugins/file-processing/rust/include/mizar_file.h"
#endif
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
static const uint64_t CPMaximum=52428800,CPMetadata=16384;
static void CPFail(NSString *code){@throw [NSException exceptionWithName:code reason:@"Protected owned checkpoint work did not physically settle" userInfo:nil];}
typedef struct {
  CC_SHA256_CTX system;
#if MIZAR_RUST_FILE
  uint8_t state[MIZAR_FILE_STATE_BYTES];
  BOOL rust;
#endif
} CPPrefix;
static void CPPrefixInit(CPPrefix *prefix) {
#if MIZAR_RUST_FILE
  prefix->rust = mizar_file_sha_init(prefix->state) == 0;
  if (prefix->rust) return;
#endif
  CC_SHA256_Init(&prefix->system);
}
static void CPPrefixUpdate(CPPrefix *prefix, const uint8_t *bytes, size_t count) {
#if MIZAR_RUST_FILE
  if (prefix->rust) {
    if (mizar_file_update(prefix->state, bytes, count)) CPFail(@"MEDIA_ERROR");
    return;
  }
#endif
  CC_SHA256_Update(&prefix->system, bytes, (CC_LONG)count);
}
static void CPPrefixFinish(CPPrefix *prefix, uint8_t *digest) {
#if MIZAR_RUST_FILE
  if (prefix->rust) {
    if (mizar_file_finish(prefix->state, digest)) CPFail(@"MEDIA_ERROR");
    return;
  }
#endif
  CC_SHA256_Final(digest, &prefix->system);
}
static uint64_t CPNow(void){return (uint64_t)floor(NSDate.date.timeIntervalSince1970*1000);}
static uint64_t CPMonotonic(void){return (uint64_t)floor(NSProcessInfo.processInfo.systemUptime*1000);}
static BOOL CPNumber(id value,uint64_t low,uint64_t high){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]>=low&&[value doubleValue]<=high&&floor([value doubleValue])==[value doubleValue];}
static BOOL CPUUID(NSString *value){if(![value isKindOfClass:NSString.class])return NO;return [[NSRegularExpression regularExpressionWithPattern:@"\\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\z" options:0 error:NULL]firstMatchInString:value options:0 range:NSMakeRange(0,value.length)]!=nil;}
static NSData *CPBytes(NSString *value){if(![value isKindOfClass:NSString.class])CPFail(@"INVALID_ARGUMENT");NSData *bytes=[value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];if(!bytes)CPFail(@"INVALID_ARGUMENT");return bytes;}
static NSString *CPHex(const unsigned char *bytes){NSMutableString *value=[NSMutableString new];for(NSUInteger i=0;i<32;i++)[value appendFormat:@"%02x",bytes[i]];return value;}
static NSString *CPHash(NSString *value){NSData *data=CPBytes(value);unsigned char result[CC_SHA256_DIGEST_LENGTH];CC_SHA256(data.bytes,(CC_LONG)data.length,result);return CPHex(result);}
static BOOL CPSecretEqual(NSString *left,NSString *right){NSData *a=CPBytes(left),*b=CPBytes(right);if(a.length!=b.length)return NO;const uint8_t *x=a.bytes,*y=b.bytes;uint8_t difference=0;for(NSUInteger i=0;i<a.length;i++)difference|=x[i]^y[i];return difference==0;}
static NSString *CPToken(NSString *token){if(![token isKindOfClass:NSString.class]||token.length!=47||![token hasPrefix:@"dc1."])CPFail(@"INVALID_ARGUMENT");NSString *encoded=[[[token substringFromIndex:4]stringByReplacingOccurrencesOfString:@"-" withString:@"+"]stringByReplacingOccurrencesOfString:@"_" withString:@"/"];NSData *raw=[[NSData alloc]initWithBase64EncodedString:[encoded stringByAppendingString:@"="] options:0];if(raw.length!=32||![[raw base64EncodedStringWithOptions:0]isEqual:[encoded stringByAppendingString:@"="]])CPFail(@"INVALID_ARGUMENT");return token;}
static BOOL CPCredentials(NSURLRequest *request){for(NSString *name in request.allHTTPHeaderFields)if([@[@"authorization",@"proxy-authorization"]containsObject:name.lowercaseString])return YES;return NO;}
static BOOL CPCurrentCredentials(NSURLRequest *request){for(NSString *name in request.allHTTPHeaderFields)if([@[@"authorization",@"proxy-authorization"]containsObject:name.lowercaseString]&&[[request.allHTTPHeaderFields[name]stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet]length])return YES;return NO;}
static NSString *CPHeaders(NSURLRequest *request){NSMutableDictionary *headers=[NSMutableDictionary new];for(NSString *name in request.allHTTPHeaderFields){NSString *lower=name.lowercaseString;if([@[@"authorization",@"proxy-authorization",@"accept-encoding"]containsObject:lower])continue;if(headers[lower])CPFail(@"INVALID_ARGUMENT");headers[lower]=request.allHTTPHeaderFields[name];}NSMutableString *canonical=[NSMutableString new];for(NSString *name in [headers.allKeys sortedArrayUsingSelector:@selector(compare:)]){NSString *value=headers[name];[canonical appendFormat:@"%lu:%@%lu:%@",(unsigned long)CPBytes(name).length,name,(unsigned long)CPBytes(value).length,value];}return CPHash(canonical);}
static BOOL CPRegular(NSURL *path,struct stat *info){return lstat(path.fileSystemRepresentation,info)==0&&S_ISREG(info->st_mode)&&info->st_nlink==1&&info->st_size>=0;}
static void CPSingleClose(MizarDownloadCheckpointWork *work,int descriptor,BOOL known,const struct stat *identity){if(descriptor<0)return;struct stat current;if(!known||fstat(descriptor,&current)||current.st_ino!=identity->st_ino||current.st_dev!=identity->st_dev||close(descriptor)){work.unknown=YES;return;}[work.unknownDescriptors removeObject:@(descriptor)];}
@implementation MizarDownloadCheckpointHandle @end
@implementation MizarDownloadCheckpointWork @end
@interface MizarDownloadCheckpoints ()
@property(nonatomic,strong) MizarMediaRecovery *recovery;
@property(nonatomic,copy) NSString *productHash;
@property(nonatomic,copy) NSDictionary *(^vault)(NSString *,NSDictionary *);
@property(nonatomic) BOOL disposed;
@property(nonatomic,strong) NSMutableSet<MizarDownloadCheckpointWork *> *owned;
@end
static NSMutableSet<MizarDownloadCheckpointWork *> *CPPhysical(void){static NSMutableSet *set;static dispatch_once_t once;dispatch_once(&once,^{set=[NSMutableSet new];});return set;}
static NSMutableSet<NSString *> *CPKeys(void){static NSMutableSet *set;static dispatch_once_t once;dispatch_once(&once,^{set=[NSMutableSet new];});return set;}
@implementation MizarDownloadCheckpoints
- (instancetype)initWithRecovery:(MizarMediaRecovery *)recovery product:(NSString *)product vault:(NSDictionary *(^)(NSString *,NSDictionary *))vault{if((self=[super init])){if(!recovery||!product.length||!vault)CPFail(@"NOT_INITIALIZED");self.recovery=recovery;self.productHash=CPHash(product);self.vault=vault;self.owned=[NSMutableSet new];}return self;}
- (MizarDownloadCheckpointWork *)beginInternal:(NSDictionary *)args cleanup:(BOOL)cleanup{NSString *ns=args[@"namespace"],*identifier=args[@"requestId"];if(self.disposed&&!cleanup)CPFail(@"CANCELLED");if(![ns isKindOfClass:NSString.class]||ns.length>1024||![[NSRegularExpression regularExpressionWithPattern:@"\\Amizar:[^:]+:[^:]+:\\z" options:0 error:NULL]firstMatchInString:ns options:0 range:NSMakeRange(0,ns.length)]||![identifier isKindOfClass:NSString.class]||![[NSRegularExpression regularExpressionWithPattern:@"\\A[A-Za-z0-9_.:-]{1,160}\\z" options:0 error:NULL]firstMatchInString:identifier options:0 range:NSMakeRange(0,identifier.length)]||!CPNumber(args[@"timeout"],1,120000))CPFail(@"INVALID_ARGUMENT");MizarDownloadCheckpointWork *work=[MizarDownloadCheckpointWork new];work.cleanup=cleanup;work.retainer=self;work.identifier=identifier;work.namespaceValue=ns;work.deadline=CPMonotonic()+[args[@"timeout"]unsignedLongLongValue];@synchronized(CPPhysical()){if(CPPhysical().count>=4)CPFail(@"RESOURCE_EXHAUSTED");for(MizarDownloadCheckpointWork *old in CPPhysical())if([old.identifier isEqual:identifier])CPFail(@"INVALID_ARGUMENT");[CPPhysical() addObject:work];[self.owned addObject:work];}return work;}
- (MizarDownloadCheckpointWork *)begin:(NSDictionary *)arguments{return [self beginInternal:arguments cleanup:NO];}
- (MizarDownloadCheckpointWork *)beginCleanup:(NSDictionary *)arguments{return [self beginInternal:arguments cleanup:YES];}
- (NSUInteger)activeCount{@synchronized(CPPhysical()){return self.owned.count;}}
- (BOOL)cancel:(NSString *)identifier namespace:(NSString *)namespaceValue{@synchronized(CPPhysical()){for(MizarDownloadCheckpointWork *work in self.owned)if([work.identifier isEqual:identifier]&&[work.namespaceValue isEqual:namespaceValue]){work.cancelled=YES;return YES;}return NO;}}
- (void)check:(MizarDownloadCheckpointWork *)work{if(work.unknown)CPFail(@"MEDIA_ERROR");if(!work.cleanup&&(work.cancelled||self.disposed))CPFail(@"CANCELLED");if(CPMonotonic()>=work.deadline)CPFail(@"TIMEOUT");}
- (id)vaultValue:(NSString *)action args:(NSDictionary *)args{NSDictionary *outer=self.vault(action,args);if(![outer isKindOfClass:NSDictionary.class]||outer[@"error"]||!outer[@"data"])CPFail(@"STORAGE_ERROR");return outer[@"data"]==NSNull.null?nil:outer[@"data"];}
- (NSArray *)list:(MizarDownloadCheckpointWork *)work{NSDictionary *value=[self vaultValue:@"list" args:@{@"namespace":work.namespaceValue}];if(![value isKindOfClass:NSDictionary.class]||value.count!=3||![value[@"purpose"]isEqual:@"download-checkpoint-v1"]||![value[@"namespaceHash"]isEqual:CPHash(work.namespaceValue)]||![value[@"entries"]isKindOfClass:NSArray.class]||[value[@"entries"]count]>16)CPFail(@"STORAGE_ERROR");return value[@"entries"];}
- (NSDictionary *)protectedRead:(MizarDownloadCheckpointWork *)work identifier:(NSString *)identifier{NSDictionary *outer=[self vaultValue:@"get" args:@{@"namespace":work.namespaceValue,@"key":identifier}];if(![outer isKindOfClass:NSDictionary.class]||outer.count!=3||![outer[@"purpose"]isEqual:@"download-checkpoint-v1"]||![outer[@"namespaceHash"]isEqual:CPHash(work.namespaceValue)]||![outer[@"valueJson"]isKindOfClass:NSString.class])CPFail(@"STORAGE_ERROR");NSDictionary *value=[NSJSONSerialization JSONObjectWithData:CPBytes(outer[@"valueJson"]) options:0 error:NULL];if(![value isKindOfClass:NSDictionary.class])CPFail(@"STORAGE_ERROR");return value;}
- (void)put:(MizarDownloadCheckpointHandle *)handle{NSData *data=[NSJSONSerialization dataWithJSONObject:handle.record options:NSJSONWritingWithoutEscapingSlashes error:NULL];if(!data||data.length>16384)CPFail(@"STORAGE_ERROR");if([self vaultValue:@"put" args:@{@"namespace":handle.namespaceValue,@"key":handle.record[@"checkpointId"],@"valueJson":[[NSString alloc]initWithData:data encoding:NSUTF8StringEncoding]}])CPFail(@"STORAGE_ERROR");}
- (void)lockKey:(MizarDownloadCheckpointWork *)work identifier:(NSString *)identifier{NSString *key=[CPHash(work.namespaceValue)stringByAppendingString:identifier];@synchronized(CPPhysical()){if([CPKeys()containsObject:key])CPFail(@"RESOURCE_EXHAUSTED");[CPKeys()addObject:key];work.lockedKey=key;}work.handle.record[@"checkpointId"]=identifier;}
- (NSDictionary *)capabilities:(MizarDownloadCheckpointWork *)work{[self check:work];[self list:work];[self maintain:work];MizarMediaUsage usage=self.recovery.usage;if(usage.blocked)CPFail(@"STORAGE_ERROR");return @{@"version":@1,@"save":@YES,@"restore":@YES,@"release":@YES,@"source":@"ios-owned-checkpoint",@"scope":@"process-restart",@"authentication":@"os-vault",@"background":@NO,@"maxCheckpoints":@16,@"maxFileBytes":@(CPMaximum),@"metadataReservationBytes":@(CPMetadata),@"defaultTtlMs":@900000,@"maxTtlMs":@3600000,@"maxPhysicalTasks":@4};}
- (void)copy:(MizarDownloadCheckpointWork *)work from:(NSURL *)source to:(NSURL *)target bytes:(uint64_t)bytes inode:(uint64_t)inode device:(uint64_t)device expectedHash:(NSString *)expected{
  struct stat original,opened={0},output={0};if(!CPRegular(source,&original)||original.st_size!=(int64_t)bytes||(inode&&(uint64_t)original.st_ino!=inode)||(inode&&(uint64_t)original.st_dev!=device))CPFail(@"MEDIA_ERROR");if(!work.unknownDescriptors)work.unknownDescriptors=[NSMutableArray new];int input=open(source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW),destination=-1;BOOL valid=NO,inputKnown=NO,outputKnown=NO;if(input>=0)[work.unknownDescriptors addObject:@(input)];CPPrefix hash;CPPrefixInit(&hash);
@try{if(input<0||fstat(input,&opened)||!S_ISREG(opened.st_mode)||opened.st_nlink!=1||opened.st_ino!=original.st_ino||opened.st_dev!=original.st_dev||opened.st_size!=original.st_size)CPFail(@"MEDIA_ERROR");inputKnown=YES;destination=open(target.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(destination>=0)[work.unknownDescriptors addObject:@(destination)];if(destination<0||fstat(destination,&output)||!S_ISREG(output.st_mode)||output.st_nlink!=1||output.st_size)CPFail(@"MEDIA_ERROR");outputKnown=YES;work.createdOutput=target;work.outputInode=(uint64_t)output.st_ino;work.outputDevice=(uint64_t)output.st_dev;uint8_t buffer[32768];uint64_t offset=0;while(offset<bytes){[self check:work];ssize_t readCount=read(input,buffer,(size_t)MIN(sizeof(buffer),bytes-offset));if(readCount<=0)CPFail(@"MEDIA_ERROR");CPPrefixUpdate(&hash,buffer,(size_t)readCount);ssize_t written=0;while(written<readCount){ssize_t count=write(destination,buffer+written,(size_t)(readCount-written));if(count<=0)CPFail(@"MEDIA_ERROR");written+=count;}offset+=(uint64_t)readCount;}uint8_t extra;if(read(input,&extra,1)!=0||fsync(destination))CPFail(@"MEDIA_ERROR");unsigned char digest[36];CPPrefixFinish(&hash,digest);NSString *actual=CPHex(digest);if(expected&&!CPSecretEqual(actual,expected))CPFail(@"MEDIA_ERROR");if(work.handle&&!expected)work.handle.record[@"prefixHash"]=actual;valid=YES;}
  @finally{CPSingleClose(work,destination,outputKnown,&output);CPSingleClose(work,input,inputKnown,&opened);/* Initial identity/close unknown keeps each original descriptor and work slot; never close it twice. */}
  if(!valid||work.unknown)CPFail(@"MEDIA_ERROR");struct stat after;if(!CPRegular(source,&after)||after.st_ino!=original.st_ino||after.st_dev!=original.st_dev||after.st_size!=original.st_size||!CPRegular(target,&after)||after.st_ino!=output.st_ino||after.st_dev!=output.st_dev||after.st_size!=(int64_t)bytes)CPFail(@"MEDIA_ERROR");
}
- (MizarDownloadCheckpointHandle *)prepareSave:(MizarDownloadCheckpointWork *)work binding:(NSString *)binding ttl:(uint64_t)ttl request:(NSURLRequest *)request maximum:(uint64_t)maximum received:(uint64_t)received total:(uint64_t)total etag:(NSString *)etag part:(NSURL *)part {
  [self check:work];
  [self maintain:work];
  NSCharacterSet *controls=[NSCharacterSet characterSetWithRange:NSMakeRange(0,32)];
  if(!binding.length||![[binding stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet]length]||[binding rangeOfCharacterFromSet:controls].location!=NSNotFound||CPBytes(binding).length>256||ttl<1000||ttl>3600000||!received||received>=total||total>maximum||maximum>CPMaximum||!etag.length||![request.HTTPMethod isEqual:@"GET"])CPFail(@"INVALID_ARGUMENT");
  if([self list:work].count>=16)CPFail(@"RESOURCE_EXHAUSTED");
  MizarDownloadCheckpointHandle *handle=[MizarDownloadCheckpointHandle new];
  handle.fresh=YES;handle.namespaceValue=work.namespaceValue;handle.record=[NSMutableDictionary new];work.handle=handle;
  NSString *identifier=NSUUID.UUID.UUIDString.lowercaseString;handle.record[@"checkpointId"]=identifier;
  [self lockKey:work identifier:identifier];
  handle.owner=[self.recovery createCheckpointOwner:CPHash(work.namespaceValue)];
  if(!handle.owner||![handle.owner reserve:identifier bytes:maximum+CPMetadata])CPFail(@"RESOURCE_EXHAUSTED");
  handle.part=[handle.owner.directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.part",identifier]];
  struct stat source;if(!CPRegular(part,&source))CPFail(@"MEDIA_ERROR");
  [self copy:work from:part to:handle.part bytes:received inode:(uint64_t)source.st_ino device:(uint64_t)source.st_dev expectedHash:nil];
  struct stat output;if(!CPRegular(handle.part,&output)||![handle.owner commit:identifier url:handle.part])CPFail(@"MEDIA_ERROR");
  NSMutableData *entropy=[NSMutableData dataWithLength:32];
  if(SecRandomCopyBytes(kSecRandomDefault,32,entropy.mutableBytes)!=errSecSuccess)CPFail(@"SYSTEM_ERROR");
  NSString *encoded=[entropy base64EncodedStringWithOptions:0];
  handle.token=[@"dc1."stringByAppendingString:[[[encoded stringByReplacingOccurrencesOfString:@"+" withString:@"-"]stringByReplacingOccurrencesOfString:@"/" withString:@"_"]stringByReplacingOccurrencesOfString:@"=" withString:@""]];
  memset(entropy.mutableBytes,0,entropy.length);
  uint64_t now=CPNow();NSString *prefix=handle.record[@"prefixHash"];
  handle.record=[@{@"format":@"MIZAR-DOWNLOAD-CHECKPOINT-2",@"checkpointId":identifier,@"namespaceHash":CPHash(work.namespaceValue),@"productHash":self.productHash,@"ownerId":handle.owner.ownerId,@"resourceId":identifier,@"bindingHash":CPHash(binding),@"urlHash":CPHash(request.URL.absoluteString),@"headersHash":CPHeaders(request),@"hadCredentials":@(CPCredentials(request)),@"maximumBytes":@(maximum),@"receivedBytes":@(received),@"totalBytes":@(total),@"strongETag":etag,@"prefixHash":prefix,@"fileInode":[NSString stringWithFormat:@"%llu",(unsigned long long)output.st_ino],@"fileDevice":[NSString stringWithFormat:@"%llu",(unsigned long long)output.st_dev],@"createdAt":@(now),@"expiresAt":@(now+ttl),@"chargedBytes":@(maximum+CPMetadata),@"tokenHash":CPHash(handle.token),@"state":@"preparing",@"claimEpoch":NSNull.null,@"claimOwnerId":NSNull.null,@"claimResourceId":NSNull.null,@"revision":@0}mutableCopy];
  [self put:handle];[self check:work];return handle;
}
- (NSDictionary *)commitSave:(MizarDownloadCheckpointWork *)work{MizarDownloadCheckpointHandle *handle=work.handle;if(!handle||![handle.record[@"state"]isEqual:@"preparing"])CPFail(@"STORAGE_ERROR");handle.record[@"state"]=@"ready";handle.record[@"revision"]=@1;[self put:handle];[self closeLease:work handle:handle];return @{@"token":handle.token,@"expiresAt":handle.record[@"expiresAt"],@"receivedBytes":handle.record[@"receivedBytes"],@"totalBytes":handle.record[@"totalBytes"],@"maxBytes":handle.record[@"maximumBytes"],@"source":@"ios-owned-checkpoint"};}
- (NSDictionary *)protectedHashRead:(NSString *)namespaceHash identifier:(NSString *)identifier {
  NSDictionary *outer=[self vaultValue:@"get" args:@{@"namespaceHash":namespaceHash,@"key":identifier}];
  if(![outer isKindOfClass:NSDictionary.class]||outer.count!=3||![outer[@"purpose"]isEqual:@"download-checkpoint-v1"]||![outer[@"namespaceHash"]isEqual:namespaceHash]||![outer[@"valueJson"]isKindOfClass:NSString.class])CPFail(@"STORAGE_ERROR");
  NSDictionary *record=[NSJSONSerialization JSONObjectWithData:CPBytes(outer[@"valueJson"]) options:0 error:NULL];
  if(![MizarMediaRecovery isValidCheckpointRecord:record namespaceHash:namespaceHash checkpointId:identifier])CPFail(@"STORAGE_ERROR");return record;
}
- (MizarDownloadCheckpointHandle *)adopt:(MizarDownloadCheckpointWork *)work namespaceHash:(NSString *)namespaceHash identifier:(NSString *)identifier token:(NSString *)token {
  NSString *key=[namespaceHash stringByAppendingString:identifier];
  @synchronized(CPPhysical()){if([CPKeys()containsObject:key])CPFail(@"RESOURCE_EXHAUSTED");[CPKeys()addObject:key];work.lockedKey=key;}
  MizarDownloadCheckpointHandle *handle=[MizarDownloadCheckpointHandle new];handle.namespaceValue=work.namespaceValue;handle.namespaceHash=namespaceHash;handle.hashed=![namespaceHash isEqual:CPHash(work.namespaceValue)];handle.token=token;work.handle=handle;
  NSDictionary *(^read)(NSString *,NSString *)=^NSDictionary *(NSString *ns,NSString *idValue){
    if(![ns isEqual:namespaceHash])CPFail(@"STORAGE_ERROR");
    NSDictionary *record=handle.hashed?[self protectedHashRead:ns identifier:idValue]:[self protectedRead:work identifier:idValue];
    if(![MizarMediaRecovery isValidCheckpointRecord:record namespaceHash:ns checkpointId:idValue]||![record[@"productHash"]isEqual:self.productHash])CPFail(@"STORAGE_ERROR");handle.record=[record mutableCopy];return record;
  };
  NSDictionary *proof=read(namespaceHash,identifier);
  if([proof[@"state"]isEqual:@"retiring"]&&[self.recovery isOwnerFullyRetired:proof[@"ownerId"]]){handle.retiredOwner=YES;handle.leaseClosed=YES;return handle;}
  handle.owner=[self.recovery adoptCheckpoint:namespaceHash checkpointId:identifier readProtected:read];
  if(!handle.owner&&[proof[@"state"]isEqual:@"retiring"]){handle.owner=[self.recovery adoptRetiringCheckpoint:namespaceHash checkpointId:identifier readProtected:read];if(handle.owner)handle.payloadRetired=YES;}
  if(!handle.owner)CPFail(@"STORAGE_ERROR");
  if(!handle.payloadRetired)handle.part=[handle.owner.directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.part",identifier]];return handle;
}
- (MizarDownloadCheckpointHandle *)read:(MizarDownloadCheckpointWork *)work token:(NSString *)token {
  CPToken(token);[self check:work];NSString *secretHash=CPHash(token),*identifier=nil;
  for(NSDictionary *entry in [self list:work]){if(![entry isKindOfClass:NSDictionary.class]||entry.count!=2||!CPUUID(entry[@"key"])||![entry[@"valueJson"]isKindOfClass:NSString.class])CPFail(@"STORAGE_ERROR");NSDictionary *record=[NSJSONSerialization JSONObjectWithData:CPBytes(entry[@"valueJson"]) options:0 error:NULL];if([record[@"tokenHash"]isKindOfClass:NSString.class]&&CPSecretEqual(record[@"tokenHash"],secretHash)){if(identifier)CPFail(@"STORAGE_ERROR");identifier=entry[@"key"];}}
  if(!identifier)return nil;MizarDownloadCheckpointHandle *handle=[self adopt:work namespaceHash:CPHash(work.namespaceValue) identifier:identifier token:token];if(!CPSecretEqual(handle.record[@"tokenHash"],secretHash))CPFail(@"INVALID_ARGUMENT");return handle;
}
- (void)maintain:(MizarDownloadCheckpointWork *)work {
  NSMutableSet *names=[NSMutableSet setWithArray:[self.recovery checkpointNamespaceHashes] ?: @[]];[names addObject:CPHash(work.namespaceValue)];
  if(names.count>128)CPFail(@"STORAGE_ERROR");NSUInteger inspected=0;
  for(NSString *namespaceHash in [names.allObjects sortedArrayUsingSelector:@selector(compare:)]){
    [self check:work];NSDictionary *list=[self vaultValue:@"list" args:@{@"namespaceHash":namespaceHash}];
    if(![list isKindOfClass:NSDictionary.class]||list.count!=3||![list[@"purpose"]isEqual:@"download-checkpoint-v1"]||![list[@"namespaceHash"]isEqual:namespaceHash]||![list[@"entries"]isKindOfClass:NSArray.class]||[list[@"entries"]count]>16)CPFail(@"STORAGE_ERROR");
    for(NSDictionary *entry in list[@"entries"]){
      if(++inspected>2048)CPFail(@"RESOURCE_EXHAUSTED");[self check:work];
      if(![entry isKindOfClass:NSDictionary.class]||entry.count!=2||!CPUUID(entry[@"key"])||![entry[@"valueJson"]isKindOfClass:NSString.class])CPFail(@"STORAGE_ERROR");
      NSDictionary *record=[NSJSONSerialization JSONObjectWithData:CPBytes(entry[@"valueJson"]) options:0 error:NULL];
      if(![MizarMediaRecovery isValidCheckpointRecord:record namespaceHash:namespaceHash checkpointId:entry[@"key"]]||![record[@"productHash"]isEqual:self.productHash])CPFail(@"STORAGE_ERROR");
      uint64_t now=CPNow();BOOL retiring=[record[@"state"]isEqual:@"retiring"];
      if(!retiring&&(now<[record[@"createdAt"]unsignedLongLongValue]||now<[record[@"expiresAt"]unsignedLongLongValue]))continue;
      if([record[@"state"]isEqual:@"claimed"]&&([record[@"claimEpoch"]isEqual:self.recovery.processEpoch]||![self.recovery isOwnerFullyRetired:record[@"claimOwnerId"]]))continue;
      NSString *lock=[namespaceHash stringByAppendingString:entry[@"key"]];@synchronized(CPPhysical()){if([CPKeys()containsObject:lock])continue;}
      MizarDownloadCheckpointHandle *handle=[self adopt:work namespaceHash:namespaceHash identifier:entry[@"key"] token:nil];
      [self release:work handle:handle];[self closeLease:work handle:handle];
      @synchronized(CPPhysical()){[CPKeys()removeObject:work.lockedKey];work.lockedKey=nil;}work.handle=nil;
    }
  }
}
- (void)verifyRestore:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle binding:(NSString *)binding request:(NSURLRequest *)request maximum:(uint64_t)maximum refreshCredentials:(BOOL)refresh{[self check:work];NSDictionary *record=handle.record;uint64_t now=CPNow();if(!binding.length||CPBytes(binding).length>256||![record[@"bindingHash"]isEqual:CPHash(binding)]||![record[@"urlHash"]isEqual:CPHash(request.URL.absoluteString)]||![record[@"headersHash"]isEqual:CPHeaders(request)]||[record[@"maximumBytes"]unsignedLongLongValue]!=maximum||now<[record[@"createdAt"]unsignedLongLongValue]||now>=[record[@"expiresAt"]unsignedLongLongValue]||(!refresh&&CPCredentials(request))||([record[@"hadCredentials"]boolValue]&&(!refresh||!CPCurrentCredentials(request))))CPFail(@"INVALID_ARGUMENT");if([record[@"state"]isEqual:@"claimed"]){if([record[@"claimEpoch"]isEqual:self.recovery.processEpoch]||![self.recovery isOwnerFullyRetired:record[@"claimOwnerId"]])CPFail(@"RESOURCE_EXHAUSTED");[self restoreClaim:work handle:handle];}if(![handle.record[@"state"]isEqual:@"ready"])CPFail(@"INVALID_ARGUMENT");}
- (void)claim:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle owner:(NSString *)owner resource:(NSString *)resource{[self check:work];if(!CPUUID(owner)||!CPUUID(resource))CPFail(@"MEDIA_ERROR");handle.record[@"state"]=@"claimed";handle.record[@"claimEpoch"]=self.recovery.processEpoch;handle.record[@"claimOwnerId"]=owner;handle.record[@"claimResourceId"]=resource;handle.record[@"revision"]=@([handle.record[@"revision"]unsignedLongLongValue]+1);[self put:handle];}
- (void)restoreClaim:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle{handle.record[@"state"]=@"ready";handle.record[@"claimEpoch"]=NSNull.null;handle.record[@"claimOwnerId"]=NSNull.null;handle.record[@"claimResourceId"]=NSNull.null;handle.record[@"revision"]=@([handle.record[@"revision"]unsignedLongLongValue]+1);[self put:handle];}
- (void)release:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle {
  NSString *namespaceHash=handle.record[@"namespaceHash"],*identifier=handle.record[@"checkpointId"];
  if(![handle.record[@"state"]isEqual:@"retiring"]){
    uint64_t revision=[handle.record[@"revision"]unsignedLongLongValue];if(revision>=9007199254740991ULL)CPFail(@"STORAGE_ERROR");
    if([self vaultValue:@"markRetiring" args:@{@"namespaceHash":namespaceHash,@"key":identifier,@"expectedRevision":@(revision)}])CPFail(@"STORAGE_ERROR");
    handle.record[@"state"]=@"retiring";handle.record[@"revision"]=@(revision+1);
  }
  if(!handle.retiredOwner&&![handle.owner release:identifier url:handle.payloadRetired?nil:handle.part]){work.unknown=YES;CPFail(@"MEDIA_ERROR");}
  NSDictionary *removed=[self vaultValue:@"remove" args:handle.hashed?@{@"namespaceHash":namespaceHash,@"key":identifier}:@{@"namespace":handle.namespaceValue,@"key":identifier}];
  if(![removed isKindOfClass:NSDictionary.class]||removed.count!=1||![removed[@"removed"]isEqual:@YES]){work.unknown=YES;CPFail(@"STORAGE_ERROR");}
  [self closeLease:work handle:handle];
}
- (void)closeLease:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle{if(handle.leaseClosed)return;if(handle.retiredOwner){handle.leaseClosed=YES;return;}if(![handle.owner closeCheckpointLease]){work.unknown=YES;CPFail(@"MEDIA_ERROR");}handle.leaseClosed=YES;}
- (void)abortFresh:(MizarDownloadCheckpointWork *)work{MizarDownloadCheckpointHandle *handle=work.handle;if(!handle.fresh||work.unknown||!handle.owner)return;NSString *identifier=handle.record[@"checkpointId"];NSURL *payload=nil;struct stat info;if(handle.part){int status=lstat(handle.part.fileSystemRepresentation,&info);if(status==0){if(![work.createdOutput.path isEqual:handle.part.path]||!S_ISREG(info.st_mode)||info.st_nlink!=1||(uint64_t)info.st_ino!=work.outputInode||(uint64_t)info.st_dev!=work.outputDevice||![handle.owner commit:identifier url:handle.part]){work.unknown=YES;CPFail(@"MEDIA_ERROR");}payload=handle.part;}else if(errno!=ENOENT){work.unknown=YES;CPFail(@"MEDIA_ERROR");}}if(![handle.owner release:identifier url:payload]){work.unknown=YES;CPFail(@"MEDIA_ERROR");}if(handle.record.count==26){NSDictionary *receipt=[self vaultValue:@"remove" args:@{@"namespace":handle.namespaceValue,@"key":identifier}];if(![receipt isKindOfClass:NSDictionary.class]||![receipt[@"removed"]isEqual:@YES]){work.unknown=YES;CPFail(@"STORAGE_ERROR");}}[self closeLease:work handle:handle];}
- (BOOL)finish:(MizarDownloadCheckpointWork *)work{if(work.unknown)return NO;@try{if(work.handle.owner&&!work.handle.leaseClosed)[self closeLease:work handle:work.handle];}@catch(__unused NSException *error){work.unknown=YES;return NO;}@synchronized(CPPhysical()){if(work.lockedKey)[CPKeys()removeObject:work.lockedKey];work.lockedKey=nil;[CPPhysical()removeObject:work];[self.owned removeObject:work];}return YES;}
- (void)dispose{self.disposed=YES;@synchronized(CPPhysical()){for(MizarDownloadCheckpointWork *work in self.owned)work.cancelled=YES;}}
@end
#pragma clang diagnostic pop
