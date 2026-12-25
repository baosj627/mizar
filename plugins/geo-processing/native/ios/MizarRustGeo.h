#pragma once
#import <Foundation/Foundation.h>
#include "../../rust/include/mizar_geo.h"

static inline BOOL MizarRustGeoHandles(NSString *action) {
  return [action isEqual:@"geoBatch"];
}
