#include <xcb/xcb.h>
#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>
#include "input.h"

namespace {
template<typename T> auto reply(T* value) {
  return std::unique_ptr<T, decltype(&std::free)>(value, std::free);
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
  ~Session() { xcb_disconnect(connection); }

  std::vector<uint32_t> property(xcb_window_t window, xcb_atom_t property, xcb_atom_t type) {
    auto cookie = xcb_get_property(connection, false, window, property, type, 0, 16384);
    auto result = reply(xcb_get_property_reply(connection, cookie, nullptr));
    if (!result || result->format != 32 || result->type != type || !result->value_len) return {};
    auto* values = static_cast<uint32_t*>(xcb_get_property_value(result.get()));
    return {values, values + result->value_len};
  }
};
}

bool input::FullscreenOnPetDisplay(uintptr_t pet) {
  static Session session;
  auto* c = session.connection;
  if (xcb_connection_has_error(c)) return false;
  auto geo = reply(xcb_get_geometry_reply(c, xcb_get_geometry(c, pet), nullptr));
  if (!geo) return false;
  auto center = reply(xcb_translate_coordinates_reply(c, xcb_translate_coordinates(c, pet, geo->root,
                                    geo->width / 2, geo->height / 2), nullptr));
  if (!center) return false;
  auto windows = session.property(geo->root, session.stacking, XCB_ATOM_WINDOW);
  for (auto it = windows.rbegin(); it != windows.rend(); ++it) {
    const auto window = *it;
    if (window == pet) continue;
    auto attrs = reply(xcb_get_window_attributes_reply(c, xcb_get_window_attributes(c, window), nullptr));
    if (!attrs || attrs->map_state != XCB_MAP_STATE_VIEWABLE) continue;
    auto bounds = reply(xcb_get_geometry_reply(c, xcb_get_geometry(c, window), nullptr));
    auto point = reply(xcb_translate_coordinates_reply(c, xcb_translate_coordinates(c, geo->root, window,
                                    center->dst_x, center->dst_y), nullptr));
    if (!bounds || !point || point->dst_x < 0 || point->dst_y < 0 ||
        point->dst_x >= bounds->width || point->dst_y >= bounds->height) continue;
    auto states = session.property(window, session.state, XCB_ATOM_ATOM);
    if (std::find(states.begin(), states.end(), session.hidden) != states.end()) continue;
    return std::find(states.begin(), states.end(), session.fullscreen) != states.end();
  }
  return false;
}
