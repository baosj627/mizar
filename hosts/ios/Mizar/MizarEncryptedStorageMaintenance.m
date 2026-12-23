#import "MizarEncryptedStorageMaintenance.h"
#import "MizarStorageMigration.h"
#import <CommonCrypto/CommonDigest.h>
#include <math.h>

NSString *const MizarEncryptedMaintenancePhysicalUnknown = @"MizarEncryptedMaintenancePhysicalUnknown";
static NSString *const EMFormat = @"MIZAR-ENCRYPTED-MAINTENANCE-1";
static NSUInteger const EMMaximumPair = 67108864;
static NSString *EMHash(NSString *text) {
  NSData *data=[text dataUsingEncoding:NSUTF8StringEncoding]; unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes,(CC_LONG)data.length,digest); NSMutableString *out=[NSMutableString new];
  for(NSUInteger i=0;i<sizeof(digest);i++)[out appendFormat:@"%02x",digest[i]]; return out;
}
NSString *MizarEncryptedMaintenanceService(NSString *bundleIdentifier,NSString *namespace) {
  if(![bundleIdentifier isKindOfClass:NSString.class]||bundleIdentifier.length<1||bundleIdentifier.length>255||[bundleIdentifier rangeOfString:@"\\A[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\z" options:NSRegularExpressionSearch].location==NSNotFound)return nil;
  return [NSString stringWithFormat:@"mizar.encrypted.maintenance.v1.%@.%@",EMHash(bundleIdentifier),EMHash(namespace)];
}
static BOOL EMExact(id value,NSArray *fields) {
  if(![value isKindOfClass:NSDictionary.class]||[value count]!=fields.count)return NO;
  for(id key in value)if(![fields containsObject:key])return NO; return YES;
}
static BOOL EMNumber(id value,double maximum) {
  return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]>=0&&[value doubleValue]<=maximum&&floor([value doubleValue])==[value doubleValue];
}
static BOOL EMPattern(id value,NSString *pattern) { return [value isKindOfClass:NSString.class]&&[value rangeOfString:pattern options:NSRegularExpressionSearch].location!=NSNotFound; }
static BOOL EMUUID(id value) { return EMPattern(value,@"\\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\z"); }
static BOOL EMToken(id value) { return [value isKindOfClass:NSString.class]&&[value hasPrefix:@"eb1."]&&EMUUID([value substringFromIndex:4]); }
static NSString *EMBackupLocation(NSString *token) { return [@"b:"stringByAppendingString:[token substringFromIndex:4]]; }
static BOOL EMNamespace(id value) {
  if(![value isKindOfClass:NSString.class]||[value length]>1024||![value hasSuffix:@":"])return NO;
  for(NSUInteger i=0;i<[value length];i++)if([value characterAtIndex:i]>127)return NO;
  return [MizarStorageMigration validKey:[value stringByAppendingString:@"probe"]];
}
static NSData *EMEncode(id value) { return [NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingSortedKeys error:NULL]; }
static NSDictionary *EMFailure(NSString *code,BOOL physical) {
  return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Encrypted maintenance did not complete; existing data remains protected."},@"maintenancePhysicalComplete":@(physical)};
}
static NSDictionary *EMSuccess(NSDictionary *data) { return @{@"data":data,@"maintenancePhysicalComplete":@YES}; }
static NSDictionary *EMPublic(NSDictionary *backup) { return @{@"token":backup[@"token"],@"revision":backup[@"revision"],@"bytes":backup[@"bytes"],@"createdAt":backup[@"createdAt"]}; }
static BOOL EMFile(id value) {
  return EMExact(value,@[@"bytes",@"sha256"])&&EMNumber(value[@"bytes"],EMMaximumPair)&&[value[@"bytes"]unsignedLongLongValue]>0&&EMPattern(value[@"sha256"],@"\\A[0-9a-f]{64}\\z");
}
static BOOL EMPair(id value) { return EMExact(value,@[@"data",@"crc"])&&EMFile(value[@"data"])&&EMFile(value[@"crc"])&&[value[@"data"][@"bytes"]unsignedLongLongValue]+[value[@"crc"][@"bytes"]unsignedLongLongValue]<=EMMaximumPair; }
static NSMutableDictionary<NSString *,id> *EMBlocked;

