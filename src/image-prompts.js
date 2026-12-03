'use strict';

const partGuides = require('./part-guides');

function anchor(part, index) {
  return '（' + partGuides[part].anchors[index].join('，') + '）';
}

const compositions = {
  head: '画正面、略俯视的完整头部。眼睛自然睁开，瞳孔清楚可见，神情放松。脸水平居中，下巴靠近画布底部。只保留头部、头发和头饰。这张图片也用作制作闭眼图的睁眼原图。',
  body: `沿用头部的正面略俯视角度，从居中的领口画到腰部。两侧肩部给独立的手臂留出衔接面，画面左、右肩的衔接中心约在${anchor('body', 0)}和${anchor('body', 1)}。领口以上、袖口以外全部透明，头、脸、头发和手臂由其他图层提供。`,
  'keyboard-hand': `画一条肩部到指尖完整可见的手臂。略俯视，手背朝上，手指微弯呈打字姿势。原图的肩端靠右上，中心约在${anchor('keyboard-hand', 0)}，指尖朝左下，接触点约在${anchor('keyboard-hand', 1)}。导入后程序会自动水平翻转。`,
  'keyboard-right-hand': `画一条肩部到指尖完整可见的手臂。略俯视，手背朝上，手指微弯呈打字姿势。肩端靠左上，中心约在${anchor('keyboard-right-hand', 0)}，指尖朝右下，接触点约在${anchor('keyboard-right-hand', 1)}。`,
  'idle-left-arm': `画角色空闲时放在键盘上的左臂，从肩根到指尖完整可见。略俯视，手背朝上，手腕和手指自然放松。原图肩根靠右上，约在${anchor('idle-left-arm', 0)}，放松的指尖朝左下，约在${anchor('idle-left-arm', 1)}。导入后程序会自动水平翻转。`,
  'idle-right-arm': `画角色空闲时放在键盘上的右臂，从肩根到指尖完整可见。略俯视，手背朝上，手腕和手指自然放松。原图肩根靠左上，约在${anchor('idle-right-arm', 0)}，放松的指尖朝右下，约在${anchor('idle-right-arm', 1)}。`,
  'mouse-hand': `沿用键盘右手的肤色、袖口和袖长，画出从肩部到指尖的完整手臂。略俯视，手背朝上，手腕顺着前臂，手掌微拱。食指和中指向画面下方轻搭在想象的两个鼠标按键上，拇指在原图左侧贴住侧壁，无名指和小指在右侧收拢。原图的肩端靠左上，中心约在${anchor('mouse-hand', 0)}，两指指腹的中点约在${anchor('mouse-hand', 1)}。导入后程序会自动水平翻转。`
};

const devices = {
  'keyboard-full': '画一把标准美式 ANSI 104 键 QWERTY 键盘，保留标准间距和键帽字符。主键区在左，方向键和导航区偏右，独立数字小键盘在最右。Esc 和功能键在上沿，空格键在下沿，主键区 Enter 为横向矩形。',
  'keyboard-tkl': '画一把标准美式 ANSI 87 键 TKL QWERTY 键盘，保留标准间距和键帽字符。画出主键区、功能键、方向键和导航区，省去独立数字小键盘。Esc 和功能键在上沿，空格键在下沿，主键区 Enter 为横向矩形。',
  mouse: '画一只鼠标，按键端朝画布上方，主键在画面左侧，副键在右侧，滚轮居中靠上。只画鼠标本体。'
};

module.exports = function imagePrompt(part) {
  const png = '只输出一张带真实透明背景的 PNG（带 Alpha 通道，12 MB 以内）。';
  if (part === 'head-closed') {
    return [
      '请以我附上的、已导入「头部」的睁眼原图为底图，仅在眼睛和眼皮区域做局部编辑。让眼皮自然盖住瞳孔和眼白，沿原眼位画出闭合的眼睑线。',
      '保持原画布的像素尺寸、头部位置和透明边距。眼睛区域外的像素原样保留，包括眉毛、头发、头饰、嘴巴和光影。',
      '输出完整头部图片，可直接导入「闭眼头部」。',
      png
    ].join('\n');
  }
  const device = devices[part];
  const { label, width, height } = partGuides[part];
  const size = width + ' × ' + height;
  const pose = device ?? compositions[part];
  if (device) {
    return [
      `请为「花影桌宠」生成一张可单独导入的「${label}」图片。画布参考 ${size} 像素，请保持相同比例。`,
      pose,
      '如果附有导出的参考模板，严格保留模板里的轮廓、热区位置和键帽文字。',
      '按使用者平时操作的方向输出无透视倾斜的正俯视图，导入后程序会自动把设备转向角色。设备居中，保留极窄的透明边距，便于与动画热区对齐。配色和外壳样式可自定。',
      png + '画布中只保留设备，去掉桌面、手、线缆、外部阴影、水印和棋盘格。'
    ].join('\n');
  }
  return [
    `请为「花影桌宠」生成一张可单独导入的「${label}」素材。画布参考 ${size} 像素，请保持相同比例。`,
    '如果附有灰色参考模板，请沿用它的构图、比例和锚点位置，成品移除定位圆点与辅助线。',
    '如果我提供了角色参考图，请沿用参考图中的配色、五官、服装、光源和画风。如果没有参考图，请采用深红与棕色搭配的动漫桌宠画风。',
    pose,
    '若给出了坐标，以参考画布左上角为原点。四周留少量透明边距，完整保留部件轮廓。',
    png + '画布只保留指定部件，去掉桌子、键盘、鼠标、文字、水印和棋盘格。'
  ].join('\n');
};
