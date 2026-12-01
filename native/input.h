#pragma once

#include <atomic>
#include <cstdint>

namespace input {
enum MouseButton : uint32_t { Primary = 1, Secondary = 2, Other = 4 };
enum Scroll : uint32_t { Up = 1, Down = 2 };

enum class KeyField { Normal, Unknown, Password };
// Discard the key position if capture and classification straddle a mode change.
extern std::atomic<uint32_t> privacy_generation;
uint64_t EventClockMillis();
bool PredatesPrivacyChange(uint64_t event_ms);
void RecordKey(uint8_t key, uint32_t generation, KeyField field);
extern std::atomic<bool> pointer_moved;
#ifdef _WIN32
void RefreshPasswordFocus();
extern std::atomic<bool> password_focused;
#endif
extern std::atomic<uint32_t> clicks;
extern std::atomic<uint32_t> scroll;
extern std::atomic<bool> active;

#ifdef __APPLE__
bool SecureInputActive();
#endif
bool FullscreenOnPetDisplay(uintptr_t pet);
bool HasPermission();
bool RequestPermission();
bool Start();
void Stop();
}  // namespace input
