'use strict';

async function exportSheetLayoutTemplate(format) {
  const layout = petSheetLayout.forFormat(format);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  for (const { part, rect } of layout.slots) {
    const { x, y, width, height } = layout.pixelRect(rect, canvas.width, canvas.height);
    const guide = partGuides[part];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / guide.width, height / guide.height);
    if (part === 'keyboard-full' || part === 'keyboard-tkl') {
      drawKeyboardTemplate(ctx, part);
    } else if (part === 'mouse') {
      drawMouseTemplate(ctx);
    } else {
      const art = new Image();
      art.src = '../assets/' + (part === 'body' ? 'body' : 'characters/red-butterfly/' + (guide.template ?? part)) + '.png';
      await art.decode();
      ctx.filter = 'grayscale(1)';
      ctx.drawImage(art, 0, 0, guide.width, guide.height);
    }
    ctx.restore();
  }
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) return { error: '长图模板生成失败，请重试。' };
  return window.deskPet.exportSheetTemplate(new Uint8Array(await png.arrayBuffer()), layout.format);
}
