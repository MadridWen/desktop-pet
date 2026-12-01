#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#include <unistd.h>
#include "input.h"

bool input::FullscreenOnPetDisplay(uintptr_t pet) {
  @autoreleasepool {
    NSWindow* petWindow = [reinterpret_cast<NSView*>(pet) window];
    NSScreen* screen = [petWindow screen];
    if (!screen) {
      const NSRect frame = [petWindow frame];
      CGFloat best = 0;
      for (NSScreen* candidate in [NSScreen screens]) {
        const NSRect overlap = NSIntersectionRect(frame, [candidate frame]);
        const CGFloat area = NSWidth(overlap) * NSHeight(overlap);
        if (area > best) { best = area; screen = candidate; }
      }
    }
    if (!screen) return false;
    const auto display = [[[screen deviceDescription] objectForKey:@"NSScreenNumber"] unsignedIntValue];
    const CGRect bounds = CGDisplayBounds(display);
    const CGPoint center = CGPointMake(CGRectGetMidX(bounds), CGRectGetMidY(bounds));
    CFArrayRef windows = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly |
                                                    kCGWindowListExcludeDesktopElements, kCGNullWindowID);
    if (!windows) return false;
    bool fullscreen = false;
    for (NSDictionary* window in (NSArray*)windows) {
      if ([window[(id)kCGWindowLayer] intValue] != 0 || [window[(id)kCGWindowOwnerPID] intValue] == getpid() ||
          [window[(id)kCGWindowAlpha] doubleValue] == 0) continue;
      CGRect rect;
      if (!CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)window[(id)kCGWindowBounds], &rect) ||
          !CGRectContainsPoint(rect, center)) continue;
      fullscreen = CGRectContainsRect(rect, CGRectInset(bounds, 1, 1));
      break;
    }
    CFRelease(windows);
    return fullscreen;
  }
}
