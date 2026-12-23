#import <Foundation/Foundation.h>

// 仅信任宿主编码器按资源 ID 生成的文件名，不采用调用方声明的后缀或 MIME。
static inline NSString *MizarOwnedUploadPartType(NSString *fileName, NSString *sourceId) {
  NSString *stem = [@"mizar-image-" stringByAppendingString:sourceId];
  if ([fileName isEqualToString:[stem stringByAppendingString:@".jpg"]]) return @"image/jpeg";
  if ([fileName isEqualToString:[stem stringByAppendingString:@".png"]]) return @"image/png";
  return @"application/octet-stream";
}
