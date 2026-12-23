// Media I/O/atomic replacement are adapted from the original coroutine/capture
// implementation. New durable ownership replaces timestamp/broad-cache GC.
// Copyright 2026 Mizar. All rights reserved.
#import "MizarMediaRecovery.h"
#include <sys/file.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
static const uint64_t MediaBytes = 256ULL * 1024 * 1024;
static const NSUInteger MediaCount = 128;
static NSString *const JournalName = @".owner-v1";
static NSString *const CheckpointJournalName = @".owner-v2";
static NSString *MediaID(NSString *value) { return [value isKindOfClass:NSString.class] && value.length == 36 ? [[NSUUID alloc] initWithUUIDString:value].UUIDString.lowercaseString : nil; }
static NSString *MediaFileID(NSString *name) {
  NSRegularExpression *editor=[NSRegularExpression regularExpressionWithPattern:@"^mizar-editor-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.image$" options:0 error:NULL];
  NSTextCheckingResult *editorMatch=[editor firstMatchInString:name options:0 range:NSMakeRange(0,name.length)];if(editorMatch)return MediaID([name substringWithRange:[editorMatch rangeAtIndex:1]]);
  NSRegularExpression *regex = [NSRegularExpression regularExpressionWithPattern:@"^mizar-(?:camera|camera-photo|camera-video|image|pixels|media|document|transfer|upload|recording|frame|capture)-([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})\\.[A-Za-z0-9]{1,10}(?:\\.(?:part|partial))?$" options:0 error:NULL];
  NSTextCheckingResult *match = [regex firstMatchInString:name options:0 range:NSMakeRange(0,name.length)]; return match ? MediaID([name substringWithRange:[match rangeAtIndex:1]]) : nil;
}
static BOOL MediaStat(NSURL *url, struct stat *value) { return lstat(url.fileSystemRepresentation,value) == 0; }
static BOOL MediaDirectory(NSURL *url) { struct stat info; return MediaStat(url,&info) && S_ISDIR(info.st_mode); }
static uint64_t MediaSum(uint64_t left,uint64_t right) { return right > UINT64_MAX-left ? UINT64_MAX : left+right; }
static BOOL CheckpointHash(id value){return [value isKindOfClass:NSString.class]&&[value rangeOfString:@"^[0-9a-f]{64}$" options:NSRegularExpressionSearch].location!=NSNotFound;}
static BOOL CheckpointUUID(id value){return [MediaID(value)isEqual:value];}
static BOOL CheckpointNumber(id value,uint64_t low,uint64_t high){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=low&&[value unsignedLongLongValue]<=high;}
static BOOL CheckpointDecimal(id value,BOOL positive){if(![value isKindOfClass:NSString.class]||[value rangeOfString:@"^(?:0|[1-9][0-9]{0,19})$" options:NSRegularExpressionSearch].location==NSNotFound)return NO;errno=0;unsigned long long n=strtoull([value UTF8String],NULL,10);return errno==0&&(!positive||n>0);}
static BOOL CheckpointRecord(NSDictionary *value,NSString *ns,NSString *identifier){
  NSArray *fields=@[@"format",@"checkpointId",@"namespaceHash",@"productHash",@"ownerId",@"resourceId",@"bindingHash",@"urlHash",@"headersHash",@"hadCredentials",@"maximumBytes",@"receivedBytes",@"totalBytes",@"strongETag",@"prefixHash",@"fileInode",@"fileDevice",@"createdAt",@"expiresAt",@"chargedBytes",@"tokenHash",@"state",@"claimEpoch",@"claimOwnerId",@"claimResourceId",@"revision"];
  if(![value isKindOfClass:NSDictionary.class]||value.count!=26||![value[@"format"]isEqual:@"MIZAR-DOWNLOAD-CHECKPOINT-2"]||![value[@"namespaceHash"]isEqual:ns]||![value[@"checkpointId"]isEqual:identifier]||![value[@"resourceId"]isEqual:identifier]||!CheckpointUUID(value[@"ownerId"])||![value[@"hadCredentials"]isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)value[@"hadCredentials"])!=CFBooleanGetTypeID())return NO;
  for(id key in value)if(![fields containsObject:key])return NO;for(NSString *key in @[@"namespaceHash",@"productHash",@"bindingHash",@"urlHash",@"headersHash",@"prefixHash",@"tokenHash"])if(!CheckpointHash(value[key]))return NO;
  if(!CheckpointNumber(value[@"maximumBytes"],1,50ULL*1024*1024)||!CheckpointNumber(value[@"createdAt"],1,9007199254740991ULL))return NO;uint64_t maximum=[value[@"maximumBytes"]unsignedLongLongValue],created=[value[@"createdAt"]unsignedLongLongValue];if(!CheckpointNumber(value[@"receivedBytes"],1,maximum-1))return NO;uint64_t received=[value[@"receivedBytes"]unsignedLongLongValue];if(!CheckpointNumber(value[@"totalBytes"],received+1,maximum)||!CheckpointNumber(value[@"chargedBytes"],maximum+16384,maximum+16384)||!CheckpointNumber(value[@"expiresAt"],created+1000,MIN(9007199254740991ULL,created+3600000))||!CheckpointNumber(value[@"revision"],0,9007199254740991ULL)||!CheckpointDecimal(value[@"fileInode"],YES)||!CheckpointDecimal(value[@"fileDevice"],NO))return NO;
  NSString *etag=value[@"strongETag"];NSData *etagBytes=[etag isKindOfClass:NSString.class]?[etag dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO]:nil;if(!etagBytes||etagBytes.length>2048||[etag rangeOfString:@"^\"[^\"\\x00-\\x20\\x7f]*\"$" options:NSRegularExpressionSearch].location==NSNotFound||![@[@"preparing",@"ready",@"claimed",@"retiring"]containsObject:value[@"state"]])return NO;
  BOOL allNull=YES,allUUID=YES;for(NSString *key in @[@"claimEpoch",@"claimOwnerId",@"claimResourceId"]){allNull&=value[key]==NSNull.null;allUUID&=CheckpointUUID(value[key]);}return [value[@"state"]isEqual:@"claimed"]?allUUID:[value[@"state"]isEqual:@"retiring"]?allNull||allUUID:allNull;
}
@interface MizarMediaOwner ()
@property(nonatomic, strong) MizarMediaRecovery *manager;
@property(nonatomic, copy) NSString *identity;
@property(nonatomic, strong) NSURL *directory;
@property(nonatomic, copy) NSString *checkpointNamespace;
@property(nonatomic, strong) NSMutableDictionary<NSString *,NSDictionary *> *checkpointIdentities;
@end
@interface MizarMediaRecovery ()
@property(nonatomic, strong) NSURL *root;
@property(nonatomic, copy) NSArray<NSURL *> *legacy;
@property(nonatomic, copy) NSString *epoch;
@property(nonatomic, strong) NSMutableDictionary<NSString *,NSMutableDictionary *> *records;
@property(nonatomic, strong) NSMapTable<NSString *,MizarMediaOwner *> *live;
@property(nonatomic, strong) NSMutableSet<NSString *> *receipts;
@property(nonatomic) int lockFD;
@property(nonatomic) BOOL blocked;
@property(nonatomic, strong) NSMutableSet<NSString *> *checkpointHeld;
- (BOOL)saveOwner:(NSString *)owner;
- (NSData *)journalData:(NSString *)owner;
- (BOOL)writeJournal:(NSData *)data directory:(NSURL *)directory name:(NSString *)name;
- (BOOL)removePayload:(NSURL *)url;
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes owner:(MizarMediaOwner *)owner;
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes owner:(MizarMediaOwner *)owner streaming:(BOOL)streaming;
- (BOOL)isStreaming:(NSString *)identifier owner:(MizarMediaOwner *)owner;
- (MizarMediaUsage)usageIncludingStreams:(BOOL)includeStreams;
- (BOOL)commit:(NSString *)identifier url:(NSURL *)url owner:(MizarMediaOwner *)owner;
- (BOOL)release:(NSString *)identifier url:(NSURL *)url owner:(MizarMediaOwner *)owner;
- (void)cancel:(NSString *)identifier owner:(MizarMediaOwner *)owner;
- (BOOL)closeCheckpointLease:(MizarMediaOwner *)owner;
@end
@implementation MizarMediaOwner
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes { return [self.manager reserve:identifier bytes:bytes owner:self]; }
- (BOOL)reserveStreaming:(NSString *)identifier bytes:(uint64_t)bytes { return [self.manager reserve:identifier bytes:bytes owner:self streaming:YES]; }
- (BOOL)isStreaming:(NSString *)identifier { return [self.manager isStreaming:identifier owner:self]; }
- (BOOL)commit:(NSString *)identifier url:(NSURL *)url { return [self.manager commit:identifier url:url owner:self]; }
- (BOOL)release:(NSString *)identifier url:(NSURL *)url { return [self.manager release:identifier url:url owner:self]; }
- (void)cancelReservation:(NSString *)identifier { [self.manager cancel:identifier owner:self]; }
- (NSString *)ownerId{return self.identity;}
- (BOOL)closeCheckpointLease{return [self.manager closeCheckpointLease:self];}
@end
@implementation MizarMediaRecovery
+ (BOOL)isValidCheckpointRecord:(NSDictionary *)record namespaceHash:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId{return CheckpointRecord(record,namespaceHash,checkpointId);}
+ (instancetype)shared { static MizarMediaRecovery *value; static dispatch_once_t once; dispatch_once(&once,^{ NSURL *cache=[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;[NSFileManager.defaultManager createDirectoryAtURL:cache withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:NULL]; value=[[self alloc] initWithRoot:[cache URLByAppendingPathComponent:@"mizar-managed-media-v1" isDirectory:YES] legacyDirectories:@[cache,[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES]]]; }); return value; }
- (instancetype)initWithRoot:(NSURL *)root legacyDirectories:(NSArray<NSURL *> *)legacy {
  if ((self=[super init])) {
    self.lockFD=-1; self.root=root; self.legacy=legacy; self.epoch=NSUUID.UUID.UUIDString.lowercaseString; self.records=[NSMutableDictionary new]; self.live=[NSMapTable strongToWeakObjectsMapTable]; self.receipts=[NSMutableSet new];self.checkpointHeld=[NSMutableSet new];
    BOOL created=[NSFileManager.defaultManager createDirectoryAtURL:root withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions:@0700} error:NULL];
    if (!root.isFileURL || (!created && !MediaDirectory(root)) || !MediaDirectory(root)) { self.blocked=YES; return self; }
    // Apple directory enumeration can emit /private/var while NSURL's
    // standardizer emits /var. Resolve the trusted OS ancestor once, only after
    // rejecting a link at the actual managed-root component.
    self.root=root.URLByResolvingSymlinksInPath;root=self.root;
    NSURL *lock=[root URLByAppendingPathComponent:@".process-lock"]; self.lockFD=open(lock.fileSystemRepresentation,O_RDWR|O_CREAT|O_NOFOLLOW,0600); struct stat info;
    if (self.lockFD<0 || fstat(self.lockFD,&info) || !S_ISREG(info.st_mode) || info.st_nlink!=1 || flock(self.lockFD,LOCK_EX|LOCK_NB)) { if(self.lockFD>=0)close(self.lockFD);self.lockFD=-1;self.blocked=YES;return self; }
    NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:root includingPropertiesForKeys:nil options:0 error:NULL];
    if(!children || children.count>4096){self.blocked=YES;return self;}
    children=[children sortedArrayUsingComparator:^NSComparisonResult(NSURL *a,NSURL *b){return [a.lastPathComponent compare:b.lastPathComponent];}];
    for(NSURL *directory in children) {
      NSString *name=directory.lastPathComponent;if([name isEqual:@".process-lock"])continue;
      if([name hasPrefix:@".journal-"] && MediaID([name substringFromIndex:9])){if(![self removePayload:directory])self.blocked=YES;continue;}
      BOOL receipt=[name hasPrefix:@".retired-"] && MediaID([name substringFromIndex:9]);NSString *owner=receipt?[name substringFromIndex:9]:name;
      if(!MediaID(owner) || (!receipt && !MediaDirectory(directory))){self.blocked=YES;continue;}
      struct stat markerStat;BOOL checkpoint=!receipt&&MediaStat([directory URLByAppendingPathComponent:CheckpointJournalName],&markerStat);if(checkpoint&&MediaStat([directory URLByAppendingPathComponent:JournalName],&markerStat)){self.blocked=YES;continue;}NSURL *journal=receipt?directory:[directory URLByAppendingPathComponent:checkpoint?CheckpointJournalName:JournalName];struct stat dataStat;
      if(!receipt && !MediaStat(journal,&dataStat) && errno==ENOENT && [self.receipts containsObject:owner])continue;
      if(!MediaStat(journal,&dataStat) || !S_ISREG(dataStat.st_mode) || dataStat.st_nlink!=1 || dataStat.st_size<1 || dataStat.st_size>65536){self.blocked=YES;continue;}
      int input=open(journal.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);NSMutableData *data=[NSMutableData new];unsigned char buffer[4096];ssize_t length;
      if(input<0){self.blocked=YES;continue;}while((length=read(input,buffer,sizeof(buffer)))>0){[data appendBytes:buffer length:(NSUInteger)length];if(data.length>65536)break;}close(input);
      NSString *text=[[NSString alloc]initWithData:data encoding:NSUTF8StringEncoding];NSArray *lines=[text componentsSeparatedByString:@"\n"];
      // v3 只扩展普通 owner 的流式磁盘记账；不能将认证检查点 marker 当成普通 owner 回收。
      BOOL checkpointMarker=checkpoint;checkpoint=lines.count>0&&[lines[0]isEqual:@"MIZAR-MEDIA-OWNER-2"];BOOL streamingJournal=lines.count>0&&[lines[0]isEqual:@"MIZAR-MEDIA-OWNER-3"];BOOL valid=length==0 && data.length==(NSUInteger)dataStat.st_size && (receipt||checkpointMarker==checkpoint) && lines.count>=(checkpoint?5:4) && (streamingJournal || [lines[0] isEqual:checkpoint?@"MIZAR-MEDIA-OWNER-2":@"MIZAR-MEDIA-OWNER-1"]) && [lines[1] isEqual:owner] && MediaID(lines[2]) && (!checkpoint||CheckpointHash(lines[3])) && [lines.lastObject isEqual:@""];
      NSMutableDictionary *entries=[NSMutableDictionary new];
      if(valid)for(NSUInteger index=checkpoint?4:3;index+1<lines.count;index++) {
        NSArray *fields=[lines[index] componentsSeparatedByString:@"\t"];BOOL streaming=streamingJournal&&fields.count==4&&[fields[3]isEqual:@"stream"];NSString *key=(fields.count==3||streaming)?MediaID(fields[0]):nil;
        NSString *bytes=key?fields[1]:@"";BOOL number=[bytes rangeOfString:streaming?@"^(?:0|[1-9][0-9]{0,15})$":@"^(?:0|[1-9][0-9]{0,9})$" options:NSRegularExpressionSearch].location!=NSNotFound;
        if(!key || entries[key] || !number || (uint64_t)bytes.longLongValue>(streaming?9007199254740991ULL:checkpoint?50ULL*1024*1024+16384:MediaBytes) || ![@[@"r",@"c",@"d",@"a"] containsObject:fields[2]] || entries.count>=(checkpoint?1:MediaCount)){valid=NO;break;}
        entries[key]=[@{@"bytes":@(bytes.longLongValue),@"state":fields[2]} mutableCopy];if(streaming)entries[key][@"streaming"]=@YES;
      }
      if(!valid){self.blocked=YES;continue;}
      NSDictionary *old=self.records[owner];NSString *ns=checkpoint?lines[3]:nil;if(old && (![old[@"epoch"] isEqual:lines[2]] || ![old[@"entries"] isEqual:entries] || ![old[@"namespaceHash"]?:NSNull.null isEqual:ns?:NSNull.null])){self.blocked=YES;continue;}
      NSMutableDictionary *record=[@{@"epoch":lines[2],@"entries":entries}mutableCopy];if(ns)record[@"namespaceHash"]=ns;self.records[owner]=record;if(receipt)[self.receipts addObject:owner];
    }
    [self retryRecovered];
  }return self;
}
- (MizarMediaOwner *)newOwner { @synchronized(self) { MizarMediaOwner *owner=[MizarMediaOwner new];owner.manager=self;owner.identity=NSUUID.UUID.UUIDString.lowercaseString;owner.directory=[self.root URLByAppendingPathComponent:owner.identity isDirectory:YES];[self.live setObject:owner forKey:owner.identity];return owner; } }
- (MizarMediaOwner *)createCheckpointOwner:(NSString *)namespaceHash{@synchronized(self){if(!CheckpointHash(namespaceHash)||self.blocked||self.lockFD<0)return nil;MizarMediaUsage usage=[self usageIncludingStreams:NO];if(usage.blocked||usage.count>=MediaCount||usage.bytes>=MediaBytes)return nil;MizarMediaOwner *owner=self.newOwner;owner.checkpointNamespace=namespaceHash;owner.checkpointIdentities=[NSMutableDictionary new];[self.checkpointHeld addObject:owner.identity];return owner;}}
- (nullable MizarMediaOwner *)adoptRetiringCheckpoint:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId readProtected:(MizarCheckpointAuthentication)readProtected{
  if(!CheckpointHash(namespaceHash)||!CheckpointUUID(checkpointId)||!readProtected||self.blocked||self.lockFD<0)return nil;NSDictionary *value=nil;@try{value=[readProtected(namespaceHash,checkpointId)copy];}@catch(__unused NSException *error){return nil;}if(!CheckpointRecord(value,namespaceHash,checkpointId)||![value[@"state"]isEqual:@"retiring"])return nil;
  @synchronized(self){NSString *identity=value[@"ownerId"];NSDictionary *record=self.records[identity],*entries=record[@"entries"],*entry=entries[checkpointId];if(![record[@"namespaceHash"]isEqual:namespaceHash]||[self.checkpointHeld containsObject:identity]||(entries.count&&(entries.count!=1||![entry[@"state"]isEqual:@"d"]||![entry[@"bytes"]isEqual:value[@"chargedBytes"]])))return nil;NSURL *directory=[self.root URLByAppendingPathComponent:identity isDirectory:YES];if(!MediaDirectory(directory))return nil;NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];if(!children)return nil;for(NSURL *child in children)if(![child.lastPathComponent isEqual:CheckpointJournalName])return nil;struct stat info;NSURL *part=[directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.part",checkpointId]];if(MediaStat(part,&info)||errno!=ENOENT)return nil;MizarMediaOwner *owner=[MizarMediaOwner new];owner.manager=self;owner.identity=identity;owner.directory=directory;owner.checkpointNamespace=namespaceHash;owner.checkpointIdentities=[NSMutableDictionary new];[self.checkpointHeld addObject:identity];[self.live setObject:owner forKey:identity];return owner;}
}
- (NSString *)processEpoch{return self.epoch;}
- (NSArray<NSString *> *)checkpointNamespaceHashes{@synchronized(self){if(self.blocked||self.lockFD<0)return nil;NSMutableSet *values=[NSMutableSet new];for(NSDictionary *record in self.records.allValues)if(CheckpointHash(record[@"namespaceHash"]))[values addObject:record[@"namespaceHash"]];return [values.allObjects sortedArrayUsingSelector:@selector(compare:)];}}
- (BOOL)isOwnerFullyRetired:(NSString *)identity{@synchronized(self){struct stat info;return CheckpointUUID(identity)&&!self.records[identity]&&!MediaStat([self.root URLByAppendingPathComponent:identity],&info)&&errno==ENOENT&&!MediaStat([self.root URLByAppendingPathComponent:[@".retired-"stringByAppendingString:identity]],&info)&&errno==ENOENT;}}
- (MizarMediaOwner *)adoptCheckpoint:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId readProtected:(MizarCheckpointAuthentication)readProtected{
  if(!CheckpointHash(namespaceHash)||!CheckpointUUID(checkpointId)||!readProtected||self.blocked||self.lockFD<0)return nil;
  // The fixed native engine closure really authenticates Keychain before this
  // method considers a plain v2 marker. No boolean or wire flag substitutes it.
  NSDictionary *value=nil;@try{value=[readProtected(namespaceHash,checkpointId)copy];} @catch(__unused NSException *error){return nil;}if(!CheckpointRecord(value,namespaceHash,checkpointId))return nil;
  @synchronized(self){NSString *identity=value[@"ownerId"];NSDictionary *record=self.records[identity],*entries=record[@"entries"];if(![record[@"namespaceHash"]isEqual:namespaceHash]||[self.checkpointHeld containsObject:identity]||entries.count!=1||![entries[checkpointId][@"bytes"]isEqual:value[@"chargedBytes"]])return nil;
    NSString *partName=[NSString stringWithFormat:@"mizar-transfer-%@.part",checkpointId];NSURL *directory=[self.root URLByAppendingPathComponent:identity isDirectory:YES],*part=[directory URLByAppendingPathComponent:partName];if(!MediaDirectory(directory))return nil;NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];if(!children)return nil;for(NSURL *url in children)if(![url.lastPathComponent isEqual:CheckpointJournalName]&&![url.lastPathComponent isEqual:partName])return nil;struct stat info;if(!MediaStat(part,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<0||(uint64_t)info.st_size!=[value[@"receivedBytes"]unsignedLongLongValue]||(uint64_t)info.st_ino!=strtoull([value[@"fileInode"]UTF8String],NULL,10)||(uint64_t)info.st_dev!=strtoull([value[@"fileDevice"]UTF8String],NULL,10))return nil;
    MizarMediaOwner *owner=[MizarMediaOwner new];owner.manager=self;owner.identity=identity;owner.directory=directory;owner.checkpointNamespace=namespaceHash;owner.checkpointIdentities=[NSMutableDictionary new];owner.checkpointIdentities[checkpointId]=@{@"inode":@((uint64_t)info.st_ino),@"device":@((uint64_t)info.st_dev)};[self.checkpointHeld addObject:identity];[self.live setObject:owner forKey:identity];return owner;
  }
}
- (BOOL)closeCheckpointLease:(MizarMediaOwner *)owner{@synchronized(self){if(!owner.checkpointNamespace||![self.checkpointHeld containsObject:owner.identity]||[self.live objectForKey:owner.identity]!=owner)return NO;NSDictionary *record=self.records[owner.identity];if(!record){struct stat info;if(MediaStat(owner.directory,&info)||errno!=ENOENT||MediaStat([self.root URLByAppendingPathComponent:[@".retired-"stringByAppendingString:owner.identity]],&info)||errno!=ENOENT)return NO;[self.checkpointHeld removeObject:owner.identity];[self.live removeObjectForKey:owner.identity];return YES;}if(![record[@"namespaceHash"]isEqual:owner.checkpointNamespace])return NO;
  if(![record[@"entries"]count]){NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:owner.directory includingPropertiesForKeys:nil options:0 error:NULL];if(!children)return NO;for(NSURL *url in children)if(![url.lastPathComponent isEqual:CheckpointJournalName])return NO;NSURL *receipt=[self.root URLByAppendingPathComponent:[@".retired-"stringByAppendingString:owner.identity]];if(![self writeJournal:[self journalData:owner.identity] directory:self.root name:receipt.lastPathComponent])return NO;[self.receipts addObject:owner.identity];if(![self removePayload:[owner.directory URLByAppendingPathComponent:CheckpointJournalName]]||![self syncDirectory:owner.directory]||rmdir(owner.directory.fileSystemRepresentation)||![self syncDirectory:self.root]||![self removePayload:receipt]||![self syncDirectory:self.root])return NO;[self.receipts removeObject:owner.identity];[self.records removeObjectForKey:owner.identity];}
  [self.checkpointHeld removeObject:owner.identity];[self.live removeObjectForKey:owner.identity];return YES;
}}
- (BOOL)syncDirectory:(NSURL *)url { int fd=open(url.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);BOOL success=fd>=0 && fsync(fd)==0;if(fd>=0)close(fd);return success; }
- (NSData *)journalData:(NSString *)owner {
  NSDictionary *record=self.records[owner];if(!record)return nil;
  NSDictionary *entries=record[@"entries"];BOOL streaming=NO;for(NSDictionary *entry in entries.allValues)if([entry[@"streaming"]boolValue])streaming=YES;
  NSMutableString *text=[NSMutableString stringWithFormat:@"%@\n%@\n%@\n",record[@"namespaceHash"]?@"MIZAR-MEDIA-OWNER-2":streaming?@"MIZAR-MEDIA-OWNER-3":@"MIZAR-MEDIA-OWNER-1",owner,record[@"epoch"]];if(record[@"namespaceHash"])[text appendFormat:@"%@\n",record[@"namespaceHash"]];
  for(NSString *key in [entries.allKeys sortedArrayUsingSelector:@selector(compare:)]){NSDictionary *entry=entries[key];[text appendFormat:@"%@\t%@\t%@%@\n",key,entry[@"bytes"],entry[@"state"],[entry[@"streaming"]boolValue]?@"\tstream":@""];}
  NSData *data=[text dataUsingEncoding:NSUTF8StringEncoding];return data.length<=65536?data:nil;
}
- (BOOL)writeJournal:(NSData *)data directory:(NSURL *)directory name:(NSString *)name {
  if(!data || self.blocked || self.lockFD<0 || !MediaDirectory(directory))return NO;
  NSURL *temporary=[directory URLByAppendingPathComponent:[@".journal-" stringByAppendingString:NSUUID.UUID.UUIDString.lowercaseString]];
  int output=open(temporary.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(output<0)return NO;
  NSUInteger offset=0;while(offset<data.length){ssize_t part=write(output,(const unsigned char *)data.bytes+offset,data.length-offset);if(part<0 && errno==EINTR)continue;if(part<=0)break;offset+=(NSUInteger)part;}
  BOOL success=offset==data.length && fsync(output)==0;if(close(output))success=NO;
  NSURL *target=[directory URLByAppendingPathComponent:name];struct stat info;
  if(MediaStat(target,&info) && (!S_ISREG(info.st_mode) || info.st_nlink!=1))success=NO;
  if(success)success=rename(temporary.fileSystemRepresentation,target.fileSystemRepresentation)==0 && [self syncDirectory:directory] && [self syncDirectory:self.root];
  if(!success)unlink(temporary.fileSystemRepresentation);return success;
}
- (BOOL)saveOwner:(NSString *)owner {return [self writeJournal:[self journalData:owner] directory:[self.root URLByAppendingPathComponent:owner isDirectory:YES] name:self.records[owner][@"namespaceHash"]?CheckpointJournalName:JournalName];}
- (NSDictionary *)payloads:(NSURL *)directory blocked:(BOOL *)blocked {
  if(!MediaDirectory(directory)){*blocked=YES;return @{};}
  NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];NSMutableDictionary *sizes=[NSMutableDictionary new];
  if(!children || children.count>MediaCount*4+16){*blocked=YES;return sizes;}
  NSDictionary *record=self.records[directory.lastPathComponent];for(NSURL *url in children){NSString *name=url.lastPathComponent;if([name isEqual:record[@"namespaceHash"]?CheckpointJournalName:JournalName])continue;
    if([name hasPrefix:@".journal-"] && MediaID([name substringFromIndex:9]))continue;
    if(record[@"namespaceHash"]){NSString *id=MediaFileID(name);if(!id||!record[@"entries"][id]||![name isEqual:[NSString stringWithFormat:@"mizar-transfer-%@.part",id]]){*blocked=YES;continue;}}
    // A validated private owner marker also owns Foundation's opaque atomic
    // write artifacts. Unknown *roots/markers* remain forbidden; regular files
    // within this exact private owner are counted and recovered individually.
    NSString *key=MediaFileID(name) ?: [@"orphan:" stringByAppendingString:name];struct stat info;
    if(!MediaStat(url,&info) || !S_ISREG(info.st_mode) || info.st_nlink!=1 || info.st_size<0){*blocked=YES;continue;}
    sizes[key]=@(MediaSum([sizes[key] unsignedLongLongValue],(uint64_t)info.st_size));
  }return sizes;
}
- (MizarMediaUsage)usage { return [self usageIncludingStreams:YES]; }
- (MizarMediaUsage)usageIncludingStreams:(BOOL)includeStreams { @synchronized(self) {
  MizarMediaUsage usage={0,0,self.blocked||self.lockFD<0};
  for(NSString *owner in self.records){NSDictionary *record=self.records[owner],*entries=record[@"entries"];BOOL unknown=NO;NSURL *directory=[self.root URLByAppendingPathComponent:owner isDirectory:YES];struct stat directoryInfo;BOOL missing=!MediaStat(directory,&directoryInfo) && errno==ENOENT;NSDictionary *payload=missing && ([record[@"creating"] boolValue] || [self.receipts containsObject:owner])?@{}:[self payloads:directory blocked:&unknown];usage.blocked|=unknown;
    NSMutableSet *keys=[NSMutableSet setWithArray:entries.allKeys];[keys addObjectsFromArray:payload.allKeys];for(NSString *key in keys){usage.count++;if(includeStreams||![entries[key][@"streaming"]boolValue])usage.bytes=MediaSum(usage.bytes,MAX([entries[key][@"bytes"] unsignedLongLongValue],[payload[key] unsignedLongLongValue]));}
    if(!keys.count && (record[@"namespaceHash"]||![self.live objectForKey:owner])){usage.count++;usage.bytes=MediaSum(usage.bytes,1);} // durable auth-pending empty owners stay charged.
  }
  // Legacy flat files have no ownership journal: meter exact framework UUID
  // names, but never unlink them from a broad cache/tmp directory.
  NSMutableSet *visited=[NSMutableSet new];for(NSURL *directory in self.legacy){NSString *identity=directory.URLByStandardizingPath.path;if([visited containsObject:identity])continue;[visited addObject:identity];NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];if(!children){usage.blocked=YES;continue;}if(children.count>4096){usage.blocked=YES;continue;}for(NSURL *file in children){if(!MediaFileID(file.lastPathComponent))continue;struct stat info;usage.count++;if(!MediaStat(file,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<0)usage.blocked=YES;else usage.bytes=MediaSum(usage.bytes,(uint64_t)info.st_size);}}
  return usage;
} }
- (BOOL)removePayload:(NSURL *)url {
  NSURL *parent=url.URLByDeletingLastPathComponent;
  NSString *parentPath=parent.URLByResolvingSymlinksInPath.path;
  BOOL root=[parentPath isEqual:self.root.path];
  BOOL owner=MediaID(parent.lastPathComponent) && [parent.URLByDeletingLastPathComponent.URLByResolvingSymlinksInPath.path isEqual:self.root.path];
  if(!url.isFileURL || (!root && !owner) || !MediaDirectory(self.root) || !MediaDirectory(parent) || [url.path.pathComponents containsObject:@".."] || [url.path.pathComponents containsObject:@"."])return NO;
  return unlink(url.fileSystemRepresentation)==0 || errno==ENOENT;
}
- (void)retryRecovered { @synchronized(self) {
  if(self.blocked || self.lockFD<0)return;
  for(NSString *owner in self.records.allKeys){if([self.live objectForKey:owner])continue;NSURL *directory=[self.root URLByAppendingPathComponent:owner isDirectory:YES];
    if(self.records[owner][@"namespaceHash"])continue; // No plain-marker v2 cleanup before actual OS-vault authentication.
    NSURL *receipt=[self.root URLByAppendingPathComponent:[@".retired-" stringByAppendingString:owner]];
    struct stat directoryInfo;if(!MediaStat(directory,&directoryInfo) && errno==ENOENT && [self.receipts containsObject:owner]){if([self removePayload:receipt] && [self syncDirectory:self.root]){[self.receipts removeObject:owner];[self.records removeObjectForKey:owner];}continue;}
    BOOL unknown=NO;NSDictionary *payloads=[self payloads:directory blocked:&unknown];if(unknown)continue;
    // A current-process weak owner disappearing is not proof that all OS IO
    // stopped. Only reclaim its empty metadata; retain nonempty entries until
    // actual callbacks release, or the next process takes the OS lock.
    if([self.records[owner][@"epoch"] isEqual:self.epoch] && ([self.records[owner][@"entries"] count] || payloads.count))continue;
    if(![self.receipts containsObject:owner]){if(![self writeJournal:[self journalData:owner] directory:self.root name:receipt.lastPathComponent])continue;[self.receipts addObject:owner];}
    NSArray *children=[NSFileManager.defaultManager contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];BOOL complete=YES;
    for(NSURL *file in children){if([file.lastPathComponent isEqual:JournalName])continue;if(![self removePayload:file])complete=NO;}
    if(complete){NSURL *journal=[directory URLByAppendingPathComponent:JournalName];if(![self removePayload:journal] || (rmdir(directory.fileSystemRepresentation) && errno!=ENOENT) || ![self syncDirectory:self.root])complete=NO;}
    if(complete && [self removePayload:receipt] && [self syncDirectory:self.root]){[self.receipts removeObject:owner];[self.records removeObjectForKey:owner];}
  }
} }
- (BOOL)owns:(NSURL *)url owner:(MizarMediaOwner *)owner {
  return url.isFileURL && MediaFileID(url.lastPathComponent) && ![url.path.pathComponents containsObject:@".."] && ![url.path.pathComponents containsObject:@"."] && [url.URLByDeletingLastPathComponent.URLByResolvingSymlinksInPath.path isEqual:owner.directory.URLByResolvingSymlinksInPath.path] && MediaDirectory(self.root) && MediaDirectory(owner.directory);
}
- (BOOL)isStreaming:(NSString *)identifier owner:(MizarMediaOwner *)owner { @synchronized(self) { return [self.records[owner.identity][@"entries"][MediaID(identifier)?:@""][@"streaming"]boolValue]; } }
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes owner:(MizarMediaOwner *)owner { return [self reserve:identifier bytes:bytes owner:owner streaming:NO]; }
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes owner:(MizarMediaOwner *)owner streaming:(BOOL)streaming { @synchronized(self) {
  NSString *key=MediaID(identifier);if(!key || bytes>(streaming?9007199254740991ULL:MediaBytes) || self.blocked || (streaming&&owner.checkpointNamespace))return NO;[self retryRecovered];
  if(owner.checkpointNamespace&&(![self.checkpointHeld containsObject:owner.identity]||[self.live objectForKey:owner.identity]!=owner||bytes<1||bytes>50ULL*1024*1024+16384))return NO;
  NSMutableDictionary *record=self.records[owner.identity],*entries=record[@"entries"];
  if([record[@"creating"] boolValue]) {
    // A durable root receipt precedes mkdir. Failed initialization never
    // permits payload IO, including the marker-write crash window.
    NSURL *receipt=[self.root URLByAppendingPathComponent:[@".retired-" stringByAppendingString:owner.identity]];
    if(![self writeJournal:[self journalData:owner.identity] directory:self.root name:receipt.lastPathComponent])return NO;
    [self.receipts addObject:owner.identity];
    BOOL created=[NSFileManager.defaultManager createDirectoryAtURL:owner.directory withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions:@0700} error:NULL];
    if((!created && !MediaDirectory(owner.directory)) || ![self saveOwner:owner.identity] || ![self removePayload:receipt] || ![self syncDirectory:self.root])return NO;
    [self.receipts removeObject:owner.identity];[record removeObjectForKey:@"creating"];
    // No earlier creation attempt was permitted to start payload IO. Mark its
    // reservation as unused so a subsequent request with a new UUID can retry
    // without accumulating phantom quota from failed marker creation.
    for(NSMutableDictionary *entry in entries.allValues)entry[@"state"]=@"a";
  }
  if(entries.count){BOOL unknown=NO;NSDictionary *payload=[self payloads:owner.directory blocked:&unknown];NSMutableDictionary *old=[NSMutableDictionary new];if(!unknown)for(NSString *id in entries.allKeys)if([entries[id][@"state"] isEqual:@"a"] && !payload[id]){old[id]=entries[id];[entries removeObjectForKey:id];}if(old.count && ![self saveOwner:owner.identity])[entries addEntriesFromDictionary:old];}
  NSDictionary *previous=entries[key];
  if(previous&&[previous[@"streaming"]boolValue]!=streaming)return NO;
  if(owner.checkpointNamespace&&entries.count&&!previous)return NO;
  MizarMediaUsage usage=[self usageIncludingStreams:NO];uint64_t old=streaming?0:[previous[@"bytes"] unsignedLongLongValue];
  if(usage.blocked || (!previous && usage.count>=MediaCount) || (!streaming&&bytes>MediaBytes-MIN(MediaBytes,usage.bytes-MIN(usage.bytes,old))))return NO;
  NSMutableDictionary *entry=[@{@"bytes":@(bytes),@"state":@"r"} mutableCopy];if(streaming)entry[@"streaming"]=@YES;
  if(!record){entries=[NSMutableDictionary new];entries[key]=entry;record=[@{@"epoch":self.epoch,@"entries":entries,@"creating":@YES} mutableCopy];if(owner.checkpointNamespace)record[@"namespaceHash"]=owner.checkpointNamespace;self.records[owner.identity]=record;return [self reserve:identifier bytes:bytes owner:owner streaming:streaming];}
  entries[key]=entry;if([self saveOwner:owner.identity])return YES;
  if(previous)entries[key]=[previous mutableCopy];else entries[key][@"state"]=@"a";return NO;
} }
- (BOOL)commit:(NSString *)identifier url:(NSURL *)url owner:(MizarMediaOwner *)owner { @synchronized(self) {
  NSString *key=MediaID(identifier);if(!key)return NO;NSMutableDictionary *entry=self.records[owner.identity][@"entries"][key];struct stat info;
  if(!entry || ![self owns:url owner:owner] || ![MediaFileID(url.lastPathComponent) isEqual:key] || !MediaStat(url,&info) || !S_ISREG(info.st_mode) || info.st_nlink!=1 || info.st_size<0 || (uint64_t)info.st_size>([entry[@"streaming"]boolValue]?9007199254740991ULL:[entry[@"bytes"] unsignedLongLongValue]))return NO;
  int fd=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);BOOL flushed=fd>=0 && fsync(fd)==0;if(fd>=0)close(fd);if(!flushed)return NO;
  if(owner.checkpointNamespace){if(![self.checkpointHeld containsObject:owner.identity]||[self.live objectForKey:owner.identity]!=owner||![url.lastPathComponent isEqual:[NSString stringWithFormat:@"mizar-transfer-%@.part",key]])return NO;owner.checkpointIdentities[key]=@{@"inode":@((uint64_t)info.st_ino),@"device":@((uint64_t)info.st_dev)};}
  NSDictionary *previous=entry.copy;if(!owner.checkpointNamespace)entry[@"bytes"]=@((uint64_t)info.st_size);entry[@"state"]=@"c";if([self saveOwner:owner.identity])return YES;[entry setDictionary:previous];return NO;
} }
- (BOOL)release:(NSString *)identifier url:(NSURL *)url owner:(MizarMediaOwner *)owner { @synchronized(self) {
  NSString *key=MediaID(identifier);NSMutableDictionary *entries=self.records[owner.identity][@"entries"];if(!key)return NO;
  if(owner.checkpointNamespace){if(![self.checkpointHeld containsObject:owner.identity]||[self.live objectForKey:owner.identity]!=owner)return NO;if(url){struct stat info;NSDictionary *identity=owner.checkpointIdentities[key];if(!identity||![url.lastPathComponent isEqual:[NSString stringWithFormat:@"mizar-transfer-%@.part",key]]||!MediaStat(url,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||(uint64_t)info.st_ino!=[identity[@"inode"]unsignedLongLongValue]||(uint64_t)info.st_dev!=[identity[@"device"]unsignedLongLongValue])return NO;}else {BOOL unknown=NO;NSDictionary *payload=[self payloads:owner.directory blocked:&unknown];if(unknown||payload[key])return NO;}}
  if(url && (![self owns:url owner:owner] || ![self removePayload:url])){if(entries[key])entries[key][@"state"]=@"d";[self saveOwner:owner.identity];return NO;}
  NSDictionary *saved=entries[key];[entries removeObjectForKey:key];if(!self.records[owner.identity] || [self saveOwner:owner.identity]){[owner.checkpointIdentities removeObjectForKey:key];return YES;}
  if(saved)entries[key]=[saved mutableCopy];return NO;
} }
- (void)cancel:(NSString *)identifier owner:(MizarMediaOwner *)owner { @synchronized(self) { NSString *key=MediaID(identifier);if(!key)return;NSMutableDictionary *entry=self.records[owner.identity][@"entries"][key];if(!entry)return;entry[@"state"]=@"a";BOOL unknown=NO;NSDictionary *payload=[self payloads:owner.directory blocked:&unknown];if(!unknown && !payload[key])[self release:identifier url:nil owner:owner];else [self saveOwner:owner.identity]; } }
- (void)dealloc { if(self.lockFD>=0)close(self.lockFD); }
@end
