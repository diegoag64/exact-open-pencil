import { computeBounds, fitViewport, groupMarks, SELECTION_INSETS } from "./zoom.mjs";

// OpenPencil's usePinClusters measures the centers of 32 px bubbles in the
// translated layer. Pan moves the layer, so only zoom changes the groups.
const gap = 28;

// Fit the tips in document space. Stop once the nearest pair clears the
// gap by 25% on either axis. Coincident tips use Core's full zoom range.
export function clusterCamera(members, width, height) {
  let nearest = Infinity;
  const points = members.map(({ thread: { x, y } }) => ({ x, y, width: 0, height: 0 }));
  for (const [index, a] of points.entries()) {
    for (let i = 0; i < index; i++) {
      const b = points[i];
      nearest = Math.min(nearest, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
    }
  }
  const cap = nearest > 0 ? gap * 1.25 / nearest : undefined;
  const { zoom, panX, panY } = fitViewport(computeBounds(points), { width, height }, SELECTION_INSETS, cap);
  return { x: (width / 2 - panX) / zoom, y: (height / 2 - panY) / zoom, zoom };
}

function center(pins) {
  let x = 0, y = 0;
  for (const pin of pins) {
    x += pin.x;
    y += pin.y;
  }
  return { x: x / pins.length, y: y / pins.length, width: 0, height: 0 };
}

export function groupCommentPins(threads, scale, openThread) {
  const linked = [];
  const standalone = [];
  for (const thread of threads) {
    const pin = { thread, x: thread.x * scale + 16, y: thread.y * scale - 16 };
    if (thread === openThread) {
      standalone.push({ item: [pin], rect: center([pin]) });
      continue;
    }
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
    if (groups.length === marks.length) return marks.concat(standalone);
    marks = groups.map(({ items, rect }) => ({ item: items.flat(), rect }));
  }
}

export function threadLabel({ author, text }) {
  return author + ": " + text.replace(/\s+/gu, " ").trim();
}

export function commentEntry({ author, text }, tag = "p") {
  const name = document.createElement("bdi"), body = document.createElement(tag);
  name.textContent = author;
  body.dir = "auto";
  body.textContent = text;
  return [name, body];
}

export function appendReplies(container, thread) {
  for (const response of thread.replies) {
    const article = document.createElement("article");
    article.append(...commentEntry(response));
    container.append(article);
  }
}

// Keep the captured button in place in the DOM. Rebuilding the cluster
// list mid-drag can detach it just as it crosses another pin.
export function trackPinDrag(press, pane, thread, scale, card, finish) {
  const pin = press.currentTarget;
  const pointer = press.pointerId;
  const controller = new AbortController();
  const { signal } = controller;
  const place = ({ x, y }) => {
    pin.style.left = x * scale + "px";
    pin.style.top = y * scale + "px";
    if (card) placeThreadCard(card, pane.canvas, pane.left + x * scale, pane.top + y * scale);
  };
  const end = cancelled => {
    controller.abort();
    if (cancelled && pin.hasPointerCapture(pointer)) pin.releasePointerCapture(pointer);
    if (drag.at) {
      pin.removeAttribute("data-dragging");
      place(thread);
    }
    finish(cancelled, drag.at);
  };
  const drag = { pinPane: pane, cancel: () => end(true) };
  const position = event => {
    const dx = event.clientX - press.clientX, dy = event.clientY - press.clientY;
    if (!drag.at && Math.hypot(dx, dy) < 3) return;
    return { x: thread.x + dx / scale, y: thread.y + dy / scale };
  };
  pin.setPointerCapture(pointer);
  pin.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer) return;
    drag.at = position(event);
    if (!drag.at) return;
    pin.toggleAttribute("data-dragging", true);
    place(drag.at);
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    pin.addEventListener(type, event => {
      if (event.pointerId !== pointer) return;
      // The release can cross the threshold without a final pointermove.
      if (type === "pointerup") drag.at = position(event);
      end(type !== "pointerup");
    }, { signal });
  }
  // Escape cancels the gesture before an open thread can dismiss itself.
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.stopPropagation();
    event.preventDefault();
    drag.cancel();
  }, { signal, capture: true });
  return drag;
}

// A pin rises 32 px above its tip. Keep an 8 px gap on whichever side fits.
export function placeThreadCard(card, canvas, x, y) {
  const bounds = canvas.getBoundingClientRect();
  const tipX = bounds.left + x, tipY = bounds.top + y;
  const width = card.offsetWidth;
  const right = tipX + 32 + 8;
  let left = right + width <= innerWidth - 8 ? right : tipX - width - 8;
  let top = tipY - 32;
  // On narrow screens leave the pin reachable for a second click.
  if (left < 8) {
    left = tipX + 16 - width / 2;
    const above = top - 16, below = innerHeight - tipY - 16;
    card.style.setProperty("--thread-space", Math.max(above, below) + "px");
    top = below >= above ? tipY + 8 : top - 8 - card.offsetHeight;
  } else {
    card.style.removeProperty("--thread-space");
  }
  card.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + "px";
  card.style.top = Math.max(8, Math.min(top, innerHeight - card.offsetHeight - 8)) + "px";
}
