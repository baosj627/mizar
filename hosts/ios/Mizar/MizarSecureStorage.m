#import "MizarSecureStorage.h"
#import "MizarStorageMigration.h"
#import "MizarMediaRecovery.h"
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#include <math.h>

static NSDictionary *SecureFailure(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Protected storage operation did not complete; no plaintext fallback."}}; }
static NSData *SecureUTF8(id value) {
  if (![value isKindOfClass:NSString.class]) return nil; NSString *text=value;
  for (NSUInteger i=0;i<text.length;i++) { unichar c=[text characterAtIndex:i]; if(CFStringIsSurrogateHighCharacter(c)){if(++i>=text.length||!CFStringIsSurrogateLowCharacter([text characterAtIndex:i]))return nil;}else if(CFStringIsSurrogateLowCharacter(c))return nil; }
  return [text dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
}
static BOOL SecureKey(id value) { NSData *bytes=SecureUTF8(value);if(!bytes||bytes.length>256||[value length]>256)return NO;for(NSUInteger i=0;i<[value length];i++){unichar c=[value characterAtIndex:i];if(!(c==9||c==10||c==11||c==12||c==13||c==32||c==160||c==0x1680||(c>=0x2000&&c<=0x200A)||c==0x2028||c==0x2029||c==0x202F||c==0x205F||c==0x3000||c==0xFEFF))return YES;}return NO; }
static BOOL SecureNamespace(id value) { if(![value isKindOfClass:NSString.class]||[value length]>1024||![value hasSuffix:@":"])return NO;for(NSUInteger i=0;i<[value length];i++)if([value characterAtIndex:i]<32||[value characterAtIndex:i]>126)return NO;return [MizarStorageMigration validKey:[value stringByAppendingString:@"probe"]]; }
static BOOL SecureTree(id value,NSUInteger depth,NSUInteger *nodes) {
  if(depth>16||++*nodes>1024)return NO;
  if([value isKindOfClass:NSString.class])return SecureUTF8(value)!=nil;
  if(value==NSNull.null)return YES;
  if([value isKindOfClass:NSNumber.class])return isfinite([value doubleValue]);
  if([value isKindOfClass:NSArray.class]){for(id item in value)if(!SecureTree(item,depth+1,nodes))return NO;return YES;}
  if([value isKindOfClass:NSDictionary.class]){for(id key in value)if(!SecureUTF8(key)||!SecureTree(value[key],depth+1,nodes))return NO;return YES;}return NO;
}
static BOOL SecureJSONBound(id value,NSUInteger maximum) { NSData *data=SecureUTF8(value);if(!data||data.length>maximum||[value length]>maximum)return NO;NSError *error=nil;id tree=[NSJSONSerialization JSONObjectWithData:data options:NSJSONReadingFragmentsAllowed error:&error];NSUInteger nodes=0;return !error&&tree&&SecureTree(tree,0,&nodes); }
static NSString *SecureHash(NSString *value) { NSData *data=SecureUTF8(value);unsigned char digest[CC_SHA256_DIGEST_LENGTH];CC_SHA256(data.bytes,(CC_LONG)data.length,digest);NSMutableString *text=[NSMutableString new];for(NSUInteger i=0;i<sizeof(digest);i++)[text appendFormat:@"%02x",digest[i]];return text; }
static NSError *SecureOSFailure(OSStatus status) { return [NSError errorWithDomain:@"MizarProtectedStore" code:status userInfo:nil]; }
@interface MizarKeychainPort : NSObject<MizarSecureStoragePort>
@end
@implementation MizarKeychainPort
- (NSMutableDictionary *)query:(NSString *)service account:(NSString * _Nullable)account {
  NSMutableDictionary *query=[@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,(__bridge id)kSecAttrService:service,(__bridge id)kSecAttrSynchronizable:@NO} mutableCopy];
  if(account)query[(__bridge id)kSecAttrAccount]=account;return query;
}
- (NSArray<NSString *> *)accounts:(NSString *)service error:(NSError **)error {
  NSMutableDictionary *query=[self query:service account:nil];query[(__bridge id)kSecReturnAttributes]=@YES;query[(__bridge id)kSecMatchLimit]=(__bridge id)kSecMatchLimitAll;
  CFTypeRef result=NULL;OSStatus status=SecItemCopyMatching((__bridge CFDictionaryRef)query,&result);id attributes=CFBridgingRelease(result);
  if(status==errSecItemNotFound)return @[];if(status!=errSecSuccess){if(error)*error=SecureOSFailure(status);return nil;}
  if(![attributes isKindOfClass:NSArray.class]||[attributes count]>64){if(error)*error=SecureOSFailure(errSecDecode);return nil;}
  NSMutableArray *accounts=[NSMutableArray new];for(id row in attributes){if(![row isKindOfClass:NSDictionary.class]||![row[(__bridge id)kSecAttrAccount] isKindOfClass:NSString.class]||![row[(__bridge id)kSecAttrService] isEqual:service]){if(error)*error=SecureOSFailure(errSecDecode);return nil;}[accounts addObject:row[(__bridge id)kSecAttrAccount]];}return accounts;
}
- (NSData *)read:(NSString *)account service:(NSString *)service error:(NSError **)error {
  NSMutableDictionary *query=[self query:service account:account];query[(__bridge id)kSecReturnData]=@YES;query[(__bridge id)kSecMatchLimit]=(__bridge id)kSecMatchLimitOne;
  CFTypeRef result=NULL;OSStatus status=SecItemCopyMatching((__bridge CFDictionaryRef)query,&result);id data=CFBridgingRelease(result);
  if(status!=errSecSuccess||![data isKindOfClass:NSData.class]){if(error)*error=SecureOSFailure(status==errSecSuccess?errSecDecode:status);return nil;}return data;
}
- (BOOL)write:(NSData *)data account:(NSString *)account service:(NSString *)service exists:(BOOL)exists error:(NSError **)error {
  NSMutableDictionary *query=[self query:service account:account];NSDictionary *attributes=@{(__bridge id)kSecValueData:data,(__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly};
  OSStatus status;if(exists)status=SecItemUpdate((__bridge CFDictionaryRef)query,(__bridge CFDictionaryRef)attributes);else{[query addEntriesFromDictionary:attributes];status=SecItemAdd((__bridge CFDictionaryRef)query,NULL);}
  if(status!=errSecSuccess){if(error)*error=SecureOSFailure(status);return NO;}return YES;
}
- (BOOL)remove:(NSString *)account service:(NSString *)service error:(NSError **)error { OSStatus status=SecItemDelete((__bridge CFDictionaryRef)[self query:service account:account]);if(status!=errSecSuccess){if(error)*error=SecureOSFailure(status);return NO;}return YES; }
@end
@implementation MizarSecureStorage
+ (NSArray<NSString *> *)operations { return @[@"setSecureStorage",@"getSecureStorage",@"removeSecureStorage",@"clearSecureStorage"]; }
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args { return [self perform:action arguments:args port:[MizarKeychainPort new]]; }
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port {
  return [self performPurpose:action arguments:args port:port checkpoint:NO hashed:NO];
}
+ (NSDictionary *)checkpointPerform:(NSString *)action arguments:(NSDictionary *)args { return [self checkpointPerform:action arguments:args port:[MizarKeychainPort new]]; }
+ (NSDictionary *)checkpointPerform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port { return [self performPurpose:action arguments:args port:port checkpoint:YES hashed:NO]; }
+ (NSDictionary *)checkpointPerformHash:(NSString *)action arguments:(NSDictionary *)args { return [self checkpointPerformHash:action arguments:args port:[MizarKeychainPort new]]; }
+ (NSDictionary *)checkpointPerformHash:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port { if(![@[@"list",@"get",@"remove",@"markRetiring"]containsObject:action])return SecureFailure(@"UNSUPPORTED");return [self performPurpose:action arguments:args port:port checkpoint:YES hashed:YES]; }
+ (NSDictionary *)performPurpose:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port checkpoint:(BOOL)checkpoint hashed:(BOOL)hashed {
  // Shared across SDK runtimes. Keychain has per-item atomicity, not a namespace transaction.
  @synchronized(self) { @try {
    BOOL set=[action isEqual:checkpoint?@"put":@"setSecureStorage"],clear=!checkpoint&&[action isEqual:@"clearSecureStorage"],list=checkpoint&&[action isEqual:@"list"],get=[action isEqual:checkpoint?@"get":@"getSecureStorage"];
    BOOL mark=checkpoint&&hashed&&[action isEqual:@"markRetiring"];
    NSString *namespaceField=hashed?@"namespaceHash":@"namespace";
    NSArray *fields=clear||list?@[namespaceField]:mark?@[namespaceField,@"key",@"expectedRevision"]:set?@[namespaceField,@"key",@"valueJson"]:@[namespaceField,@"key"];
    NSArray *allowed=checkpoint?(hashed?@[@"list",@"get",@"remove",@"markRetiring"]:@[@"list",@"get",@"put",@"remove"]):self.operations;
    NSUInteger entryLimit=checkpoint?16:64,valueLimit=checkpoint?16384:4096;
    if(![args isKindOfClass:NSDictionary.class])return SecureFailure(@"INVALID_ARGUMENT");
    BOOL namespaceValid=hashed?[args[namespaceField]isKindOfClass:NSString.class]&&[args[namespaceField]rangeOfString:@"^[0-9a-f]{64}$" options:NSRegularExpressionSearch].location!=NSNotFound:SecureNamespace(args[namespaceField]);
    if(![allowed containsObject:action]||![args isKindOfClass:NSDictionary.class]||args.count!=fields.count||!namespaceValid)return SecureFailure(@"INVALID_ARGUMENT");
    for(id field in args)if(![fields containsObject:field])return SecureFailure(@"INVALID_ARGUMENT");
    if((!clear&&!list&&!SecureKey(args[@"key"]))||(set&&!SecureJSONBound(args[@"valueJson"],valueLimit)))return SecureFailure(@"INVALID_ARGUMENT");
    if(mark&&(![args[@"expectedRevision"]isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)args[@"expectedRevision"])==CFBooleanGetTypeID()||!isfinite([args[@"expectedRevision"]doubleValue])||[args[@"expectedRevision"]doubleValue]<0||[args[@"expectedRevision"]doubleValue]>9007199254740990.0||floor([args[@"expectedRevision"]doubleValue])!=[args[@"expectedRevision"]doubleValue]))return SecureFailure(@"INVALID_ARGUMENT");
    NSString *namespaceHash=hashed?args[namespaceField]:SecureHash(args[namespaceField]),*format=checkpoint?@"MIZAR-KEYCHAIN-DOWNLOAD-CHECKPOINT-1":@"MIZAR-KEYCHAIN-1";
    NSString *service=[(checkpoint?@"mizar.download.checkpoint.v1.":@"mizar.secure.v1.") stringByAppendingString:namespaceHash];NSError *error=nil;
    NSArray<NSString *> *accounts=[port accounts:service error:&error];if(!accounts||error||accounts.count>entryLimit)return SecureFailure(@"STORAGE_ERROR");
    NSMutableDictionary<NSString *,NSDictionary *> *records=[NSMutableDictionary new];NSMutableSet *seen=[NSMutableSet new];NSUInteger total=0;
    // Validate every owned record before read/remove/clear/set, never foreign service/access group.
    for(NSString *account in accounts){
      if(![account isKindOfClass:NSString.class]||account.length!=64||[seen containsObject:account])return SecureFailure(@"STORAGE_ERROR");[seen addObject:account];
      NSData *data=[port read:account service:service error:&error];if(error||!data||data.length>32768)return SecureFailure(@"STORAGE_ERROR");
      id record=[NSJSONSerialization JSONObjectWithData:data options:0 error:&error];
      if(error||![record isKindOfClass:NSDictionary.class]||[record count]!=3||![record[@"format"] isEqual:format]||!SecureKey(record[@"key"])||!SecureJSONBound(record[@"valueJson"],valueLimit)||![SecureHash(record[@"key"]) isEqual:account]||records[record[@"key"]])return SecureFailure(@"STORAGE_ERROR");
      total+=SecureUTF8(record[@"valueJson"]).length;if(total>256*1024)return SecureFailure(@"STORAGE_ERROR");records[record[@"key"]]=record;
    }
    if(list){NSMutableArray *entries=[NSMutableArray new];for(NSString *key in [records.allKeys sortedArrayUsingSelector:@selector(compare:)])[entries addObject:@{@"key":key,@"valueJson":records[key][@"valueJson"]}];return @{@"data":@{@"purpose":@"download-checkpoint-v1",@"namespaceHash":namespaceHash,@"entries":entries}};}
    if(get)return checkpoint?@{@"data":@{@"purpose":@"download-checkpoint-v1",@"namespaceHash":namespaceHash,@"valueJson":records[args[@"key"]][@"valueJson"]?:NSNull.null}}:@{@"data":@{@"valueJson":records[args[@"key"]][@"valueJson"]?:NSNull.null}};
    if(mark){
      NSDictionary *old=records[args[@"key"]];NSMutableDictionary *record=old?[NSJSONSerialization JSONObjectWithData:SecureUTF8(old[@"valueJson"]) options:NSJSONReadingMutableContainers error:&error]:nil;
      if(error||![MizarMediaRecovery isValidCheckpointRecord:record namespaceHash:namespaceHash checkpointId:args[@"key"]]||![record[@"revision"]isEqual:args[@"expectedRevision"]])return SecureFailure(@"STORAGE_ERROR");
      if([record[@"state"]isEqual:@"retiring"])return @{@"data":NSNull.null};
      if(![@[@"preparing",@"ready",@"claimed"]containsObject:record[@"state"]])return SecureFailure(@"STORAGE_ERROR");
      record[@"state"]=@"retiring";record[@"revision"]=@([record[@"revision"]unsignedLongLongValue]+1);
      NSData *value=[NSJSONSerialization dataWithJSONObject:record options:0 error:&error];NSString *json=value?[[NSString alloc]initWithData:value encoding:NSUTF8StringEncoding]:nil;
      if(error||!SecureJSONBound(json,valueLimit)||total-SecureUTF8(old[@"valueJson"]).length+SecureUTF8(json).length>256*1024)return SecureFailure(@"RESOURCE_EXHAUSTED");
      NSData *encoded=[NSJSONSerialization dataWithJSONObject:@{@"format":format,@"key":args[@"key"],@"valueJson":json} options:0 error:&error];
      if(error||!encoded||encoded.length>32768||![port write:encoded account:SecureHash(args[@"key"]) service:service exists:YES error:&error]||error)return SecureFailure(@"STORAGE_ERROR");
      return @{@"data":NSNull.null};
    }
    if(set){NSDictionary *old=records[args[@"key"]];NSUInteger next=total-(old?SecureUTF8(old[@"valueJson"]).length:0)+SecureUTF8(args[@"valueJson"]).length;
      if((!old&&records.count>=entryLimit)||next>256*1024)return SecureFailure(@"RESOURCE_EXHAUSTED");
      NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"format":format,@"key":args[@"key"],@"valueJson":args[@"valueJson"]} options:0 error:&error];if(!data||error||data.length>32768)return SecureFailure(@"STORAGE_ERROR");
      if(![port write:data account:SecureHash(args[@"key"]) service:service exists:old!=nil error:&error]||error)return SecureFailure(@"STORAGE_ERROR");return @{@"data":NSNull.null};
    }
    if(clear){NSUInteger count=records.count;for(NSString *account in accounts)if(![port remove:account service:service error:&error]||error)return SecureFailure(@"STORAGE_ERROR");return @{@"data":@{@"removedCount":@(count),@"scope":@"namespace"}};}
    BOOL exists=records[args[@"key"]]!=nil;if(exists&&(![port remove:SecureHash(args[@"key"]) service:service error:&error]||error))return SecureFailure(@"STORAGE_ERROR");return @{@"data":@{@"removed":@(exists)}};
  } @catch(__unused NSException *error){return SecureFailure(@"STORAGE_ERROR");} }
}
@end
