import { groupMarks } from "./zoom.mjs";

// OpenPencil's usePinClusters measures the centers of 32 px bubbles in the
// translated layer. Pan moves the layer, so only zoom changes the groups.
const gap = 28;

function center(pins) {
  let x = 0, y = 0;
  for (const pin of pins) {
    x += pin.x;
    y += pin.y;
  }
  return { x: x / pins.length, y: y / pins.length, width: 0, height: 0 };
}

export function groupCommentPins(threads, scale) {
  const linked = [];
  for (const thread of threads) {
    const pin = { thread, x: thread.x * scale + 16, y: thread.y * scale - 16 };
    // A new pin can bridge several groups, even far from their centers.
    const near = linked.filter(group => group.some(member =>
      Math.abs(member.x - pin.x) < gap && Math.abs(member.y - pin.y) < gap));
    for (const group of near) linked.splice(linked.indexOf(group), 1);
    const joined = near.length === 1 ? near[0] : near.flat();
    joined.push(pin);
    linked.push(joined);
  }

  // A count bubble can land on another mark. Recenter using all original
  // pins after each merge, until the centers are clear.
  let marks = linked.map(item => ({ item, rect: center(item) }));
  for (;;) {
    const groups = groupMarks(marks, gap, items => center(items.flat()));
    if (groups.length === marks.length) return marks;
    marks = groups.map(({ items, rect }) => ({ item: items.flat(), rect }));
  }
}
