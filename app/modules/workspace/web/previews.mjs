import { paintBackdrop, drawRaster } from "./composition.mjs";
import { tabEdited } from "./locale.mjs";

function editedAt(time, language) {
  if (!time) return "";
  const now = new Date(), then = new Date(time);
  const age = Math.max(0, now - then);
  const relative = new Intl.RelativeTimeFormat(language, { style: "short", numeric: "auto" });
  const localDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.max(1, (localDay(now) - localDay(then)) / 86400000);
  const value = age < 60000 ? relative.format(0, "second")
    : age < 3600000 ? relative.format(-Math.floor(age / 60000), "minute")
    : age < 86400000 ? relative.format(-Math.floor(age / 3600000), "hour")
    : days < 7 ? relative.format(-days, "day")
    : then.toLocaleDateString(language, { month: "short", day: "numeric" });
  return tabEdited[language].replace("{time}", value);
}

// Render the projected page without its viewport, selection or editing overlays.
function cover(tab) {
  const rows = tab.state.rows.filter(row => !row.hidden);
  if (!rows.length) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 504;
  canvas.height = 284;
  const ctx = canvas.getContext("2d");
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const item of rows) {
    const row = item.bounds ?? item;
    left = Math.min(left, row.x);
    top = Math.min(top, row.y);
    right = Math.max(right, row.x + row.width);
    bottom = Math.max(bottom, row.y + row.height);
  }
  const scale = Math.min(480 / Math.max(1, right - left), 260 / Math.max(1, bottom - top));
  ctx.setTransform(scale, 0, 0, scale, 252 - scale * (right + left) / 2, 142 - scale * (bottom + top) / 2);
  const color = tab.state.pageColor;
  if (color) paintBackdrop(ctx, rows, `rgb(${color.r * 255}, ${color.g * 255}, ${color.b * 255})`);
  for (const row of rows) {
    const image = tab.images.get(row.id);
    if (image) drawRaster(ctx, row, image.bitmap, row.x + image.dx, row.y + image.dy);
  }
  const image = document.createElement("img");
  image.alt = "";
  image.src = canvas.toDataURL();
  return image;
}

export function tabPreviews(tabs, container) {
  const controller = new AbortController();
  const listen = (node, type, fn, capture = false) =>
    node.addEventListener(type, fn, { capture, signal: controller.signal });
  const card = document.createElement("div");
  card.dataset.testid = "tabbar-preview";
  card.setAttribute("aria-hidden", "true");
  const root = card.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host { position:fixed; z-index:1000; pointer-events:none;
      width:min(268px,calc(100vw - 16px)); padding:8px; box-sizing:border-box; border-radius:12px;
      font:600 13px/1.5 system-ui,sans-serif; color:light-dark(#202634,#f7f7fa);
      background:light-dark(white,#27272a); box-shadow:0 4px 20px #0003,0 0 0 1px #8884 }
    section { display:grid; place-items:center; aspect-ratio:16/9; background:light-dark(#f3f4f6,#37373a);
      border-radius:8px; overflow:hidden; font-size:26px; color:#9095a1 }
    img { display:block; width:100% }
    bdi { display:block; margin:7px 4px 1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
    small { display:block; margin-inline:4px; font:400 12px/1.5 system-ui,sans-serif; opacity:.82 }
  </style><section></section><bdi></bdi><small></small>`;
  const row = target => target?.closest?.('[id^="workspace-tab-"]');
  const key = anchor => anchor?.id.slice("workspace-tab-".length);
  let warm = false;
  let current, timer, keyboard, pressed, tick, described;
  function metadata() {
    const time = tabs.get(key(current))?.edited;
    const language = document.documentElement.lang || "en";
    const text = editedAt(time, language);
    root.querySelector("small").textContent = text;
    if (text) {
      described = current.querySelector('button[id^="tab-"]');
      described?.setAttribute("aria-description", text);
    }
  }
  function clearMetadata() {
    clearInterval(tick);
    described?.removeAttribute("aria-description");
    described = null;
  }
  function hide() {
    clearTimeout(timer);
    clearMetadata();
    card.remove();
    root.querySelector("section").replaceChildren();
    current = null;
    keyboard = false;
  }
  function place() {
    if (!current || !card.isConnected) return;
    const rect = current.getBoundingClientRect();
    const x = document.documentElement.dir === "rtl" ? rect.right - card.offsetWidth : rect.left;
    card.style.left = Math.max(8, Math.min(x, innerWidth - card.offsetWidth - 8)) + "px";
    card.style.top = rect.bottom + 4 + "px";
  }
  function show() {
    const tab = tabs.get(key(current));
    if (!current?.isConnected || !tab?.state) return hide();
    warm = true;
    root.querySelector("section").replaceChildren(cover(tab) ?? "▧");
    root.querySelector("bdi").textContent = tab.filename;
    clearMetadata();
    metadata();
    if (tab.edited) tick = setInterval(metadata, 30000);
    if (!card.isConnected) container.append(card);
    place();
  }
  function enter(anchor, focus) {
    if (anchor !== pressed) pressed = null;
    if (!anchor || pressed || !tabs.get(key(anchor))?.state) return hide();
    clearTimeout(timer);
    current = anchor;
    keyboard = focus;
    if (focus || warm) show();
    else timer = setTimeout(show, 300);
  }
  // Scrolling a newly focused tab under a stationary pointer also fires
  // pointerover/out. Only actual movement should take over from the keyboard.
  listen(document, "pointermove", e => {
    if (keyboard && e.pointerType !== "touch" && (e.movementX || e.movementY)) {
      if (!e.target.closest?.("#workspace-tabs")) warm = false;
      enter(row(e.target), false);
    }
  });
  listen(document, "pointerover", e => {
    if (keyboard) return;
    if (e.pointerType === "touch" || row(e.target) === row(e.relatedTarget)) return;
    enter(row(e.target), false);
  });
  listen(document, "pointerout", e => {
    if (keyboard || e.pointerType === "touch") return;
    if (e.target.closest?.("#workspace-tabs") && !e.relatedTarget?.closest?.("#workspace-tabs")) {
      warm = false;
      pressed = null;
      hide();
    }
  });
  listen(document, "focusin", e => {
    if (e.target.matches(":focus-visible")) enter(row(e.target), true);
    else hide();
  }, true);
  listen(document, "focusout", e => { if (keyboard && !row(e.relatedTarget)) {
      warm = false;
      hide();
    } }, true);
  listen(document, "pointerdown", e => { pressed = row(e.target); hide(); }, true);
  listen(document, "keydown", e => {
    pressed = null;
    if (e.key === "Escape" || e.key === "Enter" || e.key === " ") hide();
  }, true);
  listen(document, "scroll", e => {
    if (!current || !e.target.contains(current)) return;
    if (keyboard) place();
    else hide();
  }, true);
  listen(window, "resize", place);
  listen(window, "blur", () => { warm = false; hide(); });
  return {
    updated(id) { if (card.isConnected && key(current) === id) show(); },
    removed(id) { if (key(current) === id) hide(); },
    destroy() { controller.abort(); hide(); },
  };
}
