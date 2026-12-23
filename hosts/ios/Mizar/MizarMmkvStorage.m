// Native init/mmkvWithID/encode/decode adapted from the existing
// Mizar/modules/MizarMmkvModule.m (Copyright 2026 Mizar).
// Modified for Mizar: private IDs/root, JSON facade, verified retained-source
// migration; no commerce environment, session callbacks or encryption keys.
#import "MizarMmkvStorage.h"
#import "MizarStorageMigration.h"
#import "MizarStorageInspection.h"
#import "MizarEncryptedStorageMaintenance.h"
#import <MMKV/MMKV.h>
#import <CommonCrypto/CommonDigest.h>

static NSString *const StoreID = @"mizar.runtime.storage.v1";
static NSString *const MetadataID = @"mizar.runtime.storage.metadata.v1";
static NSString *Root;
static NSString *LegacyPath;

@interface MizarMmkvPort : NSObject <MizarStoragePort, MizarStorageInspectionPort>
@property(nonatomic, strong) MMKV *kv;
@end
@interface MizarMmkvStorage (EncryptedInternal)
+ (MizarMmkvPort *)checkedOpen:(NSString *)identifier;
@end

static NSString *EncryptedDigest(NSString *value) {
  NSData *data=[value dataUsingEncoding:NSUTF8StringEncoding];unsigned char hash[CC_SHA256_DIGEST_LENGTH];CC_SHA256(data.bytes,(CC_LONG)data.length,hash);
  NSMutableString *result=[NSMutableString new];for(NSUInteger index=0;index<sizeof(hash);index++)[result appendFormat:@"%02x",hash[index]];return result;
}
static NSDictionary *EncryptedFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Encrypted storage operation failed; existing data preserved."}};}
static BOOL EncryptedExact(NSDictionary *args,NSArray *allowed){if(![args isKindOfClass:NSDictionary.class]||args.count!=allowed.count)return NO;for(id key in args)if(![allowed containsObject:key])return NO;return YES;}
static BOOL EncryptedString(id value){return [value isKindOfClass:NSString.class];}
@interface MizarEncryptedEntry:NSObject
@property(nonatomic,strong) MizarMmkvPort *port;
@property(nonatomic,copy) NSString *fingerprint;
@property(nonatomic) NSUInteger references;
@property(nonatomic,copy) NSString *resolvedRoot;
@property(nonatomic) BOOL closeUnknown;
// A synchronous SDK entry may throw before returning an owned kv. Keep its
// actual original owner/exception and namespace slot obligation, never retry
// close on a handle we did not obtain or expose these private identities.
@property(nonatomic,strong) MizarEncryptedStorageOwner *unknownOpeningOwner;
@property(nonatomic,strong) NSException *unknownOpeningFailure;
@property(nonatomic,copy) NSString *namespaceGroup;
@property(nonatomic,copy) NSString *metadataIdentity;
@end
@implementation MizarEncryptedEntry @end
@interface MizarEncryptedOwned:NSObject
@property(nonatomic,strong) MizarEncryptedEntry *entry;
@property(nonatomic,copy) NSString *slot;
@property(nonatomic,copy) NSString *namespace;
@end
@implementation MizarEncryptedOwned @end
@interface MizarEncryptedStorageOwner ()
@property(nonatomic,strong) NSMutableDictionary<NSString *,MizarEncryptedOwned *> *handles;
@property(nonatomic) BOOL disposed;
@end
static NSMutableDictionary<NSString *,MizarEncryptedEntry *> *EncryptedEntries;
static MizarMmkvPort *EncryptedMetadata;
static NSMutableSet<NSString *> *EncryptedMaintenanceLeases;
static MizarEncryptedStorageMaintenance *EncryptedMaintenance(NSString *space,NSString *identifier) {
  NSString *slot=[@"mizar.encrypted.v1." stringByAppendingString:EncryptedDigest([NSString stringWithFormat:@"%@%C%@",space,0,identifier])];
  return [MizarEncryptedStorageMaintenance forRoot:Root namespace:space identifier:identifier exclusiveLease:^BOOL(BOOL acquire){
    // All host products/runtimes use the original process-owned storage queue.
    // A retained zero-reference entry means its real close is UNKNOWN, not free.
    if(!EncryptedMaintenanceLeases)EncryptedMaintenanceLeases=[NSMutableSet new];
    if(acquire){if(EncryptedEntries[slot]||[EncryptedMaintenanceLeases containsObject:slot])return NO;[EncryptedMaintenanceLeases addObject:slot];return YES;}
    if(![EncryptedMaintenanceLeases containsObject:slot])return NO;[EncryptedMaintenanceLeases removeObject:slot];return YES;
  }];
}
@implementation MizarEncryptedStorageOwner
+ (NSArray<NSString *> *)operations{return @[@"encryptedStorageOpen",@"encryptedStorageInvoke",@"encryptedStorageClose"];}
- (instancetype)init{if((self=[super init]))self.handles=[NSMutableDictionary new];return self;}
- (NSDictionary *)open:(NSDictionary *)args {
  NSString *space=args[@"namespace"],*identifier=args[@"id"],*key=args[@"key"];
  if(!EncryptedExact(args,@[@"namespace",@"id",@"key"])||![MizarStorageInspection validArguments:@{@"namespace":space?:NSNull.null} action:@"flushStorage"]||!EncryptedString(identifier)||[identifier rangeOfString:@"\\A[A-Za-z0-9_-]{1,64}\\z" options:NSRegularExpressionSearch].location==NSNotFound||!EncryptedString(key)||[key rangeOfString:@"\\A[!-~]{16}\\z" options:NSRegularExpressionSearch].location==NSNotFound)return EncryptedFailure(@"INVALID_ARGUMENT");
  if(self.handles.count>=8)return EncryptedFailure(@"RESOURCE_EXHAUSTED");
  if(![MizarMmkvStorage available])return EncryptedFailure(@"STORAGE_ERROR");
  if(!EncryptedMetadata)EncryptedMetadata=[MizarMmkvStorage checkedOpen:@"mizar.runtime.encrypted.metadata.v1"];
  if(!EncryptedEntries)EncryptedEntries=[NSMutableDictionary new];
  NSString *group=[NSString stringWithFormat:@"e:%@:",EncryptedDigest(space)],*identity=[group stringByAppendingString:EncryptedDigest(identifier)],*slot=[@"mizar.encrypted.v1." stringByAppendingString:EncryptedDigest([NSString stringWithFormat:@"%@%C%@",space,0,identifier])],*fingerprint=EncryptedDigest(key);
  NSString *recorded=[EncryptedMetadata read:identity];BOOL data=[NSFileManager.defaultManager fileExistsAtPath:[Root stringByAppendingPathComponent:slot]];
  if((recorded&&!data)||(!recorded&&data))return EncryptedFailure(@"STORAGE_ERROR");
  if(!recorded){NSMutableSet<NSString *> *slots=[NSMutableSet new];for(NSString *name in [EncryptedMetadata allKeys])if([name hasPrefix:group])[slots addObject:name];for(MizarEncryptedEntry *unknown in EncryptedEntries.allValues)if(unknown.closeUnknown&&[unknown.namespaceGroup isEqual:group]&&unknown.metadataIdentity)[slots addObject:unknown.metadataIdentity];if(slots.count>=8)return EncryptedFailure(@"RESOURCE_EXHAUSTED");}
  if([EncryptedMaintenanceLeases containsObject:slot]||[MizarEncryptedStorageMaintenance isPhysicallyBlockedNamespace:space identifier:identifier])return EncryptedFailure(@"STORAGE_ERROR");
  MizarEncryptedEntry *entry=EncryptedEntries[slot];if(entry&&(entry.closeUnknown||![entry.fingerprint isEqual:fingerprint]))return EncryptedFailure(@"STORAGE_ERROR");
  NSDictionary *selection=entry?@{@"root":entry.resolvedRoot,@"keyHash":entry.fingerprint}:[EncryptedMaintenance(space,identifier) resolveCurrentSelection];NSString *resolvedRoot=selection[@"root"];if(!resolvedRoot||(recorded&&![selection[@"keyHash"]isEqual:fingerprint]))return EncryptedFailure(@"STORAGE_ERROR");
  NSString *path=[resolvedRoot stringByAppendingPathComponent:slot];BOOL resolvedData=[NSFileManager.defaultManager fileExistsAtPath:path],crc=[NSFileManager.defaultManager fileExistsAtPath:[path stringByAppendingString:@".crc"]];if(resolvedData!=crc||(resolvedData&&![MMKV isFileValid:slot rootPath:resolvedRoot])||(recorded&&!resolvedData))return EncryptedFailure(@"STORAGE_ERROR");
  if(!entry){
    // Construct arguments BEFORE the SDK-entry boundary. Conversion/validation
    // failure never fabricates a physical SDK obligation; explicit nil is known.
    NSData *cryptKey=[key dataUsingEncoding:NSASCIIStringEncoding];if(!cryptKey||cryptKey.length!=16)return EncryptedFailure(@"STORAGE_ERROR");MMKV *kv=nil;
    @try{kv=[MMKV mmkvWithID:slot cryptKey:cryptKey rootPath:resolvedRoot mode:MMKVSingleProcess expectedCapacity:0];}
    @catch(NSException *failure){MizarEncryptedEntry *unknown=[MizarEncryptedEntry new];unknown.fingerprint=fingerprint;unknown.resolvedRoot=resolvedRoot;unknown.closeUnknown=YES;unknown.unknownOpeningOwner=self;unknown.unknownOpeningFailure=failure;unknown.namespaceGroup=group;unknown.metadataIdentity=identity;EncryptedEntries[slot]=unknown;@throw failure;}
    if(!kv)return EncryptedFailure(@"STORAGE_ERROR");
    @try{MizarMmkvPort *port=[MizarMmkvPort new];port.kv=kv;if(!recorded){if(![port write:@"mizar.encrypted.v1" key:@"@format"])[NSException raise:@"MizarEncryptedError" format:@"Encrypted store initialization failed."];[port flush];if(![EncryptedMetadata write:fingerprint key:identity])[NSException raise:@"MizarEncryptedError" format:@"Encrypted metadata initialization failed."];[EncryptedMetadata flush];if(![[EncryptedMetadata read:identity]isEqual:fingerprint])[NSException raise:@"MizarEncryptedError" format:@"Encrypted metadata verification failed."];}
      if(![[port read:@"@format"]isEqual:@"mizar.encrypted.v1"])[NSException raise:@"MizarEncryptedError" format:@"Encrypted store verification failed."];
      entry=[MizarEncryptedEntry new];entry.port=port;entry.fingerprint=fingerprint;entry.resolvedRoot=resolvedRoot;EncryptedEntries[slot]=entry;
    }@catch(NSException *error){
      @try{[kv close];}@catch(__unused NSException *closeError){MizarEncryptedEntry *unknown=[MizarEncryptedEntry new];unknown.port=[MizarMmkvPort new];unknown.port.kv=kv;unknown.fingerprint=fingerprint;unknown.resolvedRoot=resolvedRoot;unknown.closeUnknown=YES;unknown.namespaceGroup=group;unknown.metadataIdentity=identity;EncryptedEntries[slot]=unknown;}
      @throw error;
    }
  }
  entry.references++;MizarEncryptedOwned *owned=[MizarEncryptedOwned new];owned.entry=entry;owned.slot=slot;owned.namespace=space;NSString *handle=NSUUID.UUID.UUIDString.lowercaseString;self.handles[handle]=owned;return @{@"data":@{@"handle":handle}};
}
- (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args {
  if(self.disposed)return EncryptedFailure(@"CANCELLED");
  @try{
    if([action isEqual:@"encryptedStorageOpen"])return [self open:args];
    NSString *handle=args[@"handle"];if(!EncryptedString(handle))return EncryptedFailure(@"INVALID_ARGUMENT");MizarEncryptedOwned *owned=self.handles[handle];if(!owned)return EncryptedFailure(@"INVALID_ARGUMENT");
    if([action isEqual:@"encryptedStorageClose"]){if(!EncryptedExact(args,@[@"handle"]))return EncryptedFailure(@"INVALID_ARGUMENT");[self.handles removeObjectForKey:handle];[self release:owned];return @{@"data":NSNull.null};}
    NSString *space=args[@"namespace"],*operation=args[@"operation"];if(![action isEqual:@"encryptedStorageInvoke"]||!EncryptedString(space)||![space isEqual:owned.namespace]||!EncryptedString(operation))return EncryptedFailure(@"INVALID_ARGUMENT");
    if([operation isEqual:@"inspectStorage"]){if(!EncryptedExact(args,@[@"handle",@"namespace",@"operation",@"includeValues"]))return EncryptedFailure(@"INVALID_ARGUMENT");return [MizarStorageInspection perform:operation arguments:@{@"namespace":space,@"includeValues":args[@"includeValues"]} port:owned.entry.port];}
    if([operation isEqual:@"clearStorage"]){if(!EncryptedExact(args,@[@"handle",@"namespace",@"operation"]))return EncryptedFailure(@"INVALID_ARGUMENT");return [MizarStorageInspection perform:operation arguments:@{@"namespace":space} port:owned.entry.port];}
    NSString *key=args[@"key"];if(!EncryptedString(key)||![key hasPrefix:space]||![MizarStorageMigration validKey:key])return EncryptedFailure(@"INVALID_ARGUMENT");MizarMmkvPort *port=owned.entry.port;
    if([operation isEqual:@"setStorage"]){NSString *value=args[@"value"];if(!EncryptedExact(args,@[@"handle",@"namespace",@"operation",@"key",@"value"])||![MizarStorageMigration validJSON:value])return EncryptedFailure(@"INVALID_ARGUMENT");NSUInteger bytes=[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding];if(bytes>2*1024*1024)return EncryptedFailure(@"RESOURCE_EXHAUSTED");NSDictionary *inspection=[MizarStorageInspection perform:@"inspectStorage" arguments:@{@"namespace":space,@"includeValues":@YES} port:port];if(inspection[@"error"])return inspection;NSArray *entries=inspection[@"data"][@"entries"];BOOL existing=NO;unsigned long long total=bytes;for(NSDictionary *entry in entries){if([entry[@"key"]isEqual:key])existing=YES;else total+=[entry[@"valueBytes"]unsignedLongLongValue];}if(total>32ULL*1024*1024||(!existing&&entries.count>=4096))return EncryptedFailure(@"RESOURCE_EXHAUSTED");if(![port write:value key:key])return EncryptedFailure(@"STORAGE_ERROR");[port flush];if(![[port read:key]isEqual:value])return EncryptedFailure(@"STORAGE_ERROR");return @{@"data":NSNull.null};}
    if(!EncryptedExact(args,@[@"handle",@"namespace",@"operation",@"key"]))return EncryptedFailure(@"INVALID_ARGUMENT");
    if([operation isEqual:@"getStorage"]){NSString *value=[port read:key];if(value&&![MizarStorageMigration validJSON:value])return EncryptedFailure(@"STORAGE_ERROR");return @{@"data":value?:NSNull.null};}
    if([operation isEqual:@"removeStorage"]){[port remove:key];[port flush];return @{@"data":NSNull.null};}return EncryptedFailure(@"INVALID_ARGUMENT");
  }@catch(__unused NSException *error){return EncryptedFailure(@"STORAGE_ERROR");}
}
- (void)release:(MizarEncryptedOwned *)owned {
  if(owned.entry.references>0)owned.entry.references--;
  if(owned.entry.references==0&&!owned.entry.closeUnknown){@try{[owned.entry.port.kv close];[EncryptedEntries removeObjectForKey:owned.slot];}@catch(NSException *error){owned.entry.closeUnknown=YES;@throw error;}}
}
- (void)dispose {if(self.disposed)return;self.disposed=YES;for(MizarEncryptedOwned *owned in self.handles.allValues){@try{[self release:owned];}@catch(__unused NSException *error){/* Retained globally; never retry an unknown close. */}}[self.handles removeAllObjects];}
@end
@implementation MizarMmkvPort
- (BOOL)contains:(NSString *)key { return [self.kv containsKey:key]; }
- (NSString *)read:(NSString *)key {
  NSString *value = [self.kv getStringForKey:key defaultValue:nil];
  if (!value && [self contains:key]) [NSException raise:@"MizarStorageError" format:@"MMKV value is not a string."];
  return value;
}
- (BOOL)write:(NSString *)value key:(NSString *)key {
  if (![self.kv setString:value forKey:key]) return NO;
  return [self contains:key] && [[self read:key] isEqualToString:value];
}
- (void)remove:(NSString *)key {
  [self.kv removeValueForKey:key];
  if ([self contains:key]) [NSException raise:@"MizarStorageError" format:@"MMKV removal failed."];
}
- (void)flush { [self.kv sync]; }
- (NSArray *)allKeys { return [self.kv allKeys]; }
- (void)trim { [self.kv trim]; }
- (NSUInteger)totalSize { return [self.kv totalSize]; }
- (NSUInteger)actualSize { return [self.kv actualSize]; }
@end

@implementation MizarMmkvStorage
+ (NSString *)encryptedRegistrationFingerprint:(NSString *)namespace identifier:(NSString *)identifier {
  if(!Root)return nil;if(!EncryptedMetadata)EncryptedMetadata=[self checkedOpen:@"mizar.runtime.encrypted.metadata.v1"];return [EncryptedMetadata read:[NSString stringWithFormat:@"e:%@:%@",EncryptedDigest(namespace),EncryptedDigest(identifier)]];
}
+ (NSDictionary *)performEncryptedMaintenance:(NSString *)action arguments:(NSDictionary *)args {
  if(![args isKindOfClass:NSDictionary.class])return @{@"data":NSNull.null,@"error":@{@"code":@"INVALID_ARGUMENT",@"message":@"Invalid encrypted maintenance arguments."},@"maintenancePhysicalComplete":@YES};
  NSString *space=args[@"namespace"],*identifier=args[@"id"];
  if(![args isKindOfClass:NSDictionary.class]||![MizarStorageInspection validArguments:@{@"namespace":space?:NSNull.null} action:@"flushStorage"]||(![action isEqual:@"getEncryptedStorageMaintenanceCapabilities"]&&(![identifier isKindOfClass:NSString.class]||[identifier rangeOfString:@"\\A[A-Za-z0-9_-]{1,64}\\z" options:NSRegularExpressionSearch].location==NSNotFound)))return @{@"data":NSNull.null,@"error":@{@"code":@"INVALID_ARGUMENT",@"message":@"Invalid encrypted maintenance arguments."},@"maintenancePhysicalComplete":@YES};
  if(!Root)return @{@"data":NSNull.null,@"error":@{@"code":@"STORAGE_ERROR",@"message":@"Original MMKV root is unavailable."},@"maintenancePhysicalComplete":@YES};
  if(![action isEqual:@"getEncryptedStorageMaintenanceCapabilities"]){
    @try{
      // A maintenance query may use only one of the ORIGINAL registered slots.
      // It must never mint a new OS vault/base for an arbitrary caller ID.
      NSString *metadataID=@"mizar.runtime.encrypted.metadata.v1",*metadataPath=[Root stringByAppendingPathComponent:metadataID];
      BOOL data=[NSFileManager.defaultManager fileExistsAtPath:metadataPath],crc=[NSFileManager.defaultManager fileExistsAtPath:[metadataPath stringByAppendingString:@".crc"]];
      if(data!=crc||(data&&![MMKV isFileValid:metadataID rootPath:Root]))[NSException raise:@"MizarEncryptedError" format:@"Original encrypted metadata is corrupt."];
      if(!data)return @{@"data":NSNull.null,@"error":@{@"code":@"INVALID_ARGUMENT",@"message":@"Maintenance requires an existing registered encrypted store."},@"maintenancePhysicalComplete":@YES};
      if(!EncryptedMetadata)EncryptedMetadata=[self checkedOpen:metadataID];
      NSString *identity=[NSString stringWithFormat:@"e:%@:%@",EncryptedDigest(space),EncryptedDigest(identifier)],*fingerprint=[EncryptedMetadata read:identity];
      if(!fingerprint)return @{@"data":NSNull.null,@"error":@{@"code":@"INVALID_ARGUMENT",@"message":@"Maintenance requires an existing registered encrypted store."},@"maintenancePhysicalComplete":@YES};
      NSString *slot=[@"mizar.encrypted.v1." stringByAppendingString:EncryptedDigest([NSString stringWithFormat:@"%@%C%@",space,0,identifier])],*path=[Root stringByAppendingPathComponent:slot];
      if([fingerprint rangeOfString:@"\\A[0-9a-f]{64}\\z" options:NSRegularExpressionSearch].location==NSNotFound||![NSFileManager.defaultManager fileExistsAtPath:path]||![NSFileManager.defaultManager fileExistsAtPath:[path stringByAppendingString:@".crc"]]||![MMKV isFileValid:slot rootPath:Root])[NSException raise:@"MizarEncryptedError" format:@"Original registered encrypted slot is missing or corrupt."];
    }@catch(__unused NSException *error){return @{@"data":NSNull.null,@"error":@{@"code":@"STORAGE_ERROR",@"message":@"Original encrypted registration could not be verified."},@"maintenancePhysicalComplete":@YES};}
  }
  return [EncryptedMaintenance(space,[action isEqual:@"getEncryptedStorageMaintenanceCapabilities"]?@"capabilities":identifier) perform:action arguments:args];
}
+ (BOOL)initializeOnMainThread {
  if (!NSThread.isMainThread) return NO;
  if (Root) return YES;
  @try {
    NSError *error = nil;
    NSURL *support = [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:&error];
    if (!support || error) return NO;
    NSURL *directory = [support URLByAppendingPathComponent:@"Mizar/mmkv-v1" isDirectory:YES];
    NSDictionary *protection = @{NSFileProtectionKey:NSFileProtectionCompleteUntilFirstUserAuthentication};
    if (![NSFileManager.defaultManager createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:protection error:&error] ||
        ![NSFileManager.defaultManager setAttributes:protection ofItemAtPath:directory.path error:&error]) return NO;
    NSString *initialized = [MMKV initializeMMKV:directory.path logLevel:MMKVLogNone];
    if (!initialized.length) return NO;
    Root = initialized;
    LegacyPath = [[support URLByAppendingPathComponent:@"Mizar/storage.json"] path];
    return YES;
  } @catch (__unused NSException *exception) { return NO; }
}
+ (MizarMmkvPort *)checkedOpen:(NSString *)identifier {
  NSString *path = [Root stringByAppendingPathComponent:identifier];
  BOOL exists = [NSFileManager.defaultManager fileExistsAtPath:path];
  BOOL crc = [NSFileManager.defaultManager fileExistsAtPath:[path stringByAppendingString:@".crc"]];
  if (exists != crc || (exists && ![MMKV isFileValid:identifier rootPath:Root]))
    [NSException raise:@"MizarStorageError" format:@"MMKV data is missing or corrupt; preserved for recovery."];
  MMKV *kv = [MMKV mmkvWithID:identifier cryptKey:nil rootPath:Root mode:MMKVSingleProcess expectedCapacity:0];
  if (!kv) [NSException raise:@"MizarStorageError" format:@"MMKV handle is unavailable."];
  MizarMmkvPort *port = [MizarMmkvPort new]; port.kv = kv;
  return port;
}
+ (MizarMmkvPort *)open {
  static MizarMmkvPort *target;
  static MizarMmkvPort *metadata;
  if (!Root) [NSException raise:@"MizarStorageError" format:@"MMKV initialization failed."];
  if (target) { (void)metadata; return target; }
  BOOL targetExisted = [NSFileManager.defaultManager fileExistsAtPath:[Root stringByAppendingPathComponent:StoreID]];
  MizarMmkvPort *marker = [self checkedOpen:MetadataID];
  if ([marker contains:@"legacy-storage-v1"] && !targetExisted)
    [NSException raise:@"MizarStorageError" format:@"Migrated MMKV data is missing; source preserved."];
  MizarMmkvPort *candidate = [self checkedOpen:StoreID];
  [MizarStorageMigration migrate:^NSDictionary *{
    if (![NSFileManager.defaultManager fileExistsAtPath:LegacyPath]) return @{};
    NSError *error = nil;
    NSData *bytes = [NSData dataWithContentsOfFile:LegacyPath options:0 error:&error];
    id all = bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:&error] : nil;
    if (error || ![all isKindOfClass:NSDictionary.class])
      [NSException raise:@"MizarStorageError" format:@"Legacy JSON storage is unreadable; original preserved."];
    return all;
  } target:candidate metadata:marker];
  target = candidate; metadata = marker; // Process-owned, only after verified migration.
  return target;
}
+ (BOOL)available {
  @try { return [self open] != nil; } @catch (__unused NSException *exception) { return NO; }
}
+ (NSDictionary *)perform:(NSString *)key value:(NSString *)value mode:(NSInteger)mode {
  @try {
    MizarMmkvPort *store = [self open];
    if (mode == 0) {
      NSString *saved = [store read:key];
      if (saved && ![MizarStorageMigration validJSON:saved]) [NSException raise:@"MizarStorageError" format:@"MMKV JSON value is invalid."];
      return @{@"data":saved ?: NSNull.null};
    }
    if (mode == 1) {
      if (!value || ![store write:value key:key]) [NSException raise:@"MizarStorageError" format:@"MMKV write failed."];
    } else [store remove:key];
    [store flush];
    if (mode == 1 && ![[store read:key] isEqualToString:value]) [NSException raise:@"MizarStorageError" format:@"MMKV sync verification failed."];
    return @{@"data":NSNull.null};
  } @catch (__unused NSException *exception) {
    return @{@"data":NSNull.null, @"error":@{@"code":@"STORAGE_ERROR", @"message":@"Unable to read or persist application MMKV storage; legacy data is preserved."}};
  }
}
+ (NSDictionary *)performAction:(NSString *)action arguments:(NSDictionary *)args {
  if (![MizarStorageInspection validArguments:args action:action]) {
    return @{@"data":NSNull.null, @"error":@{@"code":@"INVALID_ARGUMENT", @"message":@"Invalid application storage inspection arguments."}};
  }
  @try {
    return [MizarStorageInspection perform:action arguments:args port:[self open]];
  } @catch (__unused NSException *exception) {
    return @{@"data":NSNull.null, @"error":@{@"code":@"STORAGE_ERROR", @"message":@"Unable to inspect or synchronize application MMKV storage."}};
  }
}
@end
