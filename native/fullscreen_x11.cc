#include <xcb/xcb.h>
#include <xcb/randr.h>
#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <memory>
#include <vector>
#include "input.h"

namespace {
template<typename T> auto reply(T* value) {
  return std::unique_ptr<T, decltype(&std::free)>(value, std::free);
}

struct Bounds { int x, y, width, height; };

int64_t distanceSquared(int x, int y, const Bounds& bounds) {
  const int64_t dx = x - std::clamp(x, bounds.x, bounds.x + bounds.width - 1);
  const int64_t dy = y - std::clamp(y, bounds.y, bounds.y + bounds.height - 1);
  return dx * dx + dy * dy;
}

struct Session {
  xcb_connection_t* connection = xcb_connect(nullptr, nullptr);
  xcb_atom_t atom(const char* name) {
    auto cookie = xcb_intern_atom(connection, false, std::strlen(name), name);
    auto result = reply(xcb_intern_atom_reply(connection, cookie, nullptr));
    return result ? result->atom : static_cast<xcb_atom_t>(XCB_ATOM_NONE);
  }
  const xcb_atom_t stacking = atom("_NET_CLIENT_LIST_STACKING"), state = atom("_NET_WM_STATE"),
                   fullscreen = atom("_NET_WM_STATE_FULLSCREEN"), hidden = atom("_NET_WM_STATE_HIDDEN");
  const bool monitor_support = hasMonitors();
  ~Session() { xcb_disconnect(connection); }

  std::vector<uint32_t> property(xcb_window_t window, xcb_atom_t property, xcb_atom_t type) {
    auto cookie = xcb_get_property(connection, false, window, property, type, 0, 16384);
    auto result = reply(xcb_get_property_reply(connection, cookie, nullptr));
    if (!result || result->format != 32 || result->type != type || !result->value_len) return {};
    auto* values = static_cast<uint32_t*>(xcb_get_property_value(result.get()));
    return {values, values + result->value_len};
  }

  bool hasMonitors() {
    const auto version = reply(xcb_randr_query_version_reply(connection,
                               xcb_randr_query_version(connection, 1, 5), nullptr));
    return version && (version->major_version > 1 || (version->major_version == 1 && version->minor_version >= 5));
  }

  Bounds displayAt(xcb_window_t root, int x, int y) {
    Bounds nearest{};
    if (monitor_support) {
      const auto monitors = reply(xcb_randr_get_monitors_reply(connection,
                                  xcb_randr_get_monitors(connection, root, true), nullptr));
      if (monitors) {
        auto best = std::numeric_limits<int64_t>::max();
        for (auto it = xcb_randr_get_monitors_monitors_iterator(monitors.get()); it.rem; xcb_randr_monitor_info_next(&it)) {
          const auto& monitor = *it.data;
          if (!monitor.width || !monitor.height) continue;
          const Bounds bounds{monitor.x, monitor.y, monitor.width, monitor.height};
          const auto distance = distanceSquared(x, y, bounds);
          if (distance < best) {
            best = distance;
            nearest = bounds;
          }
        }
      }
    }
    if (nearest.width) return nearest;
    const auto geo = reply(xcb_get_geometry_reply(connection, xcb_get_geometry(connection, root), nullptr));
    return geo ? Bounds{0, 0, geo->width, geo->height} : Bounds{};
  }
};
}

bool input::FullscreenOnPetDisplay(uintptr_t pet) {
  static Session session;
  auto* c = session.connection;
  if (xcb_connection_has_error(c)) return false;
  auto geo = reply(xcb_get_geometry_reply(c, xcb_get_geometry(c, pet), nullptr));
  if (!geo) return false;
  const auto center = reply(xcb_translate_coordinates_reply(c, xcb_translate_coordinates(c, pet, geo->root,
                            geo->width / 2, geo->height / 2), nullptr));
  if (!center) return false;
  const auto display = session.displayAt(geo->root, center->dst_x, center->dst_y);
  if (!display.width || !display.height) return false;
  auto windows = session.property(geo->root, session.stacking, XCB_ATOM_WINDOW);
  for (auto it = windows.rbegin(); it != windows.rend(); ++it) {
    const auto window = *it;
    if (window == pet) continue;
    const auto attrs_request = xcb_get_window_attributes(c, window);
    const auto bounds_request = xcb_get_geometry(c, window);
    auto attrs = reply(xcb_get_window_attributes_reply(c, attrs_request, nullptr));
    auto bounds = reply(xcb_get_geometry_reply(c, bounds_request, nullptr));
    if (!attrs || attrs->map_state != XCB_MAP_STATE_VIEWABLE || !bounds ||
        bounds->width < display.width - 2 || bounds->height < display.height - 2) continue;
    auto origin = reply(xcb_translate_coordinates_reply(c, xcb_translate_coordinates(c, window, geo->root, 0, 0), nullptr));
    if (!origin) continue;
    // The topmost window spanning this display decides. A small overlay cannot unhide the pet.
    const int x = origin->dst_x, y = origin->dst_y;
    if (x > display.x + 1 || y > display.y + 1 || x + bounds->width < display.x + display.width - 1 ||
        y + bounds->height < display.y + display.height - 1) continue;
    auto states = session.property(window, session.state, XCB_ATOM_ATOM);
    if (std::find(states.begin(), states.end(), session.hidden) != states.end()) continue;
    return std::find(states.begin(), states.end(), session.fullscreen) != states.end();
  }
  return false;
}
