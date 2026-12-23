#import "MizarDocumentGrantStore.h"
#import <CommonCrypto/CommonDigest.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
static NSObject *DGMutex(void){static NSObject *value;static dispatch_once_t once;dispatch_once(&once,^{value=[NSObject new];});return value;}
static BOOL DGText(id text,NSUInteger limit){if(![text isKindOfClass:NSString.class]||![text length]||[text lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>limit)return NO;return [text rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location==NSNotFound;}
static NSString *DGHash(NSString *text){NSData *bytes=[text dataUsingEncoding:NSUTF8StringEncoding];unsigned char digest[CC_SHA256_DIGEST_LENGTH];CC_SHA256(bytes.bytes,(CC_LONG)bytes.length,digest);NSMutableString *value=[NSMutableString new];for(NSUInteger index=0;index<sizeof(digest);index++)[value appendFormat:@"%02x",digest[index]];return value;}
@interface MizarDocumentGrantStore()
@property(nonatomic,strong) NSURL *root;
@end
@implementation MizarDocumentGrantStore
- (instancetype)initWithRoot:(NSURL *)root{if((self=[super init]))self.root=root;return self;}
- (NSURL *)target:(NSString *)namespace code:(NSString **)code{
  if(!DGText(namespace,1024)||![namespace canBeConvertedToEncoding:NSASCIIStringEncoding]){if(code)*code=@"INVALID_ARGUMENT";return nil;}
  struct stat info;if(lstat(self.root.fileSystemRepresentation,&info)!=0){if(errno!=ENOENT||mkdir(self.root.fileSystemRepresentation,0700)!=0){if(code)*code=@"MEDIA_ERROR";return nil;}if(lstat(self.root.fileSystemRepresentation,&info)!=0){if(code)*code=@"MEDIA_ERROR";return nil;}}
  if(!S_ISDIR(info.st_mode)){if(code)*code=@"MEDIA_ERROR";return nil;}
  return [self.root URLByAppendingPathComponent:[DGHash(namespace) stringByAppendingString:@".json"]];
}
- (NSMutableDictionary *)read:(NSString *)namespace code:(NSString **)code{
  NSURL *target=[self target:namespace code:code];if(!target)return nil;struct stat before;if(lstat(target.fileSystemRepresentation,&before)!=0){if(errno==ENOENT)return [NSMutableDictionary new];if(code)*code=@"MEDIA_ERROR";return nil;}
  if(!S_ISREG(before.st_mode)||before.st_size<0||before.st_size>1048576){if(code)*code=@"MEDIA_ERROR";return nil;}
  int fd=open(target.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat opened;NSMutableData *bytes=[NSMutableData dataWithLength:(NSUInteger)before.st_size];BOOL okay=fd>=0&&fstat(fd,&opened)==0&&opened.st_ino==before.st_ino&&opened.st_dev==before.st_dev&&opened.st_size==before.st_size;NSUInteger offset=0;
  while(okay&&offset<bytes.length){ssize_t count=read(fd,(uint8_t *)bytes.mutableBytes+offset,bytes.length-offset);if(count<0&&errno==EINTR)continue;if(count<=0){okay=NO;break;}offset+=(NSUInteger)count;}if(fd>=0&&close(fd)!=0)okay=NO;
  id value=okay?[NSJSONSerialization JSONObjectWithData:bytes options:NSJSONReadingMutableContainers error:NULL]:nil;if(![value isKindOfClass:NSMutableDictionary.class]||[value count]>64){if(code)*code=@"MEDIA_ERROR";return nil;}
  for(id key in value){NSDictionary *row=value[key];NSData *bookmark=[row isKindOfClass:NSDictionary.class]&&[row[@"bookmark"] isKindOfClass:NSString.class]?[[NSData alloc]initWithBase64EncodedString:row[@"bookmark"] options:0]:nil;NSUUID *uuid=[key isKindOfClass:NSString.class]?[[NSUUID alloc]initWithUUIDString:key]:nil;
    if(!uuid||![row[@"id"] isEqual:key]||row.count<2||row.count>4||!bookmark.length||bookmark.length>65536||![[bookmark base64EncodedStringWithOptions:0] isEqual:row[@"bookmark"]]){if(code)*code=@"MEDIA_ERROR";return nil;}
    for(id field in row)if(![@[@"id",@"bookmark",@"name",@"mimeType"] containsObject:field]){if(code)*code=@"MEDIA_ERROR";return nil;}
    if((row[@"name"]&&!DGText(row[@"name"],1024))||(row[@"mimeType"]&&!DGText(row[@"mimeType"],127))){if(code)*code=@"MEDIA_ERROR";return nil;}
  }return value;
}
- (BOOL)write:(NSDictionary *)table namespace:(NSString *)namespace code:(NSString **)code{
  NSURL *target=[self target:namespace code:code];NSData *bytes=[NSJSONSerialization dataWithJSONObject:table options:0 error:NULL];if(!target||!bytes)return NO;if(bytes.length>1048576){if(code)*code=@"RESOURCE_EXHAUSTED";return NO;}
  NSURL *stage=[self.root URLByAppendingPathComponent:[@".stage-" stringByAppendingString:NSUUID.UUID.UUIDString]];int fd=open(stage.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);BOOL success=fd>=0;NSUInteger offset=0;
  while(success&&offset<bytes.length){ssize_t count=write(fd,(const uint8_t *)bytes.bytes+offset,bytes.length-offset);if(count<0&&errno==EINTR)continue;if(count<=0){success=NO;break;}offset+=(NSUInteger)count;}
  if(success&&fsync(fd)!=0)success=NO;if(fd>=0&&close(fd)!=0)success=NO;struct stat old;if(success&&lstat(target.fileSystemRepresentation,&old)==0&&!S_ISREG(old.st_mode))success=NO;
  if(success)success=rename(stage.fileSystemRepresentation,target.fileSystemRepresentation)==0;if(success){int directory=open(self.root.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);success=directory>=0&&fsync(directory)==0;if(directory>=0)close(directory);}unlink(stage.fileSystemRepresentation);if(!success&&code)*code=@"MEDIA_ERROR";return success;
}
+ (NSDictionary *)publicGrant:(NSDictionary *)record{NSMutableDictionary *grant=[@{@"id":record[@"id"],@"scope":@"external-document",@"mode":@"read",@"persistent":@YES,@"source":@"ios-bookmark"} mutableCopy];if(record[@"name"]&&[record[@"name"] lengthOfBytesUsingEncoding:NSUTF8StringEncoding]<=255)grant[@"name"]=record[@"name"];if(record[@"mimeType"])grant[@"mimeType"]=record[@"mimeType"];return grant;}
- (NSDictionary *)add:(NSData *)bookmark namespace:(NSString *)namespace name:(NSString *)name mime:(NSString *)mime error:(NSString **)code{
  @synchronized(DGMutex()){if(![bookmark isKindOfClass:NSData.class]||!bookmark.length||bookmark.length>65536||(name&&!DGText(name,1024))||(mime&&!DGText(mime,127))){if(code)*code=@"INVALID_ARGUMENT";return nil;}NSMutableDictionary *table=[self read:namespace code:code];if(!table)return nil;if(table.count>=64){if(code)*code=@"RESOURCE_EXHAUSTED";return nil;}NSString *identifier=NSUUID.UUID.UUIDString.lowercaseString;NSMutableDictionary *row=[@{@"id":identifier,@"bookmark":[bookmark base64EncodedStringWithOptions:0]} mutableCopy];if(name)row[@"name"]=name;if(mime)row[@"mimeType"]=mime;table[identifier]=row;return [self write:table namespace:namespace code:code]?[MizarDocumentGrantStore publicGrant:row]:nil;}
}
- (NSArray<NSDictionary *> *)list:(NSString *)namespace error:(NSString **)code{@synchronized(DGMutex()){NSDictionary *table=[self read:namespace code:code];if(!table)return nil;NSMutableArray *grants=[NSMutableArray new];for(NSString *key in [[table allKeys] sortedArrayUsingSelector:@selector(compare:)])[grants addObject:[MizarDocumentGrantStore publicGrant:table[key]]];return grants;}}
- (NSDictionary *)record:(NSString *)identifier namespace:(NSString *)namespace error:(NSString **)code{@synchronized(DGMutex()){NSDictionary *table=[self read:namespace code:code];if(!table)return nil;NSDictionary *row=table[identifier];if(!row&&code)*code=@"PERMISSION_DENIED";return row;}}
- (NSNumber *)remove:(NSString *)identifier namespace:(NSString *)namespace error:(NSString **)code{@synchronized(DGMutex()){NSMutableDictionary *table=[self read:namespace code:code];if(!table)return nil;BOOL found=table[identifier]!=nil;if(found){[table removeObjectForKey:identifier];if(![self write:table namespace:namespace code:code])return nil;}return @(found);}}
@end
