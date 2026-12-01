#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <ole2.h>
#include <uiautomation.h>
#include <wrl/client.h>

#include <chrono>
#include <condition_variable>
#include <mutex>
#include <cwchar>
#include <thread>

#include "input.h"
#include "keycodes.h"

namespace input {
std::atomic<bool> password_focused{false};
}

namespace {
std::thread worker;
std::mutex startup_mutex;
std::condition_variable startup;
bool ready = false;
DWORD thread_id = 0;

// Keep cross-process accessibility calls off the Raw Input message loop. As in
// takeActivity(), only the latest pending press matters for the animation.
struct KeySample {
  uint8_t key = 0;
  uint32_t generation = 0;
  HWND foreground = nullptr;
  HWND focus = nullptr;
  DWORD time = 0;
};
KeySample latest_key;
std::mutex sample_mutex;
std::condition_variable sample_ready;
bool closing = false;
bool probe_focus = false;

HWND FocusIn(HWND foreground) {
  GUITHREADINFO info{sizeof(info)};
  if (!foreground || !GetGUIThreadInfo(GetWindowThreadProcessId(foreground, nullptr), &info)) return nullptr;
  return info.hwndFocus;
}

input::KeyField ClassifyField(const KeySample& key, IUIAutomation* automation, IUIAutomationCacheRequest* cache) {
  using input::KeyField;
  if (!key.focus || key.foreground != GetForegroundWindow() || key.focus != FocusIn(key.foreground)) return KeyField::Unknown;
  wchar_t window_class[32]{};
  GetClassNameW(key.focus, window_class, 32);
  if (_wcsicmp(window_class, L"Edit") == 0 || _wcsnicmp(window_class, L"RichEdit", 8) == 0) {
    if (GetWindowLongPtrW(key.focus, GWL_STYLE) & ES_PASSWORD) return KeyField::Password;
  }
  if (!automation || !cache) return KeyField::Unknown;
  Microsoft::WRL::ComPtr<IUIAutomationElement> element;
  if (FAILED(automation->GetFocusedElementBuildCache(cache, &element)) || !element) return KeyField::Unknown;
  VARIANT value;
  VariantInit(&value);
  const HRESULT result = element->GetCachedPropertyValue(UIA_IsPasswordPropertyId, &value);
  KeyField field = KeyField::Unknown;
  if (SUCCEEDED(result) && value.vt == VT_BOOL) {
    field = value.boolVal == VARIANT_FALSE ? KeyField::Normal : KeyField::Password;
  }
  VariantClear(&value);
  if (key.foreground != GetForegroundWindow() || key.focus != FocusIn(key.foreground)) return KeyField::Unknown;
  return field;
}

void ClassifyKeys() {
  const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  {
    Microsoft::WRL::ComPtr<IUIAutomation2> automation;
    Microsoft::WRL::ComPtr<IUIAutomationCacheRequest> cache;
    if (SUCCEEDED(com) && SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation8, nullptr, CLSCTX_INPROC_SERVER,
                                                     IID_PPV_ARGS(&automation)))) {
      automation->put_ConnectionTimeout(200);
      automation->put_TransactionTimeout(200);
      if (SUCCEEDED(automation->CreateCacheRequest(&cache)) &&
          FAILED(cache->AddProperty(UIA_IsPasswordPropertyId))) cache.Reset();
    }
    for (;;) {
      KeySample key;
      {
        std::unique_lock<std::mutex> lock(sample_mutex);
        const auto pending = [] { return closing || latest_key.key != 0 || probe_focus; };
        if (input::privacy_generation.load() & 1) {
          sample_ready.wait_for(lock, std::chrono::milliseconds(300), pending);
        } else {
          sample_ready.wait(lock, pending);
        }
        if (closing) break;
        probe_focus = false;
        key = latest_key;
        latest_key = {};
      }
      if (!key.key) {
        const auto generation = input::privacy_generation.load();
        if (!(generation & 1)) continue;
        const HWND foreground = GetForegroundWindow();
        const KeySample focus{0, generation, foreground, FocusIn(foreground), GetTickCount()};
        auto field = ClassifyField(focus, automation.Get(), cache.Get());
        if (generation == input::privacy_generation.load()) {
          input::password_focused.store(field == input::KeyField::Password);
        }
        continue;
      }
      auto field = input::KeyField::Unknown;
      if (key.generation == input::privacy_generation.load() && GetTickCount() - key.time <= 120) {
        field = ClassifyField(key, automation.Get(), cache.Get());
      }
      if (GetTickCount() - key.time > 120) field = input::KeyField::Unknown;
      if (key.generation == input::privacy_generation.load() && (key.generation & 1) &&
          field != input::KeyField::Unknown) input::password_focused.store(field == input::KeyField::Password);
      input::RecordKey(key.key, key.generation, field);
    }
  }
  if (SUCCEEDED(com)) CoUninitialize();
}

uint8_t PressedKey(const RAWKEYBOARD& key) {
  if ((key.Flags & RI_KEY_BREAK) || key.VKey == 0xff) return 0;
  if (key.VKey == VK_PAUSE) return 72;
  if (key.VKey == VK_SNAPSHOT) return 70;
  if (key.Flags & RI_KEY_E1) return 0;
  if (key.MakeCode) return input::WindowsKey(key.MakeCode, key.Flags & RI_KEY_E0);
  const UINT scan = MapVirtualKeyW(key.VKey, MAPVK_VK_TO_VSC_EX);
  return input::WindowsKey(scan & 0xff, (scan & 0xff00) == 0xe000);
}

