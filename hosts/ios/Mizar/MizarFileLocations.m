#import "MizarFileLocations.h"
#import "MizarSandboxFiles.h"
#include <sys/stat.h>

static NSDictionary *LocationFailure(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Controlled application location is unavailable."}}; }
static BOOL LocationID(id value) {
  if(![value isKindOfClass:NSString.class]||![value length])return NO;
  NSString *identifier=value;NSData *bytes=[identifier dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
  if(!bytes||bytes.length>256)return NO;
  for(NSUInteger i=0;i<identifier.length;i++){unichar c=[identifier characterAtIndex:i];if(c<32||c==127)return NO;}
  return YES;
}
static BOOL LocationStat(NSURL *url,struct stat *info) { return url.isFileURL&&url.path.isAbsolutePath&&lstat(url.fileSystemRepresentation,info)==0; }
static BOOL LocationSame(struct stat a,struct stat b) { return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_nlink==b.st_nlink&&a.st_mode==b.st_mode; }
static NSString *LocationCanonical(NSString *path) {
  // Foundation's only accepted OS alias here is /var <-> /private/var.
  // Never resolve an untrusted symlink to manufacture ownership.
  NSString *standard=path.stringByStandardizingPath;
  return [standard hasPrefix:@"/private/var/"]?[standard substringFromIndex:8]:standard;
}
@implementation MizarFileLocations
+ (NSArray<NSString *> *)operations { return @[@"getAppDirectories",@"resolveManagedFile"]; }
+ (BOOL)handles:(NSString *)action { return [[self operations] containsObject:action]; }
+ (NSDictionary *)perform:(NSString *)action args:(NSDictionary *)args files:(id<MizarImageFiles>)files active:(BOOL (^)(void))active {
  NSString *leased=nil,*error=nil;NSDictionary *value=nil;
  @try {
    if(![self handles:action])error=@"UNSUPPORTED";
    else if(![args isKindOfClass:NSDictionary.class]||args.count!=1)error=@"INVALID_ARGUMENT";
    else if(!active||!active()||!files)error=@"CANCELLED";
    else if([action isEqual:@"getAppDirectories"]){
      if(![MizarSandboxFiles validNamespace:args[@"namespace"]])error=@"INVALID_ARGUMENT";
      else {
        // Ask Foundation for trusted source locations without creating them. The
        // support/namespace store need not already exist, and is not created.
        NSURL *support=[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
        NSURL *cache=[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
        NSURL *library=[NSFileManager.defaultManager URLsForDirectory:NSLibraryDirectory inDomains:NSUserDomainMask].firstObject;struct stat info;
        if(!support.isFileURL||!cache.isFileURL||!LocationStat(library,&info)||!S_ISDIR(info.st_mode))error=@"STORAGE_ERROR";
        else value=@{@"sandbox":@{@"directory":@"sandbox",@"representation":@"logical-records",@"scope":@"namespace",@"persistent":@YES,@"rootPath":NSNull.null},@"cache":@{@"directory":@"cache",@"representation":@"managed-files",@"scope":@"runtime",@"persistent":@NO,@"rootPath":NSNull.null}};
      }
    }else if(!LocationID(args[@"fileId"]))error=@"INVALID_ARGUMENT";
    else {
      NSString *identifier=args[@"fileId"];NSURL *file=[files imageAcquireFile:identifier];
      if(!file)error=@"INVALID_ARGUMENT";
      else {
        leased=identifier;NSURL *root=[files ownedMediaDirectory];struct stat before,parent,after,parentAfter;
        NSString *fileParent=LocationCanonical(file.URLByDeletingLastPathComponent.path),*owner=LocationCanonical(root.path);
        if(!file.isFileURL||!root.isFileURL||!owner.isAbsolutePath||[owner isEqual:@"/"]||![fileParent isEqual:owner]||!LocationStat(root,&parent)||!S_ISDIR(parent.st_mode)||!LocationStat(file,&before)||!S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<0)error=@"MEDIA_ERROR";
        else if((unsigned long long)before.st_size>256ULL*1024*1024)error=@"RESOURCE_EXHAUSTED";
        else if(!LocationStat(file,&after)||!LocationSame(before,after)||!LocationStat(root,&parentAfter)||!LocationSame(parent,parentAfter))error=@"MEDIA_ERROR";
        else if(!active())error=@"CANCELLED";
        else value=@{@"id":identifier,@"path":file.absoluteString,@"size":@((unsigned long long)before.st_size)};
      }
    }
  }@catch(__unused NSException *failure){error=[action isEqual:@"getAppDirectories"]?@"STORAGE_ERROR":@"MEDIA_ERROR";}
  @finally {
    if(leased)@try{[files imageReleaseFile:leased];}@catch(__unused NSException *failure){error=@"MEDIA_ERROR";}
  }
  // This is a locator snapshot, not an acquired permanent URL/byte-read receipt.
  return error?LocationFailure(error):@{@"data":value?:NSNull.null};
}
@end
