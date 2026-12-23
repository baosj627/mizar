#import "MizarEncryptedStorageMaintenance.h"
#import "MizarMmkvStorage.h"
#import "MizarStorageMigration.h"
#import <MMKV/MMKV.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <dirent.h>

static NSString *EMNHash(NSData *bytes) { unsigned char hash[CC_SHA256_DIGEST_LENGTH];CC_SHA256(bytes.bytes,(CC_LONG)bytes.length,hash);NSMutableString *out=[NSMutableString new];for(NSUInteger i=0;i<sizeof(hash);i++)[out appendFormat:@"%02x",hash[i]];return out; }
static BOOL EMNFailure(NSError **error,BOOL physical) {
  // A later ordinary failure cannot erase an earlier unknown physical close.
  if(error&&(!*error||![(*error).domain isEqual:MizarEncryptedMaintenancePhysicalUnknown]))*error=[NSError errorWithDomain:physical?MizarEncryptedMaintenancePhysicalUnknown:@"MizarEncryptedMaintenanceIO" code:1 userInfo:nil];return NO;
}
static NSMutableSet<NSNumber *> *EMNUnknownDescriptors;
static BOOL EMNClose(int fd,NSError **error) {
  if(close(fd)==0)return YES;
  @synchronized(MizarEncryptedStorageMaintenance.class){if(!EMNUnknownDescriptors)EMNUnknownDescriptors=[NSMutableSet new];[EMNUnknownDescriptors addObject:@(fd)];}
  // Retain the raw unknown descriptor identity; never retry close or allow the
  // logical owner to refund. A process restart, not disposal, ends this state.
  return EMNFailure(error,YES);
}
static BOOL EMNDir(NSString *path,BOOL create,NSError **error) {
  struct stat state;
  if(lstat(path.fileSystemRepresentation,&state)!=0){if(errno!=ENOENT||!create)return EMNFailure(error,NO);if(mkdir(path.fileSystemRepresentation,0700)!=0)return EMNFailure(error,NO);if(lstat(path.fileSystemRepresentation,&state)!=0)return EMNFailure(error,NO);}
  // The legacy root was created by the original host; sandbox ownership and no
  // group/world writes are required. Newly owned maintenance dirs use 0700.
  if(!S_ISDIR(state.st_mode)||state.st_uid!=getuid()||(state.st_mode&0022)!=0)return EMNFailure(error,NO);return YES;
}
static BOOL EMNSyncDirectory(NSString *path,NSError **error) {
  int fd=open(path.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);if(fd<0)return EMNFailure(error,NO);BOOL synced=fsync(fd)==0;BOOL closed=EMNClose(fd,error);return synced&&closed?YES:(closed?EMNFailure(error,NO):NO);
}
static NSDictionary *EMNFile(NSString *path,BOOL sync,NSError **error) {
  int fd=open(path.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);if(fd<0){EMNFailure(error,NO);return nil;}
  struct stat before,after;BOOL valid=fstat(fd,&before)==0&&S_ISREG(before.st_mode)&&before.st_uid==getuid()&&before.st_nlink==1&&(before.st_mode&0077)==0&&before.st_size>0&&before.st_size<=67108864;
  CC_SHA256_CTX hash;CC_SHA256_Init(&hash);unsigned char buffer[32768];off_t total=0;
  while(valid){ssize_t readCount=read(fd,buffer,sizeof(buffer));if(readCount<0){if(errno==EINTR)continue;valid=NO;break;}if(!readCount)break;total+=readCount;if(total>before.st_size){valid=NO;break;}CC_SHA256_Update(&hash,buffer,(CC_LONG)readCount);}
  valid=valid&&total==before.st_size&&fstat(fd,&after)==0&&S_ISREG(after.st_mode)&&after.st_uid==getuid()&&after.st_nlink==1&&(after.st_mode&0077)==0&&after.st_dev==before.st_dev&&after.st_ino==before.st_ino&&after.st_size==before.st_size&&after.st_mtimespec.tv_sec==before.st_mtimespec.tv_sec&&after.st_mtimespec.tv_nsec==before.st_mtimespec.tv_nsec&&after.st_ctimespec.tv_sec==before.st_ctimespec.tv_sec&&after.st_ctimespec.tv_nsec==before.st_ctimespec.tv_nsec;
  if(valid&&sync)valid=fsync(fd)==0;unsigned char digest[CC_SHA256_DIGEST_LENGTH];CC_SHA256_Final(digest,&hash);
  if(!EMNClose(fd,error))return nil;if(!valid){EMNFailure(error,NO);return nil;}NSMutableString *text=[NSMutableString new];for(NSUInteger i=0;i<sizeof(digest);i++)[text appendFormat:@"%02x",digest[i]];return @{@"bytes":@((unsigned long long)total),@"sha256":text};
}
@interface MizarEncryptedMaintenanceNativePort : NSObject<MizarEncryptedMaintenancePort>
@property(nonatomic,copy) NSString *root;
@property(nonatomic,copy) NSString *base;
@property(nonatomic,copy) NSString *slot;
@property(nonatomic,copy) NSString *service;
@property(nonatomic,copy) NSString *account;
@property(nonatomic,copy) NSString *namespace;
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic) BOOL applicationIdentityValid;
@property(nonatomic,strong) MMKV *unknownMMKV;
@end
@implementation MizarEncryptedMaintenanceNativePort
- (NSMutableDictionary *)query {
  return [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,(__bridge id)kSecAttrService:self.service,(__bridge id)kSecAttrAccount:self.account,(__bridge id)kSecAttrSynchronizable:@NO}mutableCopy];
}
- (NSData *)protectedState:(NSError **)error {
  if(!self.applicationIdentityValid){EMNFailure(error,NO);return nil;}
  NSMutableDictionary *query=[self query];query[(__bridge id)kSecReturnData]=@YES;query[(__bridge id)kSecMatchLimit]=(__bridge id)kSecMatchLimitOne;CFTypeRef result=NULL;
  OSStatus status=SecItemCopyMatching((__bridge CFDictionaryRef)query,&result);id bytes=CFBridgingRelease(result);if(status==errSecItemNotFound)return nil;
  if(status!=errSecSuccess||![bytes isKindOfClass:NSData.class]||[bytes length]>65536){EMNFailure(error,NO);return nil;}return bytes;
}
- (BOOL)replaceProtectedState:(NSData *)next expected:(NSData *)previous error:(NSError **)error {
  if(!self.applicationIdentityValid)return EMNFailure(error,NO);
  // The original host has one process-owned serial storage queue and MMKVSingleProcess.
  // This is a protected-item CAS in that process, NOT a cross-process/hardware counter.
  NSError *readError=nil;NSData *current=[self protectedState:&readError];if(readError||!((!previous&&!current)||[current isEqual:previous]))return EMNFailure(error,NO);
  NSMutableDictionary *query=[self query];NSDictionary *attributes=@{(__bridge id)kSecValueData:next,(__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly};
  OSStatus status;if(previous)status=SecItemUpdate((__bridge CFDictionaryRef)query,(__bridge CFDictionaryRef)attributes);else{[query addEntriesFromDictionary:attributes];status=SecItemAdd((__bridge CFDictionaryRef)query,NULL);}
  NSData *actual=[self protectedState:&readError];if(!readError&&[actual isEqual:next])return YES; // Readback disambiguates a successful physical write.
  (void)status;return EMNFailure(error,NO);
}
- (BOOL)installationExists:(NSError **)error {
  struct stat state;if(lstat(self.base.fileSystemRepresentation,&state)==0)return YES;if(errno==ENOENT)return NO;return EMNFailure(error,NO);
}
- (BOOL)installation:(NSString *)identity create:(BOOL)create error:(NSError **)error {
  if(!EMNDir(self.root,NO,error))return NO;
  NSString *parent=[self.root stringByAppendingPathComponent:@"encrypted-maintenance-v1"];
  if(!EMNDir(parent,create,error)||!EMNDir(self.base,create,error))return NO;
  NSString *marker=[self.base stringByAppendingPathComponent:@"installation"];
  NSData *expected=[[NSString stringWithFormat:@"MIZAR-ENCRYPTED-INSTALLATION-1\n%@\n%@\n",self.account,identity]dataUsingEncoding:NSASCIIStringEncoding];
  int fd=open(marker.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);
  if(fd<0&&errno==ENOENT&&create){
    fd=open(marker.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(fd<0)return EMNFailure(error,NO);const unsigned char *cursor=expected.bytes;NSUInteger remaining=expected.length;BOOL valid=YES;
    while(remaining){ssize_t count=write(fd,cursor,remaining);if(count<0&&errno==EINTR)continue;if(count<=0){valid=NO;break;}cursor+=count;remaining-=(NSUInteger)count;}
    valid=valid&&fsync(fd)==0;BOOL closed=EMNClose(fd,error);if(!closed)return NO;if(!valid)return EMNFailure(error,NO);
    if(!EMNSyncDirectory(self.base,error)||!EMNSyncDirectory(parent,error)||!EMNSyncDirectory(self.root,error))return NO;fd=open(marker.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);
  }
  if(fd<0)return EMNFailure(error,NO);struct stat state;BOOL valid=fstat(fd,&state)==0&&S_ISREG(state.st_mode)&&state.st_uid==getuid()&&state.st_nlink==1&&(state.st_mode&0077)==0&&state.st_size==(off_t)expected.length;
  NSMutableData *actual=[NSMutableData dataWithLength:expected.length];NSUInteger offset=0;while(valid&&offset<actual.length){ssize_t count=read(fd,(unsigned char *)actual.mutableBytes+offset,actual.length-offset);if(count<0&&errno==EINTR)continue;if(count<=0){valid=NO;break;}offset+=(NSUInteger)count;}
  if(!EMNClose(fd,error))return NO;return valid&&[actual isEqual:expected]?YES:EMNFailure(error,NO);
}
- (NSString *)rootForLocation:(NSString *)location error:(NSError **)error {
  if([location isEqual:@"original"])return EMNDir(self.root,NO,error)?self.root:nil;
  if(![location isKindOfClass:NSString.class]||location.length!=38||(![location hasPrefix:@"b:"]&&![location hasPrefix:@"g:"])||[[location substringFromIndex:2]rangeOfString:@"\\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\z" options:NSRegularExpressionSearch].location==NSNotFound){EMNFailure(error,NO);return nil;}
  if(!EMNDir(self.base,NO,error))return nil;return [self.base stringByAppendingPathComponent:[NSString stringWithFormat:@"%@-%@",[location hasPrefix:@"b:"]?@"backup":@"generation",[location substringFromIndex:2]]];
}
- (BOOL)prepareLocation:(NSString *)location error:(NSError **)error {
  if([location isEqual:@"original"])return EMNFailure(error,NO);NSString *path=[self rootForLocation:location error:error];if(!path)return NO;struct stat state;if(lstat(path.fileSystemRepresentation,&state)==0||errno!=ENOENT)return EMNFailure(error,NO);
  return EMNDir(path,YES,error)&&EMNSyncDirectory(self.base,error);
}
- (NSDictionary *)pairAt:(NSString *)location error:(NSError **)error {
  NSString *root=[self rootForLocation:location error:error];if(!root||!EMNDir(root,NO,error))return nil;
  NSString *path=[root stringByAppendingPathComponent:self.slot];NSDictionary *data=EMNFile(path,YES,error);if(!data)return nil;NSDictionary *crc=EMNFile([path stringByAppendingString:@".crc"],YES,error);if(!crc)return nil;
  if([data[@"bytes"]unsignedLongLongValue]+[crc[@"bytes"]unsignedLongLongValue]>67108864){EMNFailure(error,NO);return nil;}
  if(!EMNSyncDirectory(root,error))return nil;return @{@"data":data,@"crc":crc};
}
- (BOOL)backupFrom:(NSString *)location to:(NSString *)backup error:(NSError **)error {
  if(![backup hasPrefix:@"b:"]&&![backup hasPrefix:@"g:"])return EMNFailure(error,NO);NSString *source=[self rootForLocation:location error:error],*destination=[self rootForLocation:backup error:error];if(!source||!destination||!EMNDir(source,NO,error)||!EMNDir(destination,NO,error))return NO;
  if(![self pairAt:location error:error])return NO;
  @try{if(![MMKV backupOneMMKV:self.slot rootPath:source toDirectory:destination])return EMNFailure(error,NO);}@catch(__unused NSException *exception){return EMNFailure(error,YES);}return YES;
}
- (BOOL)restoreFrom:(NSString *)backup to:(NSString *)generation error:(NSError **)error {
  if(![backup hasPrefix:@"b:"]||![generation hasPrefix:@"g:"])return EMNFailure(error,NO);NSString *source=[self rootForLocation:backup error:error],*destination=[self rootForLocation:generation error:error];if(!source||!destination||!EMNDir(source,NO,error)||!EMNDir(destination,NO,error))return NO;
  @try{if(![MMKV restoreOneMMKV:self.slot rootPath:destination fromDirectory:source])return EMNFailure(error,NO);}@catch(__unused NSException *exception){return EMNFailure(error,YES);}return YES;
}
- (BOOL)validateAt:(NSString *)location namespace:(NSString *)namespace key:(NSString *)key error:(NSError **)error {
  if([location isEqual:@"original"])return EMNFailure(error,NO);NSString *root=[self rootForLocation:location error:error];if(!root)return NO;MMKV *kv=nil;BOOL valid=YES,closed=YES;
  BOOL exceptionBeforeOwnedHandle=NO;
  @try{
    if(![MMKV isFileValid:self.slot rootPath:root])return EMNFailure(error,NO);
    kv=[MMKV mmkvWithID:self.slot cryptKey:[key dataUsingEncoding:NSASCIIStringEncoding] rootPath:root mode:MMKVReadOnly|MMKVSingleProcess expectedCapacity:0];
    if(!kv)return EMNFailure(error,NO);if(![[kv getStringForKey:@"@format" defaultValue:nil]isEqual:@"mizar.encrypted.v1"])valid=NO;
    NSArray *keys=kv.allKeys;NSMutableSet *seen=[NSMutableSet new];unsigned long long total=0;NSUInteger entries=0;
    if(![keys isKindOfClass:NSArray.class]||keys.count>4097)valid=NO;
    for(id name in keys){if(!valid)break;if([name isEqual:@"@format"])continue;
      if(![name isKindOfClass:NSString.class]||![name hasPrefix:namespace]||![MizarStorageMigration validKey:name]||[seen containsObject:name]){valid=NO;break;}[seen addObject:name];
      NSString *value=[kv getStringForKey:name defaultValue:nil];NSData *encoded=[value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
      if(!encoded||encoded.length>2*1024*1024||![MizarStorageMigration validJSON:value]){valid=NO;break;}total+=encoded.length;entries++;if(total>32ULL*1024*1024||entries>4096)valid=NO;
    }
  }@catch(__unused NSException *exception){valid=NO;exceptionBeforeOwnedHandle=kv==nil;}
  @finally{if(kv){@try{[kv close];}@catch(__unused NSException *exception){closed=NO;self.unknownMMKV=kv;}}}
  if(!closed||exceptionBeforeOwnedHandle)return EMNFailure(error,YES);return valid?YES:EMNFailure(error,NO);
}
- (NSString *)registeredKeyHash:(NSError **)error {
  @try{NSString *value=[MizarMmkvStorage encryptedRegistrationFingerprint:self.namespace identifier:self.identifier];if(value&&[value rangeOfString:@"\\A[0-9a-f]{64}\\z" options:NSRegularExpressionSearch].location==NSNotFound){EMNFailure(error,NO);return nil;}return value;}@catch(__unused NSException *exception){EMNFailure(error,NO);return nil;}
}
- (NSString *)logicalDigest:(MMKV *)kv namespace:(NSString *)namespace {
  if(![[kv getStringForKey:@"@format" defaultValue:nil]isEqual:@"mizar.encrypted.v1"])return nil;NSArray *names=kv.allKeys;if(![names isKindOfClass:NSArray.class]||names.count>4097)return nil;names=[names sortedArrayUsingSelector:@selector(compare:)];CC_SHA256_CTX context;CC_SHA256_Init(&context);NSMutableSet *seen=[NSMutableSet new];unsigned long long total=0;
  for(id name in names){if([name isEqual:@"@format"])continue;if(![name isKindOfClass:NSString.class]||![name hasPrefix:namespace]||![MizarStorageMigration validKey:name]||[seen containsObject:name])return nil;[seen addObject:name];NSString *value=[kv getStringForKey:name defaultValue:nil];NSData *bytes=[value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO],*key=[name dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];if(!bytes||!key||bytes.length>2097152||![MizarStorageMigration validJSON:value]||(total+=bytes.length)>33554432||seen.count>4096)return nil;for(NSData *field in @[key,bytes]){uint32_t length=CFSwapInt32HostToBig((uint32_t)field.length);CC_SHA256_Update(&context,&length,sizeof(length));CC_SHA256_Update(&context,field.bytes,(CC_LONG)field.length);}}
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];CC_SHA256_Final(digest,&context);NSMutableString *out=[NSMutableString new];for(NSUInteger i=0;i<sizeof(digest);i++)[out appendFormat:@"%02x",digest[i]];return out;
}
- (BOOL)rotateAt:(NSString *)location namespace:(NSString *)namespace oldKey:(NSString *)oldKey newKey:(NSString *)newKey error:(NSError **)error {
  if(![location hasPrefix:@"g:"])return EMNFailure(error,NO);NSString *root=[self rootForLocation:location error:error];if(!root)return NO;MMKV *kv=nil;BOOL valid=NO,closed=YES,openingUnknown=NO;NSString *digest=nil;
  @try{kv=[MMKV mmkvWithID:self.slot cryptKey:[oldKey dataUsingEncoding:NSASCIIStringEncoding] rootPath:root mode:MMKVSingleProcess expectedCapacity:0];if(kv){digest=[self logicalDigest:kv namespace:namespace];valid=digest&&[kv reKey:[newKey dataUsingEncoding:NSASCIIStringEncoding]]&&[[kv cryptKey]isEqual:[newKey dataUsingEncoding:NSASCIIStringEncoding]]&&[digest isEqual:[self logicalDigest:kv namespace:namespace]];if(valid)[kv sync];}}@catch(__unused NSException *exception){openingUnknown=kv==nil;valid=NO;}@finally{if(kv){@try{[kv close];}@catch(__unused NSException *exception){closed=NO;self.unknownMMKV=kv;}}}
  if(!closed||openingUnknown)return EMNFailure(error,YES);if(!valid)return EMNFailure(error,NO);kv=nil;
  @try{kv=[MMKV mmkvWithID:self.slot cryptKey:[newKey dataUsingEncoding:NSASCIIStringEncoding] rootPath:root mode:MMKVReadOnly|MMKVSingleProcess expectedCapacity:0];valid=kv&&[digest isEqual:[self logicalDigest:kv namespace:namespace]];}@catch(__unused NSException *exception){openingUnknown=kv==nil;valid=NO;}@finally{if(kv){@try{[kv close];}@catch(__unused NSException *exception){closed=NO;self.unknownMMKV=kv;}}}
  if(!closed||openingUnknown)return EMNFailure(error,YES);return valid&&[self pairAt:location error:error]?YES:EMNFailure(error,NO);
}
- (BOOL)removeLocation:(NSString *)location error:(NSError **)error {
  if([location isEqual:@"original"])return EMNFailure(error,NO);NSString *path=[self rootForLocation:location error:error];if(!path)return NO;struct stat state;
  if(lstat(path.fileSystemRepresentation,&state)!=0)return errno==ENOENT?YES:EMNFailure(error,NO);if(!EMNDir(path,NO,error))return NO;
  int fd=open(path.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);if(fd<0)return EMNFailure(error,NO);
  struct stat directory;if(fstat(fd,&directory)!=0||!S_ISDIR(directory.st_mode)||directory.st_uid!=getuid()||(directory.st_mode&0022)!=0){BOOL closed=EMNClose(fd,error);return closed?EMNFailure(error,NO):NO;}
  DIR *listing=fdopendir(fd);if(!listing){BOOL closed=EMNClose(fd,error);return closed?EMNFailure(error,NO):NO;}
  NSMutableArray<NSString *> *names=[NSMutableArray new];NSSet *allowed=[NSSet setWithArray:@[self.slot,[self.slot stringByAppendingString:@".crc"]]];BOOL valid=YES;
  errno=0;struct dirent *entry;
  while((entry=readdir(listing))){
    if(strcmp(entry->d_name,".")==0||strcmp(entry->d_name,"..")==0)continue;
    NSString *name=[[NSString alloc]initWithBytes:entry->d_name length:strlen(entry->d_name) encoding:NSUTF8StringEncoding];
    if(!name||![allowed containsObject:name]||names.count>=2||fstatat(fd,entry->d_name,&state,AT_SYMLINK_NOFOLLOW)!=0||!S_ISREG(state.st_mode)||state.st_uid!=getuid()||state.st_nlink!=1||(state.st_mode&0077)!=0){valid=NO;break;}[names addObject:name];errno=0;
  }
  if(errno!=0)valid=NO;
  // Unlink is relative to the actual owned directory FD, never a following
  // path-based recursive delete. Unknown/foreign extra entries are preserved.
  for(NSString *name in names)if(valid&&unlinkat(fd,name.fileSystemRepresentation,0)!=0)valid=NO;
  if(valid)valid=fsync(fd)==0;
  if(closedir(listing)!=0){@synchronized(MizarEncryptedStorageMaintenance.class){if(!EMNUnknownDescriptors)EMNUnknownDescriptors=[NSMutableSet new];[EMNUnknownDescriptors addObject:@(fd)];}return EMNFailure(error,YES);}
  if(!valid)return EMNFailure(error,NO);
  if(lstat(path.fileSystemRepresentation,&state)!=0||!S_ISDIR(state.st_mode)||state.st_dev!=directory.st_dev||state.st_ino!=directory.st_ino||rmdir(path.fileSystemRepresentation)!=0||!EMNSyncDirectory(self.base,error))return EMNFailure(error,NO);return YES;
}
@end
@implementation MizarEncryptedStorageMaintenance (NativeFactory)
+ (instancetype)forRoot:(NSString *)root namespace:(NSString *)namespace identifier:(NSString *)identifier exclusiveLease:(MizarEncryptedMaintenanceLease)lease {
  MizarEncryptedMaintenanceNativePort *port=[MizarEncryptedMaintenanceNativePort new];port.root=root;port.namespace=namespace;port.identifier=identifier;
  NSString *slotHash=EMNHash([[NSString stringWithFormat:@"%@%C%@",namespace,0,identifier]dataUsingEncoding:NSUTF8StringEncoding]);port.slot=[@"mizar.encrypted.v1."stringByAppendingString:slotHash];port.account=slotHash;
  port.base=[[root stringByAppendingPathComponent:@"encrypted-maintenance-v1"]stringByAppendingPathComponent:slotHash];
  NSString *service=MizarEncryptedMaintenanceService(NSBundle.mainBundle.bundleIdentifier,namespace);port.applicationIdentityValid=service!=nil;port.service=service?:@"";
  return [[self alloc]initWithNamespace:namespace identifier:identifier port:port exclusiveLease:lease];
}
@end
