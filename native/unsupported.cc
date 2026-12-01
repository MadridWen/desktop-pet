#include "input.h"

namespace input {
uint64_t EventClockMillis() { return 0; }
bool HasPermission() { return false; }
bool RequestPermission() { return false; }
bool Start() { return false; }
void Stop() {}
}
