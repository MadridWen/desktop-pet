#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <cwchar>
#include "input.h"

namespace {
struct MonitorCheck { RECT bounds; POINT center; bool fullscreen; };

bool IsShellOverlay(DWORD pid) {
  HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!process) return false;
  wchar_t path[MAX_PATH];
  DWORD length = MAX_PATH;
  const BOOL found = QueryFullProcessImageNameW(process, 0, path, &length);
  CloseHandle(process);
  if (!found) return false;
  const wchar_t* separator = wcsrchr(path, L'\\');
  const wchar_t* name = separator ? separator + 1 : path;
  return !_wcsicmp(name, L"TextInputHost.exe") || !_wcsicmp(name, L"InputApp.exe") ||
         !_wcsicmp(name, L"ShellExperienceHost.exe");
}

BOOL CALLBACK CheckWindow(HWND window, LPARAM data) {
  auto& check = *reinterpret_cast<MonitorCheck*>(data);
  DWORD pid = 0;
  GetWindowThreadProcessId(window, &pid);
  if (pid == GetCurrentProcessId() || !IsWindowVisible(window) || IsIconic(window) ||
      (GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW)) return TRUE;
  wchar_t name[64]{};
  GetClassNameW(window, name, 64);
  if (window == GetShellWindow() || !wcscmp(name, L"WorkerW") || !wcscmp(name, L"Progman") ||
      !wcscmp(name, L"Shell_TrayWnd") || !wcscmp(name, L"Shell_SecondaryTrayWnd")) return TRUE;
  DWORD cloaked = 0;
  if (SUCCEEDED(DwmGetWindowAttribute(window, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked) return TRUE;
  RECT rect{};
  if (FAILED(DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, &rect, sizeof(rect))) &&
      !GetWindowRect(window, &rect)) return TRUE;
  if (!PtInRect(&rect, check.center)) return TRUE;
  const LONG_PTR style = GetWindowLongPtrW(window, GWL_STYLE);
  const bool maximized = IsZoomed(window) && (style & WS_CAPTION) == WS_CAPTION;
  const RECT& m = check.bounds;
  const bool coversMonitor = rect.left <= m.left + 1 && rect.top <= m.top + 1 &&
                            rect.right >= m.right - 1 && rect.bottom >= m.bottom - 1;
  // Clipboard history and other shell flyouts can use a monitor-sized host window.
  if (coversMonitor && IsShellOverlay(pid)) return TRUE;
  check.fullscreen = coversMonitor && !maximized;
  return FALSE;
}
}

bool input::FullscreenOnPetDisplay(uintptr_t pet) {
  MONITORINFO monitor{sizeof(monitor)};
  if (!GetMonitorInfoW(MonitorFromWindow(reinterpret_cast<HWND>(pet), MONITOR_DEFAULTTONEAREST), &monitor)) return false;
  const RECT& r = monitor.rcMonitor;
  MonitorCheck check{r, {(r.left + r.right) / 2, (r.top + r.bottom) / 2}, false};
  EnumWindows(CheckWindow, reinterpret_cast<LPARAM>(&check));
  return check.fullscreen;
}
