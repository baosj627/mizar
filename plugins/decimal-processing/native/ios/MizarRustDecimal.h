#pragma once
#import <Foundation/Foundation.h>
#include "../../rust/include/mizar_decimal.h"

static inline BOOL MizarRustDecimalHandles(NSString *action) {
  return [action isEqual:@"decimalBatch"];
}
