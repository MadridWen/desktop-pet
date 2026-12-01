#include <node_api.h>
#include <mutex>
#include <cstring>

#include "input.h"

namespace input {
constexpr uint32_t anonymous_press = 256;  // Physical USB usages fit in one byte.
constexpr uint32_t password_press = 257;
std::mutex key_mutex;
uint32_t pending_key = 0;
std::atomic<uint32_t> privacy_generation{0};
std::atomic<uint64_t> last_privacy_change{0};

bool PredatesPrivacyChange(uint64_t event_ms) {
  return event_ms <= last_privacy_change.load();
}

void RecordKey(uint8_t key, uint32_t generation, KeyField field) {
  std::lock_guard<std::mutex> lock(key_mutex);
  const auto current = privacy_generation.load();
  if (generation != current || field == KeyField::Unknown) pending_key = anonymous_press;
  else if (field == KeyField::Password) pending_key = password_press;
  else pending_key = key;
}
std::atomic<bool> pointer_moved{false};
std::atomic<uint32_t> clicks{0};
std::atomic<uint32_t> scroll{0};
std::atomic<bool> active{false};
}

namespace {
void SetNumber(napi_env env, napi_value object, const char* key, uint32_t value) {
  napi_value number;
  napi_create_uint32(env, value, &number);
  napi_set_named_property(env, object, key, number);
}

napi_value Read(napi_env env, napi_callback_info) {
  napi_value result;
  napi_create_object(env, &result);
  uint32_t key;
  {
    std::lock_guard<std::mutex> lock(input::key_mutex);
    key = input::pending_key;
    input::pending_key = 0;
  }
  SetNumber(env, result, "key", key >= input::anonymous_press ? 0 : key);
  SetNumber(env, result, "typing", key >= input::anonymous_press ? 1 : 0);
  SetNumber(env, result, "password", key == input::password_press ? 1 : 0);
#ifdef _WIN32
  SetNumber(env, result, "passwordFocus", input::password_focused.load());
#endif
  SetNumber(env, result, "pointerMoved", input::pointer_moved.exchange(false));
  SetNumber(env, result, "clicks", input::clicks.exchange(0));
  SetNumber(env, result, "scroll", input::scroll.exchange(0));
  SetNumber(env, result, "active", input::active.load() ? 1 : 0);
  return result;
}

napi_value SetPrivacy(napi_env env, napi_callback_info info) {
  napi_value arg;
  size_t count = 1;
  bool enabled;
  if (napi_get_cb_info(env, info, &count, &arg, nullptr, nullptr) != napi_ok ||
      count != 1 || napi_get_value_bool(env, arg, &enabled) != napi_ok) {
    napi_throw_type_error(env, nullptr, "Expected a boolean");
    return nullptr;
  }
  std::lock_guard<std::mutex> lock(input::key_mutex);
  if (static_cast<bool>(input::privacy_generation.load() & 1) != enabled) {
    input::last_privacy_change.store(input::EventClockMillis());
    input::privacy_generation++;
#ifdef _WIN32
    input::RefreshPasswordFocus();
#endif
    input::pending_key = 0;
  }
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

napi_value Fullscreen(napi_env env, napi_callback_info info) {
  napi_value arg, result;
  size_t count = 1, length = 0;
  void* bytes = nullptr;
  uintptr_t handle = 0;
  if (napi_get_cb_info(env, info, &count, &arg, nullptr, nullptr) == napi_ok && count == 1 &&
      napi_get_buffer_info(env, arg, &bytes, &length) == napi_ok && length > 0 && length <= sizeof(handle)) {
    std::memcpy(&handle, bytes, length);
  }
  napi_get_boolean(env, handle && input::FullscreenOnPetDisplay(handle), &result);
  return result;
}

template <bool (*Action)()>
napi_value Run(napi_env env, napi_callback_info) {
  napi_value result;
  napi_get_boolean(env, Action(), &result);
  return result;
}

void CleanUp(void*) {
  input::Stop();
  std::lock_guard<std::mutex> lock(input::key_mutex);
  input::pending_key = 0;
  input::pointer_moved.store(false);
  input::clicks.store(0);
  input::scroll.store(0);
}

napi_value Stop(napi_env env, napi_callback_info) {
  CleanUp(nullptr);
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

napi_value Init(napi_env env, napi_value exports) {
  const napi_property_descriptor methods[] = {
      {"fullscreenOnPetDisplay", nullptr, Fullscreen, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"hasPermission", nullptr, Run<input::HasPermission>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"requestPermission", nullptr, Run<input::RequestPermission>, nullptr, nullptr, nullptr, napi_default, nullptr},
#ifdef __APPLE__
      {"secureInputActive", nullptr, Run<input::SecureInputActive>, nullptr, nullptr, nullptr, napi_default, nullptr},
#endif
      {"setPrivacy", nullptr, SetPrivacy, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"start", nullptr, Run<input::Start>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"stop", nullptr, Stop, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"takeActivity", nullptr, Read, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods);
  napi_add_env_cleanup_hook(env, CleanUp, nullptr);
  return exports;
}
}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
