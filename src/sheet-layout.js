'use strict';

const petSheetLayout = (() => {
  const guides = typeof module !== 'undefined' ? require('./part-guides') : partGuides;
  const width = 1024, height = 1536;
  const standardRows = [
    [360, ['head', 'head-closed']],
    [300, ['body', 'mouse']],
    [392, ['keyboard-hand', 'keyboard-right-hand', 'mouse-hand']],
    [242, ['keyboard-full']],
    [242, ['keyboard-tkl']]
  ];
  const idleRows = [
    [320, standardRows[0][1]], [260, standardRows[1][1]], [342, standardRows[2][1]],
    [238, ['idle-left-arm', 'idle-right-arm']], [188, ['keyboard-full']], [188, ['keyboard-tkl']]
  ];
  const normalized = (x, y, w, h) => ({ x: x / width, y: y / height, width: w / width, height: h / height });

  function createLayout(format, rows, prompt) {
    const slots = [];
    let top = 0;
    for (const [rowHeight, parts] of rows) {
      const cellWidth = width / parts.length;
      for (const [index, part] of parts.entries()) {
        const guide = guides[part];
        const left = index * cellWidth;
        const scale = Math.min((cellWidth - 20) / guide.width, (rowHeight - 20) / guide.height);
        const w = guide.width * scale, h = guide.height * scale;
        slots.push({
          part, label: guide.label,
          cell: normalized(left, top, cellWidth, rowHeight),
          rect: normalized(left + (cellWidth - w) / 2, top + (rowHeight - h) / 2, w, h)
        });
      }
      top += rowHeight;
    }
    return { format, width, height, slots, prompt, pixelRect,
      defaultRects: () => Object.fromEntries(slots.map(({ part, rect }) => [part, { ...rect }])) };
  }

  function pixelRect(rect, imageWidth, imageHeight) {
    if (![imageWidth, imageHeight].every(size => Number.isSafeInteger(size) && size > 0)) {
      throw new RangeError('无法读取长图尺寸。');
    }
    if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
        rect.x < 0 || rect.y < 0 || rect.x >= 1 || rect.y >= 1 || rect.width <= 0 || rect.height <= 0 ||
        rect.x + rect.width > 1 + Number.EPSILON || rect.y + rect.height > 1 + Number.EPSILON) {
      throw new RangeError('裁剪框必须位于图片范围内，并具有有效的宽高。');
    }
    const x = Math.min(imageWidth - 1, Math.round(rect.x * imageWidth));
    const y = Math.min(imageHeight - 1, Math.round(rect.y * imageHeight));
    const right = Math.min(imageWidth, Math.round((rect.x + rect.width) * imageWidth));
    const bottom = Math.min(imageHeight, Math.round((rect.y + rect.height) * imageHeight));
    return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
  }

  const promptFor = withIdle => [
    `请为「花影桌宠」一次生成一张完整的竖版 PNG 素材图集。整张图宽高比 2:3，参考画布 1024×1536。所有人物部件属于同一位角色，沿用同一画风、肤色、衣料和光源；如附角色参考图，沿用其设定，否则采用深红与棕色搭配的动漫桌宠风格。只在一张图上排列以下${withIdle ? '十一' : '九'}个独立部件。背景优先使用真实 Alpha 透明通道；若工具不能导出透明 PNG，整页统一填纯白色 #FFFFFF，不加渐变、阴影、光晕、纹理或模拟透明的棋盘格。`,
    (withIdle
      ? "从画布顶端向下排六行，分界线的参考 y 坐标为 0、320、580、922、1160、1348、1536。第一、二、四行左右等宽，第三行分成三等宽格，最后两行分别只有一格。"
      : "从画布顶端向下排五行，分界线的参考 y 坐标为 0、360、660、1052、1294、1536。前两行左右等宽，第三行分成三等宽格，最后两行分别只有一格。") +
    "每个部件在自己的格子里居中，等比缩放至参考裁框内，完整保留轮廓，四周留空。行间和列间至少留 12 像素连续空白，发梢、袖口和键盘外壳全部收在本格内。",
    "第一行：左格为正面略俯视的完整睁眼头部，只画头发、头饰和头，不带身体；右格复制同一个头部，只闭合双眼。两颗头的大小、头发轮廓、表情、光影、下巴高度和在格中的位置完全一致。头部画布比例 400:344。",
    "第二行：左格只画服装和躯干，从领口到腰部，预留两肩的手臂接口，画布比例 272:276；不画头、头发、完整袖臂和手指。右格画单独的鼠标，严格正俯视，按键端朝上，左、右键和居中滚轮清楚，画布比例 336:400。",
    "第三行：三格都只画一条从肩根到指尖的完整手臂，手背朝上。左格为键盘左手，肩根在原图右上、指尖朝左下，画布比例 140:252。中格为键盘右手，肩根在左上、弯曲打字的指尖朝右下，画布比例 188:252。右格为握鼠标的右手，肩根在左上、两指虚握指向右下，拇指贴原图左侧，画布比例 246:264。只画手臂，握鼠标手格里不画鼠标。三条手臂分别占一格，彼此分开。",
    ...(withIdle ? ["第四行：左格为空闲左臂，肩根在右上，肘部向画面左侧弯出，前臂和手腕从肘部向右下自然延伸，指尖落在肩根的左下方，拇指位于手掌右侧，画布比例 140:252。导入后空闲左臂会水平翻转，显示在角色画面的右边。右格为空闲右臂，肩根在左上，放松的指尖朝右下，画布比例 188:252。两臂分别从肩根画到指尖，手背朝上，手指自然搭在想象的键面上。保留与打字手相同的袖口、袖长和肤色，格子里不画键盘。"] : []),
    `第${withIdle ? '五' : '四'}行：一把完整的横向标准美式 ANSI 104 键 QWERTY 全尺寸键盘，包括独立数字小键盘。第${withIdle ? '六' : '五'}行：一把横向标准美式 ANSI 87 键 TKL 键盘，带方向和导航键，省去数字小键盘。两把都严格正俯视、Esc 在左上、空格在下，比例分别为 1004:316、816:316，尽量准确保留真实键位位置和键帽字符。`,
    "如附排版模板，遵循它的格子、部件次序和裁框比例，成品移除所有边框、标签和辅助线。输出 PNG，不画底板、桌面、外部阴影、水印、棋盘格或键帽之外的文字。"
  ].join('\n');

  const standard = createLayout('standard', standardRows, promptFor(false));
  const withIdle = createLayout('idle', idleRows, promptFor(true));
  return { ...standard, forFormat: format => format === 'idle' ? withIdle : standard };
})();

if (typeof module !== 'undefined') module.exports = petSheetLayout;
