#import "MizarCrypto.h"
#import <Security/Security.h>
#include <math.h>
static NSDictionary *CryptoFailure(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"System secure randomness did not complete; no fallback."}}; }
@implementation MizarCrypto
+ (NSArray<NSString *> *)operations { return @[@"getRandomValues"]; }
+ (NSDictionary *)perform:(NSDictionary *)arguments {
  return [self perform:arguments fill:^int(NSMutableData *bytes) { return (int)SecRandomCopyBytes(kSecRandomDefault,bytes.length,bytes.mutableBytes); }];
}
+ (NSDictionary *)perform:(NSDictionary *)arguments fill:(int(^)(NSMutableData *))fill {
  @try {
    if (![arguments isKindOfClass:NSDictionary.class] || arguments.count!=1 || ![arguments[@"length"] isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)arguments[@"length"])==CFBooleanGetTypeID()) return CryptoFailure(@"INVALID_ARGUMENT");
    double count=[arguments[@"length"] doubleValue]; if (!isfinite(count)||count!=floor(count)||count<1||count>65536) return CryptoFailure(@"INVALID_ARGUMENT");
    NSMutableData *bytes=[NSMutableData dataWithLength:(NSUInteger)count];
    @try {
      if (!fill || fill(bytes)!=errSecSuccess || bytes.length!=(NSUInteger)count) return CryptoFailure(@"SYSTEM_ERROR");
      return @{@"data":@{@"data":[bytes base64EncodedStringWithOptions:0],@"length":@(bytes.length),@"source":@"ios-security"}};
    } @finally { if(bytes.length)memset(bytes.mutableBytes,0,bytes.length); }
  } @catch(__unused NSException *error) { return CryptoFailure(@"SYSTEM_ERROR"); }
}
@end
