export function pagePaint({ r, g, b }, profile) {
  return profile === "display-p3"
    ? `color(display-p3 ${r} ${g} ${b})`
    : `rgb(${r * 255}, ${g * 255}, ${b * 255})`;
}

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
  if (["LINEAR_BURN", "COLOR_BURN", "SOFT_LIGHT"].includes(row.blendMode))
    return drawPatches(ctx, image, x, y, row.blendMode);
  ctx.save();
  // The page is opaque, so Core's plus-lighter coverage is always one.
  ctx.globalCompositeOperation = row.blendMode === "LINEAR_DODGE"
    ? "lighter" : row.blendMode.toLowerCase().replaceAll("_", "-");
  ctx.drawImage(image, x, y);
  ctx.restore();
}

// The pinned Soft Light swatches use the square-root curve below
// neutral and the quadratic above. Apply coverage before clamping.
function mixPixels(target, source, mode) {
  for (let k = 0; k < source.length; k += 4) {
    const alpha = source[k + 3] / 255;
    if (!alpha) continue;
    for (let c = k; c < k + 3; c++) {
      const d = target[c] / 255, s = source[c] / 255;
      if (mode === "COLOR_BURN") {
        const burn = d === 1 ? 1 : s === 0 ? 0 : Math.max(0, 1 - (1 - d) / s);
        target[c] = 255 * (d + alpha * (burn - d));
      } else {
        const curve = s >= 0.5 ? d * (1 - d) :
          d <= 0.25 ? ((16 * d - 12) * d + 3) * d : Math.sqrt(d) - d;
        target[c] = 255 * (d + alpha * (2 * s - 1) * curve);
      }
    }
  }
}

function drawPatches(ctx, image, x, y, mode) {
  const { a, e, f } = ctx.getTransform();
  const left = Math.max(0, Math.floor(x * a + e)), top = Math.max(0, Math.floor(y * a + f));
  const right = Math.min(ctx.canvas.width, Math.ceil((x + image.width) * a + e));
  const bottom = Math.min(ctx.canvas.height, Math.ceil((y + image.height) * a + f));
  if (left >= right || top >= bottom) return;
  const width = Math.min(512, right - left), height = Math.min(512, bottom - top);
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const colorSpace = ctx.getContextAttributes?.().colorSpace ?? "srgb";
  const src = surface.getContext("2d", { colorSpace });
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
        if (mode === "LINEAR_BURN") src.fillRect(0, 0, w, h);
        else src.clearRect(0, 0, w, h);
        src.setTransform(a, 0, 0, a, e - i, f - j);
        src.drawImage(image, x, y);
        src.resetTransform();
        if (mode !== "LINEAR_BURN") {
          const dest = ctx.getImageData(i, j, w, h, { colorSpace });
          mixPixels(dest.data, src.getImageData(0, 0, w, h, { colorSpace }).data, mode);
          ctx.putImageData(dest, i, j);
          continue;
        }
        // Core plus-darker on opaque D is max(0, D + S - alpha), with S premultiplied.
        // Invert the source on white, add to inverted D and invert again.
        src.globalCompositeOperation = "difference";
        if (mode === "LINEAR_BURN") src.fillRect(0, 0, w, h);
        else src.clearRect(0, 0, w, h);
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
