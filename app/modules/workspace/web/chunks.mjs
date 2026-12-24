// Projections replace their row arrays. Retain only geometry and row
// references for the lifetime of that snapshot, never decoded bitmaps.
const indexes = new WeakMap();

function build(rows, images, start, end) {
  if (end - start > 8) {
    const mid = start + Math.floor((end - start) / 2);
    const a = build(rows, images, start, mid), b = build(rows, images, mid, end);
    return { a, b, left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
      right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) };
  }
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = start; i < end; i++) {
    const row = rows[i], image = images.get(row.id);
    if (!image) continue;
    const x = row.x + image.dx, y = row.y + image.dy;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + image.bitmap.width);
    bottom = Math.max(bottom, y + image.bitmap.height);
  }
  return { start, end, left, top, right, bottom };
}

// Keep adjacent paint operations together. Exact ink tests still run
// on each candidate. Selection and transient moves need the full list.
export function sceneCandidates(snapshot, rows, images, moving, selection, left, top, right, bottom) {
  if (rows.length <= 8 || moving?.group || moving?.id != null || selection.length) return rows;
  let root = indexes.get(snapshot);
  if (!root) {
    root = build(rows, images, 0, rows.length);
    indexes.set(snapshot, root);
  }
  const result = [];
  function visit(node) {
    if (node.right <= left || node.bottom <= top || node.left >= right || node.top >= bottom) return;
    if (node.a) {
      visit(node.a);
      visit(node.b);
    } else {
      for (let i = node.start; i < node.end; i++) result.push(rows[i]);
    }
  }
  visit(root);
  return result;
}
