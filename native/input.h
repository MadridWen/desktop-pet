#pragma once

#include <atomic>
#include <cstdint>

namespace input {
enum MouseButton : uint32_t { Primary = 1, Secondary = 2, Other = 4 };
enum Scroll : uint32_t { Up = 1, Down = 2 };

// Odd generations mean manual privacy is on. An input crossing a mode change is anonymized.
extern std::atomic<uint32_t> privacy_generation;
uint64_t EventClockMillis();
bool HideAtCapture(uint32_t generation, uint64_t event_ms);
void RecordKey(uint8_t key, uint32_t generation, bool protected_field);
extern std::atomic<uint32_t> clicks;
extern std::atomic<uint32_t> scroll;
extern std::atomic<bool> active;

bool HasPermission();
bool RequestPermission();
bool Start();
void Stop();
}  // namespace input