void ReadInput(HRAWINPUT handle) {
  RAWINPUT data{};
  UINT size = sizeof(data);
  if (GetRawInputData(handle, RID_INPUT, &data, &size, sizeof(RAWINPUTHEADER)) ==
      static_cast<UINT>(-1)) return;

  if (data.header.dwType == RIM_TYPEKEYBOARD) {
    const auto generation = input::privacy_generation.load();
    const auto time = static_cast<DWORD>(GetMessageTime());
    const auto now = GetTickCount64();
    const auto age = static_cast<DWORD>(now) - time;
    if (input::PredatesPrivacyChange(now - age)) {
      if (!(data.data.keyboard.Flags & RI_KEY_BREAK) && data.data.keyboard.VKey != 0xff) {
        input::RecordKey(0, generation, input::KeyField::Unknown);
      }
      return;
    }
    const auto key = PressedKey(data.data.keyboard);
    if (key) {
      const HWND foreground = GetForegroundWindow();
      const KeySample sample{key, generation, foreground, FocusIn(foreground), time};
      {
        std::lock_guard<std::mutex> lock(sample_mutex);
        latest_key = sample;
      }
      sample_ready.notify_one();
    }
  } else if (data.header.dwType == RIM_TYPEMOUSE) {
    if (data.data.mouse.lLastX || data.data.mouse.lLastY || (data.data.mouse.usFlags & MOUSE_MOVE_ABSOLUTE)) {
      input::pointer_moved.store(true, std::memory_order_relaxed);
    }
    const auto flags = data.data.mouse.usButtonFlags;
    if (flags & RI_MOUSE_LEFT_BUTTON_DOWN) input::clicks.fetch_or(input::Primary);
    if (flags & RI_MOUSE_RIGHT_BUTTON_DOWN) input::clicks.fetch_or(input::Secondary);
    if (flags & (RI_MOUSE_MIDDLE_BUTTON_DOWN | RI_MOUSE_BUTTON_4_DOWN |
                 RI_MOUSE_BUTTON_5_DOWN)) input::clicks.fetch_or(input::Other);
    if (flags & (RI_MOUSE_WHEEL | RI_MOUSE_HWHEEL)) {
      input::scroll.fetch_or(static_cast<SHORT>(data.data.mouse.usButtonData) > 0
                                 ? input::Up : input::Down);
    }
  }
}

LRESULT CALLBACK WindowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  if (message == WM_INPUT) ReadInput(reinterpret_cast<HRAWINPUT>(lparam));
  return DefWindowProcW(window, message, wparam, lparam);
}

void Run() {
  const auto module = GetModuleHandleW(nullptr);
  const wchar_t* class_name = L"BlossomDeskPetRawInput";
  WNDCLASSW window_class{};
  window_class.lpfnWndProc = WindowProc;
  window_class.hInstance = module;
  window_class.lpszClassName = class_name;
  const ATOM registered = RegisterClassW(&window_class);
  const HWND window = registered ? CreateWindowExW(
      0, class_name, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, module, nullptr) : nullptr;
  const RAWINPUTDEVICE devices[] = {
      {0x01, 0x02, RIDEV_INPUTSINK, window},
      {0x01, 0x06, RIDEV_INPUTSINK, window},
  };
  const bool started = window && RegisterRawInputDevices(devices, 2, sizeof(devices[0]));
  {
    std::lock_guard<std::mutex> lock(startup_mutex);
    thread_id = GetCurrentThreadId();
    input::active.store(started);
    ready = true;
  }
  startup.notify_one();

  if (started) {
    {
      std::lock_guard<std::mutex> lock(sample_mutex);
      closing = false;
      probe_focus = true;
      latest_key = {};
    }
    std::thread classifier(ClassifyKeys);
    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) DispatchMessageW(&msg);
    {
      std::lock_guard<std::mutex> lock(sample_mutex);
      closing = true;
      latest_key = {};
    }
    sample_ready.notify_one();
    classifier.join();
    input::password_focused.store(false);
    const RAWINPUTDEVICE remove[] = {
        {0x01, 0x02, RIDEV_REMOVE, nullptr},
        {0x01, 0x06, RIDEV_REMOVE, nullptr},
    };
    RegisterRawInputDevices(remove, 2, sizeof(remove[0]));
  }
  input::active.store(false);
  if (window) DestroyWindow(window);
  if (registered) UnregisterClassW(class_name, module);
}
}  // namespace

namespace input {
void RefreshPasswordFocus() {
  std::lock_guard<std::mutex> lock(sample_mutex);
  password_focused.store(false);
  probe_focus = true;
  sample_ready.notify_one();
}
uint64_t EventClockMillis() { return GetTickCount64(); }
bool HasPermission() { return true; }
bool RequestPermission() { return true; }

bool Start() {
  if (active.load()) return true;
  if (worker.joinable()) worker.join();
  std::unique_lock<std::mutex> lock(startup_mutex);
  ready = false;
  worker = std::thread(Run);
  startup.wait(lock, [] { return ready; });
  return active.load();
}

void Stop() {
  if (!worker.joinable()) return;
  if (active.load()) PostThreadMessageW(thread_id, WM_QUIT, 0, 0);
  worker.join();
}
}  // namespace input
