#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT NSDictionary *MizarLynxDiagnosticPacket(NSString * _Nullable summary, NSString * _Nullable fallbackStack);
#if DEBUG
/// 进程级开发工具：仅在应用私有目录收到外部调试命令时请求 Lynx 快照。
@interface MizarDebugLynxMemory : NSObject
@end
#endif
NS_ASSUME_NONNULL_END
