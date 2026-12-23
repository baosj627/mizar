#import "MizarSmsOwner.h"
#import "MizarSystemPreferencesOwner.h"
#import "MizarSceneLifecycle.h"
@import MessageUI;

static NSDictionary *SmsFailure(NSString *code, NSString *message) { return @{ @"error":@{ @"code":code,@"message":message } }; }
@interface MizarSmsOwner () <MFMessageComposeViewControllerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, strong) MFMessageComposeViewController *controller;
@property(nonatomic, copy) void (^reply)(NSDictionary *);
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, assign) BOOL disposed;
@property(nonatomic, assign) BOOL presenting;
@property(nonatomic, assign) BOOL closing;
@property(nonatomic, assign) BOOL dismissing;
@property(nonatomic, weak) UIWindowScene *scene;
@end
@implementation MizarSmsOwner
- (instancetype)initWithViewport:(UIView *)viewport {
  if ((self = [super init])) {
    self.viewport = viewport;
    for (NSNotificationName name in @[UISceneDidEnterBackgroundNotification,UISceneDidDisconnectNotification]) [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sceneStopped:) name:name object:nil];
  } return self;
}
- (void)sceneStopped:(NSNotification *)notification {
  if (!NSThread.isMainThread) { __weak typeof(self) weakSelf = self; dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf sceneStopped:notification]; }); return; }
  if (!self.controller || !self.scene || notification.object != self.scene) return;
  [self finish:SmsFailure(@"CANCELLED",@"The owning message scene left foreground.")]; [self closeAnimated:NO];
}
- (void)finish:(NSDictionary *)value { void (^reply)(NSDictionary *) = self.reply; self.reply = nil; [self.timer invalidate]; self.timer = nil; @try { if (reply) reply(value); } @catch (NSException *error) { (void)error; } }
- (void)closeAnimated:(BOOL)animated {
  MFMessageComposeViewController *controller = self.controller; if (!controller) return;
  if (self.dismissing) return;
  self.closing = YES; if (self.presenting) return; // Actual presentation completion owns deferred dismissal.
  self.dismissing = YES;
  controller.messageComposeDelegate = nil; controller.presentationController.delegate = nil;
  // Dismiss only the owned composer, never its presenting host or unrelated sheets.
  if (controller.presentingViewController) [controller dismissViewControllerAnimated:animated completion:^{ if (self.controller == controller) { self.controller = nil; self.closing = NO; self.dismissing = NO; } }];
  else { self.controller = nil; self.closing = NO; self.dismissing = NO; }
}
- (void)invoke:(NSDictionary *)raw presenter:(UIViewController *)presenter reply:(void (^)(NSDictionary *))reply {
  if (self.disposed) { reply(SmsFailure(@"CANCELLED",@"Message composer owner is disposed.")); return; }
  NSDictionary *args = MizarComposeSmsArguments(raw); if (!args) { reply(SmsFailure(@"INVALID_ARGUMENT",@"Message recipients or body are invalid.")); return; }
  if (![MFMessageComposeViewController canSendText]) { reply(SmsFailure(@"UNSUPPORTED",@"This device cannot present a text message composer.")); return; }
  if (!MizarSceneIsForeground(self.viewport) || !presenter || presenter.view.window != self.viewport.window) { reply(SmsFailure(@"CANCELLED",@"Messages require the owning foreground host.")); return; }
  if (self.controller || presenter.presentedViewController || presenter.isBeingDismissed || presenter.isBeingPresented) { reply(SmsFailure(@"RESOURCE_EXHAUSTED",@"Another system dialog is active.")); return; }
  MFMessageComposeViewController *controller = [MFMessageComposeViewController new]; controller.recipients = args[@"to"]; controller.body = args[@"body"]; controller.messageComposeDelegate = self; controller.modalPresentationStyle = UIModalPresentationPageSheet;
  UIPopoverPresentationController *popover = controller.popoverPresentationController; popover.sourceView = self.viewport; popover.sourceRect = CGRectMake(CGRectGetMidX(self.viewport.bounds),CGRectGetMidY(self.viewport.bounds),1,1);
  self.controller = controller; self.scene = MizarSceneForView(self.viewport); self.reply = [reply copy]; self.presenting = YES; self.closing = NO; self.dismissing = NO;
  __weak typeof(self) weakSelf = self;
  self.timer = [NSTimer scheduledTimerWithTimeInterval:10 repeats:NO block:^(NSTimer *timer) { (void)timer; MizarSmsOwner *owner = weakSelf; if (!owner || !owner.reply) return; [owner finish:SmsFailure(@"TIMEOUT",@"The message composer could not be presented in time.")]; if (!owner.controller.presentingViewController && !owner.controller.isBeingPresented) owner.presenting = NO; [owner closeAnimated:NO]; }];
  // Retain this owner until UIKit completes a possibly deferred presentation.
  @try { [presenter presentViewController:controller animated:YES completion:^{
    if (self.controller != controller) {
      // A timed-out operation can still complete late. Retire that actual old
      // composer itself, without touching the current owner's reply or flags.
      controller.messageComposeDelegate = nil; controller.presentationController.delegate = nil;
      if (controller.presentingViewController) [controller dismissViewControllerAnimated:NO completion:nil];
      return;
    }
    self.presenting = NO;
    if (self.disposed || self.closing || !MizarSceneIsForeground(self.viewport)) { [self finish:SmsFailure(@"CANCELLED",@"Message composer presentation was cancelled.")]; [self closeAnimated:NO]; return; }
    if (controller.presentingViewController != presenter || !controller.view.window) { [self finish:SmsFailure(@"SYSTEM_ERROR",@"The message composer was not presented.")]; [self closeAnimated:NO]; return; }
    controller.presentationController.delegate = self; [self finish:@{ @"data":@{ @"opened":@YES } }];
  }]; } @catch (NSException *error) { (void)error; self.presenting = NO; [self finish:SmsFailure(@"SYSTEM_ERROR",@"The system rejected message composition.")]; [self closeAnimated:NO]; }
}
- (void)messageComposeViewController:(MFMessageComposeViewController *)controller didFinishWithResult:(MessageComposeResult)result { (void)result; if (controller == self.controller) [self closeAnimated:YES]; }
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController { if (presentationController.presentedViewController == self.controller) { self.controller.messageComposeDelegate = nil; self.controller = nil; self.closing = NO; self.dismissing = NO; [self finish:SmsFailure(@"CANCELLED",@"Message composer was dismissed.")]; } }
- (void)dispose { if (self.disposed) return; self.disposed = YES; [NSNotificationCenter.defaultCenter removeObserver:self]; [self finish:SmsFailure(@"CANCELLED",@"Message composer owner is disposed.")]; [self closeAnimated:NO]; self.viewport = nil; }
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; [_timer invalidate]; }
@end
