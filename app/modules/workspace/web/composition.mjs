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
  if (row.blendMode === "LINEAR_BURN") return linearBurn(ctx, image, x, y);
  ctx.save();
  // The page is opaque, so Core's plus-lighter coverage is always one.
  ctx.globalCompositeOperation = row.blendMode === "LINEAR_DODGE"
    ? "lighter" : row.blendMode.toLowerCase().replaceAll("_", "-");
  ctx.drawImage(image, x, y);
  ctx.restore();
}

// Core plus-darker on opaque D is max(0, D + S - alpha), with S premultiplied.
// Draw on white and invert to get alpha - S. Add that to inverted D and
// invert again, restricting both inversions to whole device pixels.
function linearBurn(ctx, image, x, y) {
  const { a, e, f } = ctx.getTransform();
  const left = Math.max(0, Math.floor(x * a + e)), top = Math.max(0, Math.floor(y * a + f));
  const right = Math.min(ctx.canvas.width, Math.ceil((x + image.width) * a + e));
  const bottom = Math.min(ctx.canvas.height, Math.ceil((y + image.height) * a + f));
  if (left >= right || top >= bottom) return;
  const width = Math.min(512, right - left), height = Math.min(512, bottom - top);
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const src = surface.getContext("2d");
  if (!src) return ctx.drawImage(image, x, y);
  src.fillStyle = "white";
  src.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
  src.imageSmoothingQuality = ctx.imageSmoothingQuality;
  ctx.save();
  try {
    ctx.resetTransform();
    ctx.fillStyle = "white";
    for (let j = top; j < bottom; j += height) {
      for (let i = left; i < right; i += width) {
        const w = Math.min(width, right - i), h = Math.min(height, bottom - j);
        src.globalCompositeOperation = "source-over";
        src.fillRect(0, 0, w, h);
        src.setTransform(a, 0, 0, a, e - i, f - j);
        src.drawImage(image, x, y);
        src.resetTransform();
        src.globalCompositeOperation = "difference";
        src.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "difference";
        ctx.fillRect(i, j, w, h);
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(surface, 0, 0, w, h, i, j, w, h);
        ctx.globalCompositeOperation = "difference";
        ctx.fillRect(i, j, w, h);
      }
    }
  } finally {
    ctx.restore();
    surface.width = 0;
  }
}
