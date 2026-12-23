#import <Foundation/Foundation.h>

/** Header-only production gate so the existing host target needs no new build
 * unit. An exception has unknown physical effects: never repeat that OS step. */
typedef struct {
  NSUInteger completed;
  BOOL unknown;
  BOOL running;
} MizarWebViewRetirementState;

static inline BOOL MizarWebViewRetireStep(MizarWebViewRetirementState *state,
                                        NSUInteger step, void (^work)(void)) {
  if (state->unknown || state->running) return NO;
  if (step < state->completed) return YES;
  if (step != state->completed) return NO;
  state->running = YES;
  @try {
    work();
    state->completed++;
    return YES;
  } @catch (__unused NSException *failure) {
    state->unknown = YES;
    return NO;
  } @finally {
    state->running = NO;
  }
}