@interface MizarEncryptedStorageMaintenance ()
@property(nonatomic,copy) NSString *namespace;
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,copy) NSString *slot;
@property(nonatomic,strong) id<MizarEncryptedMaintenancePort> port;
@property(nonatomic,copy) MizarEncryptedMaintenanceLease lease;
@property(nonatomic) BOOL physicalUnknown;
@property(nonatomic) NSTimeInterval deadline;
@end
@implementation MizarEncryptedStorageMaintenance
+ (NSArray<NSString *> *)operations { return @[@"getEncryptedStorageMaintenanceCapabilities",@"getEncryptedStorageMaintenanceInfo",@"createEncryptedStorageBackup",@"restoreEncryptedStorageBackup",@"releaseEncryptedStorageBackup",@"rotateEncryptedStorageKey"]; }
+ (NSDictionary *)capabilities {
  return @{@"version":@1,@"backup":@YES,@"restore":@YES,@"release":@YES,@"keyRotation":@YES,@"source":@"ios-owned-encrypted-storage",@"scope":@"same-install",@"authentication":@"os-vault",@"maxBackups":@4,@"maxGenerations":@8,@"maxPairBytes":@(EMMaximumPair),@"maxPhysicalTasks":@4};
}
- (instancetype)initWithNamespace:(NSString *)namespace identifier:(NSString *)identifier port:(id<MizarEncryptedMaintenancePort>)port exclusiveLease:(MizarEncryptedMaintenanceLease)lease {
  if((self=[super init])) { self.namespace=namespace; self.identifier=identifier; self.slot=EMHash([NSString stringWithFormat:@"%@%C%@",namespace,0,identifier]); self.port=port; self.lease=lease; } return self;
}
+ (BOOL)isPhysicallyBlockedNamespace:(NSString *)namespace identifier:(NSString *)identifier {
  @synchronized(self){return EMBlocked[EMHash([NSString stringWithFormat:@"%@%C%@",namespace,0,identifier])]!=nil;}
}
- (void)observe:(NSError *)error { if([error.domain isEqual:MizarEncryptedMaintenancePhysicalUnknown])self.physicalUnknown=YES; }
- (BOOL)timeAvailable { return NSProcessInfo.processInfo.systemUptime<self.deadline; }
- (BOOL)stateValid:(id)state {
  BOOL version2=[state[@"format"]isEqual:@"MIZAR-ENCRYPTED-MAINTENANCE-2"];NSArray *fields=version2?@[@"format",@"namespaceHash",@"idHash",@"slot",@"installation",@"revision",@"current",@"currentKeyHash",@"generations",@"backups",@"journal"]:@[@"format",@"namespaceHash",@"idHash",@"slot",@"installation",@"revision",@"current",@"generations",@"backups",@"journal"];
  if(!EMExact(state,fields)||(!version2&&![state[@"format"]isEqual:EMFormat])||(version2&&!EMPattern(state[@"currentKeyHash"],@"\\A[0-9a-f]{64}\\z"))||![state[@"namespaceHash"]isEqual:EMHash(self.namespace)]||![state[@"idHash"]isEqual:EMHash(self.identifier)]||![state[@"slot"]isEqual:self.slot]||!EMUUID(state[@"installation"])||!EMNumber(state[@"revision"],9007199254740991.0))return NO;
  NSArray *generations=state[@"generations"],*backups=state[@"backups"];
  if(![generations isKindOfClass:NSArray.class]||generations.count>8||![backups isKindOfClass:NSArray.class]||backups.count>4)return NO;
  NSMutableSet *seen=[NSMutableSet new];for(id generation in generations){if(!EMUUID(generation)||[seen containsObject:generation])return NO;[seen addObject:generation];}
  if(![state[@"current"]isEqual:@"original"]&&(!EMUUID(state[@"current"])||![seen containsObject:state[@"current"]]))return NO;
  [seen removeAllObjects];for(id backup in backups){
    if(!EMExact(backup,@[@"token",@"revision",@"bytes",@"createdAt",@"keyHash",@"pair"])||!EMToken(backup[@"token"])||[seen containsObject:backup[@"token"]]||!EMNumber(backup[@"revision"],[state[@"revision"]doubleValue])||[backup[@"revision"]unsignedLongLongValue]==0||!EMNumber(backup[@"createdAt"],9007199254740991.0)||!EMNumber(backup[@"bytes"],EMMaximumPair)||!EMPattern(backup[@"keyHash"],@"\\A[0-9a-f]{64}\\z")||!EMPair(backup[@"pair"])||[backup[@"bytes"]unsignedLongLongValue]!=[backup[@"pair"][@"data"][@"bytes"]unsignedLongLongValue]+[backup[@"pair"][@"crc"][@"bytes"]unsignedLongLongValue])return NO;[seen addObject:backup[@"token"]];
  }
  id journal=state[@"journal"];if(journal==NSNull.null)return YES;
  if(!EMExact(journal,@[@"kind",@"target",@"baseRevision",@"candidatePair",@"candidateKeyHash"])||!EMNumber(journal[@"baseRevision"],9007199254740990.0)||![journal[@"baseRevision"]isEqual:state[@"revision"]])return NO;
  BOOL emptyPair=journal[@"candidatePair"]==NSNull.null&&journal[@"candidateKeyHash"]==NSNull.null;
  if(!emptyPair&&(!EMPair(journal[@"candidatePair"])||!EMPattern(journal[@"candidateKeyHash"],@"\\A[0-9a-f]{64}\\z")))return NO;
  NSString *kind=journal[@"kind"],*target=journal[@"target"];
  if([kind isEqual:@"initialize"])return emptyPair&&[target isEqual:state[@"installation"]]&&[state[@"revision"]unsignedLongLongValue]==0&&backups.count==0&&generations.count==0&&[state[@"current"]isEqual:@"original"];
  if([kind isEqual:@"backup"])return EMToken(target)&&![seen containsObject:target]&&backups.count<4;
  if([kind isEqual:@"restore"]||[kind isEqual:@"rotate"])return EMUUID(target)&&![generations containsObject:target]&&generations.count<8&&(![kind isEqual:@"rotate"]||version2);
  if([kind isEqual:@"release"])return EMToken(target)&&emptyPair&&[seen containsObject:target];return NO;
}
- (BOOL)writeState:(NSDictionary *)state previous:(NSData *)previous {
  if(![self stateValid:state]||![self timeAvailable])return NO;NSData *next=EMEncode(state);if(!next||next.length>65536)return NO;
  NSError *error=nil;BOOL ok=[self.port replaceProtectedState:next expected:previous error:&error];[self observe:error];return ok&&!error;
}
- (NSMutableDictionary *)loadState {
  NSError *error=nil;NSData *bytes=[self.port protectedState:&error];[self observe:error];if(error)return nil;
  NSMutableDictionary *state=nil;
  if(!bytes){
    BOOL exists=[self.port installationExists:&error];[self observe:error];if(error||exists||![self timeAvailable])return nil;
    NSString *installation=NSUUID.UUID.UUIDString.lowercaseString;
    state=[@{@"format":EMFormat,@"namespaceHash":EMHash(self.namespace),@"idHash":EMHash(self.identifier),@"slot":self.slot,@"installation":installation,@"revision":@0,@"current":@"original",@"generations":[NSMutableArray new],@"backups":[NSMutableArray new],@"journal":@{@"kind":@"initialize",@"target":installation,@"baseRevision":@0,@"candidatePair":NSNull.null,@"candidateKeyHash":NSNull.null}}mutableCopy];
    if(![self writeState:state previous:nil])return nil;bytes=EMEncode(state);
  }else{
    if(bytes.length>65536)return nil;state=[NSJSONSerialization JSONObjectWithData:bytes options:NSJSONReadingMutableContainers error:&error];if(error||![self stateValid:state])return nil;
  }
  NSDictionary *journal=state[@"journal"]==NSNull.null?nil:state[@"journal"];
  BOOL initializing=[journal[@"kind"]isEqual:@"initialize"];
  if(![self.port installation:state[@"installation"] create:initializing error:&error]||error){[self observe:error];return nil;}
  if(journal){
    // On reopen a pre-commit candidate is never installed. For a completed
    // release, recovery completes the intended deletion rather than resurrecting
    // a removed backup. Old/current generations are never retired here.
    NSString *kind=journal[@"kind"],*target=journal[@"target"];
    if(!initializing){NSString *location=([kind isEqual:@"restore"]||[kind isEqual:@"rotate"])?[@"g:"stringByAppendingString:target]:EMBackupLocation(target);
      if(![self.port removeLocation:location error:&error]||error){[self observe:error];return nil;}
      if([kind isEqual:@"release"]){NSMutableArray *kept=[NSMutableArray new];for(NSDictionary *row in state[@"backups"])if(![row[@"token"]isEqual:target])[kept addObject:row];state[@"backups"]=kept;state[@"revision"]=@([state[@"revision"]unsignedLongLongValue]+1);}
    }
    state[@"journal"]=NSNull.null;if(![self writeState:state previous:bytes])return nil;
  }
  return state;
}
- (NSDictionary *)publicInfo:(NSDictionary *)state {
  NSMutableArray *rows=[NSMutableArray new];for(NSDictionary *backup in state[@"backups"])[rows addObject:EMPublic(backup)];
  return @{@"revision":state[@"revision"],@"generationCount":@([state[@"generations"]count]),@"backups":rows,@"source":@"ios-owned-encrypted-storage",@"scope":@"same-install",@"authentication":@"os-vault"};
}
- (BOOL)authPair:(NSString *)location expected:(NSDictionary *)expected key:(NSString *)key {
  NSError *error=nil;NSDictionary *pair=[self.port pairAt:location error:&error];[self observe:error];
  if(error||!EMPair(pair)||(expected&&![pair isEqual:expected])||![self timeAvailable])return NO;
  if(![self.port validateAt:location namespace:self.namespace key:key error:&error]||error){[self observe:error];return NO;}
  NSDictionary *after=[self.port pairAt:location error:&error];[self observe:error];return !error&&[after isEqual:pair]&&[self timeAvailable];
}
- (NSString *)currentKeyHash:(NSDictionary *)state {
  if([state[@"format"]isEqual:@"MIZAR-ENCRYPTED-MAINTENANCE-2"])return state[@"currentKeyHash"];NSError *error=nil;NSString *value=[self.port registeredKeyHash:&error];[self observe:error];return error?nil:value;
}
- (BOOL)verifyCurrent:(NSDictionary *)state key:(NSString *)key { NSString *expected=[self currentKeyHash:state];return !self.physicalUnknown&&expected&&[expected isEqual:EMHash(key)]; }
- (NSDictionary *)rotate:(NSDictionary *)args state:(NSMutableDictionary *)state {
  unsigned long long revision=[state[@"revision"]unsignedLongLongValue];if(![args[@"expectedRevision"]isEqual:state[@"revision"]])return EMFailure(@"STORAGE_ERROR",YES);if(revision>=9007199254740991ULL||[state[@"generations"]count]>=8)return EMFailure(@"RESOURCE_EXHAUSTED",YES);
  NSString *oldKey=args[@"oldKey"],*newKey=args[@"newKey"];if(![self verifyCurrent:state key:oldKey])return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);
  NSData *before=EMEncode(state);state[@"format"]=@"MIZAR-ENCRYPTED-MAINTENANCE-2";state[@"currentKeyHash"]=EMHash(oldKey);NSString *target=NSUUID.UUID.UUIDString.lowercaseString,*location=[@"g:"stringByAppendingString:target];state[@"journal"]=@{@"kind":@"rotate",@"target":target,@"baseRevision":@(revision),@"candidatePair":NSNull.null,@"candidateKeyHash":NSNull.null};if(![self writeState:state previous:before])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);NSData *prepared=EMEncode(state);NSError *error=nil;
  if(![self.port prepareLocation:location error:&error]||error){[self observe:error];return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}if(![self.port backupFrom:[state[@"current"]isEqual:@"original"]?@"original":[@"g:"stringByAppendingString:state[@"current"]] to:location error:&error]||error){[self observe:error];return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}
  NSDictionary *pair=[self.port pairAt:location error:&error];[self observe:error];if(error||!EMPair(pair))return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);state[@"journal"]=@{@"kind":@"rotate",@"target":target,@"baseRevision":@(revision),@"candidatePair":pair,@"candidateKeyHash":EMHash(oldKey)};if(![self writeState:state previous:prepared])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);prepared=EMEncode(state);
  if(![self authPair:location expected:pair key:oldKey])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);if(![self.port rotateAt:location namespace:self.namespace oldKey:oldKey newKey:newKey error:&error]||error){[self observe:error];return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}pair=[self.port pairAt:location error:&error];[self observe:error];if(error||!EMPair(pair))return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);state[@"journal"]=@{@"kind":@"rotate",@"target":target,@"baseRevision":@(revision),@"candidatePair":pair,@"candidateKeyHash":EMHash(newKey)};if(![self writeState:state previous:prepared])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);prepared=EMEncode(state);if(![self authPair:location expected:pair key:newKey])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
  [state[@"generations"]addObject:target];state[@"current"]=target;state[@"currentKeyHash"]=EMHash(newKey);state[@"revision"]=@(revision+1);state[@"journal"]=NSNull.null;if(![self writeState:state previous:prepared])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);return EMSuccess(@{@"requestId":args[@"requestId"],@"rotated":@YES,@"revision":@(revision+1),@"source":@"ios-owned-encrypted-storage",@"scope":@"same-install",@"authentication":@"os-vault"});
}
- (NSDictionary *)mutation:(NSString *)action args:(NSDictionary *)args state:(NSMutableDictionary *)state {
  unsigned long long revision=[state[@"revision"]unsignedLongLongValue];if(![args[@"expectedRevision"]isEqual:state[@"revision"]])return EMFailure(@"STORAGE_ERROR",YES);
  if(revision>=9007199254740991ULL)return EMFailure(@"RESOURCE_EXHAUSTED",YES);
  BOOL backup=[action isEqual:@"createEncryptedStorageBackup"],restore=[action isEqual:@"restoreEncryptedStorageBackup"];
  if((backup&&![self verifyCurrent:state key:args[@"key"]])||(restore&&![self verifyCurrent:state key:args[@"currentKey"]?:args[@"key"]]))return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);
  if(backup&&[state[@"backups"]count]>=4)return EMFailure(@"RESOURCE_EXHAUSTED",YES);
  if(restore&&[state[@"generations"]count]>=8)return EMFailure(@"RESOURCE_EXHAUSTED",YES);
  NSDictionary *selected=nil;if(!backup){for(NSDictionary *row in state[@"backups"])if([row[@"token"]isEqual:args[@"token"]])selected=row;if(!selected)return EMFailure(@"INVALID_ARGUMENT",YES);}
  NSString *target=backup?[@"eb1."stringByAppendingString:NSUUID.UUID.UUIDString.lowercaseString]:restore?NSUUID.UUID.UUIDString.lowercaseString:args[@"token"],*kind=backup?@"backup":restore?@"restore":@"release";
  NSString *location=restore?[@"g:"stringByAppendingString:target]:EMBackupLocation(target);NSError *error=nil;
  if(restore&&(![selected[@"keyHash"]isEqual:EMHash(args[@"key"]) ]||![self authPair:EMBackupLocation(selected[@"token"]) expected:selected[@"pair"] key:args[@"key"]]))return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
  NSData *before=EMEncode(state);state[@"journal"]=@{@"kind":kind,@"target":target,@"baseRevision":@(revision),@"candidatePair":NSNull.null,@"candidateKeyHash":NSNull.null};if(![self writeState:state previous:before])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
  NSData *prepared=EMEncode(state);
  if(backup||restore){
    if(![self.port prepareLocation:location error:&error]||error){[self observe:error];return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}
    BOOL copied=backup?[self.port backupFrom:[state[@"current"]isEqual:@"original"]?@"original":[@"g:"stringByAppendingString:state[@"current"]] to:location error:&error]:[self.port restoreFrom:EMBackupLocation(selected[@"token"]) to:location error:&error];
    [self observe:error];if(!copied||error)return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);
    NSDictionary *pair=[self.port pairAt:location error:&error];[self observe:error];if(error||!EMPair(pair)||(restore&&![pair isEqual:selected[@"pair"]]))return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);
    // New backup bytes are OS-authenticated in the protected preparation record
    // BEFORE the first readonly MMKV open. CRC/SHA alone is never authenticity.
    state[@"journal"]=@{@"kind":kind,@"target":target,@"baseRevision":@(revision),@"candidatePair":pair,@"candidateKeyHash":EMHash(args[@"key"])};
    if(![self writeState:state previous:prepared])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);prepared=EMEncode(state);
    if(![self authPair:location expected:pair key:args[@"key"]])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
    if(backup){NSDictionary *row=@{@"token":target,@"revision":@(revision+1),@"bytes":@([pair[@"data"][@"bytes"]unsignedLongLongValue]+[pair[@"crc"][@"bytes"]unsignedLongLongValue]),@"createdAt":@((unsigned long long)(NSDate.date.timeIntervalSince1970*1000)),@"keyHash":EMHash(args[@"key"]),@"pair":pair};[state[@"backups"]addObject:row];selected=row;}
    else{[state[@"generations"]addObject:target];state[@"current"]=target;}
  }else{
    if(![self.port removeLocation:location error:&error]||error){[self observe:error];return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}NSMutableArray *kept=[NSMutableArray new];for(NSDictionary *row in state[@"backups"])if(![row[@"token"]isEqual:target])[kept addObject:row];state[@"backups"]=kept;
  }
  if(restore&&[state[@"format"]isEqual:@"MIZAR-ENCRYPTED-MAINTENANCE-2"])state[@"currentKeyHash"]=EMHash(args[@"key"]);state[@"revision"]=@(revision+1);state[@"journal"]=NSNull.null;
  if(![self writeState:state previous:prepared])return EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
  NSMutableDictionary *reply=[@{@"requestId":args[@"requestId"],@"source":@"ios-owned-encrypted-storage",@"scope":@"same-install",@"authentication":@"os-vault"}mutableCopy];
  if(backup){NSMutableDictionary *row=[EMPublic(selected)mutableCopy];[row addEntriesFromDictionary:@{@"source":reply[@"source"],@"scope":reply[@"scope"],@"authentication":reply[@"authentication"]}];reply=@{@"requestId":args[@"requestId"],@"backup":row}.mutableCopy;}
  else{reply[restore?@"restored":@"released"]=@YES;reply[@"revision"]=@(revision+1);}return EMSuccess(reply);
}
- (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args {
  @synchronized(MizarEncryptedStorageMaintenance.class){
    BOOL capability=[action isEqual:@"getEncryptedStorageMaintenanceCapabilities"],info=[action isEqual:@"getEncryptedStorageMaintenanceInfo"],backup=[action isEqual:@"createEncryptedStorageBackup"],restore=[action isEqual:@"restoreEncryptedStorageBackup"],release=[action isEqual:@"releaseEncryptedStorageBackup"],rotate=[action isEqual:@"rotateEncryptedStorageKey"];
    NSArray *fields=capability?@[@"namespace"]:info?@[@"namespace",@"id"]:backup?@[@"namespace",@"id",@"key",@"expectedRevision",@"requestId",@"timeout"]:rotate?@[@"namespace",@"id",@"oldKey",@"newKey",@"expectedRevision",@"requestId",@"timeout"]:restore?(args[@"currentKey"]?@[@"namespace",@"id",@"key",@"currentKey",@"token",@"expectedRevision",@"requestId",@"timeout"]:@[@"namespace",@"id",@"key",@"token",@"expectedRevision",@"requestId",@"timeout"]):@[@"namespace",@"id",@"token",@"expectedRevision",@"requestId",@"timeout"];
    if(!(capability||info||backup||restore||release||rotate)||!EMExact(args,fields)||!EMNamespace(args[@"namespace"])||![args[@"namespace"]isEqual:self.namespace]||(!capability&&(!EMPattern(args[@"id"],@"\\A[A-Za-z0-9_-]{1,64}\\z")||![args[@"id"]isEqual:self.identifier])))return EMFailure(@"INVALID_ARGUMENT",YES);
    if(capability)return EMSuccess(self.class.capabilities);
    if(!info&&(!EMPattern(args[@"requestId"],@"\\Aencrypted-maintenance-[1-9][0-9]*-[1-9][0-9]*\\z")||[args[@"requestId"]length]>96||!EMNumber(args[@"timeout"],120000)||[args[@"timeout"]unsignedIntegerValue]<1||!EMNumber(args[@"expectedRevision"],9007199254740990.0)||((backup||restore)&&!EMPattern(args[@"key"],@"\\A[!-~]{16}\\z"))||((restore||release)&&!EMToken(args[@"token"]))))return EMFailure(@"INVALID_ARGUMENT",YES);
    if((args[@"currentKey"]&&!EMPattern(args[@"currentKey"],@"\\A[!-~]{16}\\z"))||(rotate&&(!EMPattern(args[@"oldKey"],@"\\A[!-~]{16}\\z")||!EMPattern(args[@"newKey"],@"\\A[!-~]{16}\\z")||[args[@"oldKey"]isEqual:args[@"newKey"]])))return EMFailure(@"INVALID_ARGUMENT",YES);
    if(EMBlocked[self.slot])return EMFailure(@"STORAGE_ERROR",NO);
    self.physicalUnknown=NO;self.deadline=NSProcessInfo.processInfo.systemUptime+(info?30:[args[@"timeout"]doubleValue]/1000.0);
    BOOL acquired=NO;NSDictionary *result=nil;
    @try{
      acquired=self.lease&&self.lease(YES);if(!acquired)return EMFailure(@"RESOURCE_EXHAUSTED",YES);
      NSError *probeError=nil;NSData *existing=[self.port protectedState:&probeError];[self observe:probeError];if(probeError)return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);NSString *supplied=rotate?args[@"oldKey"]:restore?(args[@"currentKey"]?:args[@"key"]):backup?args[@"key"]:nil;if(!existing&&supplied){NSString *originalHash=[self.port registeredKeyHash:&probeError];[self observe:probeError];if(probeError||![originalHash isEqual:EMHash(supplied)])return EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}
      NSMutableDictionary *state=[self loadState];result=state?(info?EMSuccess([self publicInfo:state]):rotate?[self rotate:args state:state]:[self mutation:action args:args state:state]):EMFailure([self timeAvailable]?@"STORAGE_ERROR":@"TIMEOUT",!self.physicalUnknown);
    }@catch(__unused NSException *exception){result=EMFailure(@"STORAGE_ERROR",!self.physicalUnknown);}
    @finally{
      if(acquired&&!self.physicalUnknown){@try{if(!self.lease(NO))self.physicalUnknown=YES;}@catch(__unused NSException *exception){self.physicalUnknown=YES;}}
      if(self.physicalUnknown){if(!EMBlocked)EMBlocked=[NSMutableDictionary new];EMBlocked[self.slot]=self;}
    }
    return self.physicalUnknown?EMFailure(@"STORAGE_ERROR",NO):(result?:EMFailure(@"STORAGE_ERROR",YES));
  }
}
- (NSString *)resolveCurrentRoot { return [self resolveCurrentSelection][@"root"]; }
- (NSDictionary *)resolveCurrentSelection {
  @synchronized(MizarEncryptedStorageMaintenance.class){
    if(EMBlocked[self.slot])return nil;self.physicalUnknown=NO;self.deadline=NSProcessInfo.processInfo.systemUptime+30;BOOL acquired=NO;NSString *root=nil,*keyHash=nil;
    @try{acquired=self.lease&&self.lease(YES);if(!acquired)return nil;NSError *error=nil;NSData *raw=[self.port protectedState:&error];[self observe:error];
      if(!error&&!raw){BOOL existing=[self.port installationExists:&error];[self observe:error];if(!error&&!existing){root=[self.port rootForLocation:@"original" error:&error];keyHash=[self.port registeredKeyHash:&error];}}
      else if(!error){NSDictionary *state=[self loadState];if(state){root=[self.port rootForLocation:[state[@"current"]isEqual:@"original"]?@"original":[@"g:"stringByAppendingString:state[@"current"]] error:&error];keyHash=[self currentKeyHash:state];}}
      [self observe:error];if(error)root=nil;}
    @catch(__unused NSException *exception){root=nil;}
    @finally{if(acquired&&!self.physicalUnknown){@try{if(!self.lease(NO))self.physicalUnknown=YES;}@catch(__unused NSException *exception){self.physicalUnknown=YES;}}if(self.physicalUnknown){if(!EMBlocked)EMBlocked=[NSMutableDictionary new];EMBlocked[self.slot]=self;root=nil;}}
    if(!root||self.physicalUnknown)return nil;return @{@"root":root,@"keyHash":keyHash?:NSNull.null};
  }
}
@end
