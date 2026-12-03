'use strict';

// Coordinates are in the user's source canvas, before device rotation or arm mirroring.
// Arms use shoulder and fingertip. The two keyboard points are Esc and keypad Enter / right arrow.
const partGuides = {
  head: { label: '头部', width: 400, height: 344, anchors: [] },
  'head-closed': { label: '闭眼头部', width: 400, height: 344, anchors: [] },
  body: { label: '上半身', width: 272, height: 276, anchors: [[38, 62], [234, 62]] },
  'keyboard-hand': { label: '键盘左手', width: 140, height: 252, anchors: [[96, 16], [50, 246]] },
  'keyboard-right-hand': { label: '键盘右手', width: 188, height: 252, anchors: [[38, 16], [146, 246]] },
  'mouse-hand': { label: '鼠标右手', width: 246, height: 264, anchors: [[40, 16], [196, 256]] },
  'idle-left-arm': { label: '空闲左臂', width: 140, height: 252, anchors: [[96, 16], [50, 246]], template: 'keyboard-hand' },
  'idle-right-arm': { label: '空闲右臂', width: 188, height: 252, anchors: [[38, 16], [146, 246]], template: 'keyboard-right-hand' },
  'keyboard-full': { label: '全尺寸（104 键）键盘', width: 1004, height: 316, anchors: [[37, 38], [967, 253]] },
  'keyboard-tkl': { label: '无数字小键盘（87 键）键盘', width: 816, height: 316, anchors: [[37, 38], [779, 276]] },
  mouse: { label: '鼠标', width: 336, height: 400, anchors: [[0, 0], [336, 400]] }
};

if (typeof module !== 'undefined') module.exports = partGuides;
