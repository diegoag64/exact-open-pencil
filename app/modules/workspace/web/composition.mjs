// CSS page paint is outside the canvas. When a top-level layer reads
// the backdrop, include the opaque page color in this display pass only.
export function paintBackdrop(ctx, rows, color) {
  if (!color || !rows.some(row => row.blendMode)) return;
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

export function drawRaster(ctx, row, image, x, y) {
  if (!row.blendMode) return ctx.drawImage(image, x, y);
  ctx.save();
  ctx.globalCompositeOperation = row.blendMode.toLowerCase().replaceAll("_", "-");
  ctx.drawImage(image, x, y);
  ctx.restore();
}
