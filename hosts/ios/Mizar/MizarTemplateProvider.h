#import <Lynx/LynxTemplateProvider.h>
#if DEBUG
@class MizarLANDevelopment;
#endif
@interface MizarTemplateProvider : NSObject <LynxTemplateProvider>
#if DEBUG
- (instancetype)initWithLANDevelopment:(MizarLANDevelopment *)development;
#endif
@end
