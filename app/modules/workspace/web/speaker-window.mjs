export function presenterChannelName(id) {
  return `openpencil-presenter:${id}`;
}

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const nextKeys = new Set(["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"]);
const previousKeys = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"]);
const noteScrollKeys = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"]);
const noteSizes = [0.875, 1, 1.125, 1.375, 1.625, 2];

function isStatus(value) {
  return value.type === "status" && typeof value.title === "string" && Array.isArray(value.slides) &&
    Array.from(value.slides).every(slide => object(slide) && typeof slide.id === "string" && count(slide.number) &&
      (slide.thumbnail === null || typeof slide.thumbnail === "string") && typeof slide.notes === "string") &&
    count(value.index) && (value.index < value.slides.length || (!value.slides.length && value.index === 0)) &&
    count(value.played) && count(value.steps) && Number.isFinite(value.startedAt);
}

export function createPresenterLink({ id, getStatus, onCommand, Channel = globalThis.BroadcastChannel }) {
  if (typeof Channel !== "function") return;
  const channel = new Channel(presenterChannelName(id));
  let closed = false;
  const publish = () => {
    if (closed) return;
    const status = getStatus();
    if (status) channel.postMessage(status);
  };
  const receive = ({ data }) => {
    if (closed || !object(data)) return;
    switch (data.type) {
      case "hello": publish(); break;
      case "slide": if (Number.isSafeInteger(data.index)) onCommand(data); break;
      case "next":
      case "previous":
      case "stop": onCommand(data); break;
    }
  };
  channel.addEventListener("message", receive);
  return {
    publish,
    close() {
      if (closed) return;
      closed = true;
      channel.removeEventListener("message", receive);
      channel.postMessage({ type: "ended" });
      channel.close();
    },
  };
}

const style = `
  :root {color-scheme:light dark;font:100% system-ui;background:Canvas;color:CanvasText}
  body {margin:0;padding:1rem;display:grid;gap:1rem}
  header,.controls {display:flex;align-items:center;gap:.75rem;flex-wrap:wrap}
  h1,h2,p {margin:0;overflow-wrap:anywhere}
  h1 {font-size:1.125rem;flex:1}
  h2 {font-size:1rem}
  button {font:inherit;padding:.35rem .65rem;cursor:pointer}
  button:disabled {cursor:default}
  time {font-variant-numeric:tabular-nums}
  main {display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:1rem}
  section,aside {min-width:0;display:grid;align-content:start;gap:.5rem}
  .preview {display:grid;place-items:center;aspect-ratio:16/9;background:color-mix(in srgb,CanvasText 8%,Canvas);border-radius:.4rem;overflow:hidden}
  .preview img {width:100%;height:100%;object-fit:contain;min-height:0}
  .notes {white-space:pre-wrap;max-block-size:32vh;overflow:auto;padding:.5rem;border:1px solid GrayText;border-radius:.4rem}
  nav {display:flex;gap:.5rem;overflow:auto;padding:.3rem}
  nav button {flex:none;width:6rem;display:grid;gap:.25rem}
  nav button[aria-current=true] {outline:2px solid Highlight;outline-offset:1px}
  [hidden] {display:none!important}
  @media (max-width: 640px) {main {grid-template-columns:minmax(0,1fr)}}
`;

export function mountSpeakerWindow({ popup, id, labels, language, Channel = popup.BroadcastChannel ?? globalThis.BroadcastChannel,
  now = () => Date.now(), setIntervalFn = popup.setInterval?.bind(popup) ?? globalThis.setInterval,
  clearIntervalFn = popup.clearInterval?.bind(popup) ?? globalThis.clearInterval }) {
  const doc = popup.document;
  const make = (tag, text) => {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const button = (text, click) => {
    const el = make("button", text);
    el.type = "button";
    el.onclick = click;
    return el;
  };
  const number = new Intl.NumberFormat(language);
  let status, timerStart, ended = false, disposed = false, noteSize = 2;
  const channel = typeof Channel === "function" ? new Channel(presenterChannelName(id)) : null;
  const send = (type, index) => {
    if (!disposed && !ended && (status?.slides.length || type === "hello"))
      channel?.postMessage(index === undefined ? { type } : { type, index });
  };
  const header = make("header");
  const title = make("h1", labels.open);
  title.dir = "auto";
  const counter = make("span");
  const builds = make("span");
  const timer = make("time", "0:00");
  timer.setAttribute("aria-label", labels.elapsed);
  const restart = button(labels.restart, () => { timerStart = now(); updateTimer(); });
  const exit = button(labels.exit, () => send("stop"));
  header.append(title, counter, builds, timer, restart, exit);
  const message = make("p");
  message.setAttribute("role", "status");
  const main = make("main");
  const stage = make("section");
  const currentLabel = make("h2");
  const current = preview();
  const controls = make("div");
  controls.className = "controls";
  controls.append(button(labels.previous, () => send("previous")), button(labels.next, () => send("next")));
  stage.append(currentLabel, current.box, controls);
  const side = make("aside");
  const nextLabel = make("h2", labels.nextSlide);
  const next = preview();
  const notesHeader = make("div");
  notesHeader.className = "controls";
  const notes = make("p");
  notes.className = "notes";
  notes.dir = "auto";
  notes.tabIndex = 0;
  notes.setAttribute("aria-label", labels.notes);
  const smaller = button(labels.smaller, () => resizeNotes(-1));
  const larger = button(labels.larger, () => resizeNotes(1));
  notesHeader.append(make("h2", labels.notes), smaller, larger);
  side.append(nextLabel, next.box, notesHeader, notes);
  main.append(stage, side);
  const strip = make("nav");
  strip.setAttribute("aria-label", labels.slides);
  let thumbs = [];
  doc.documentElement.lang = language;
  doc.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  doc.title = labels.open;
  doc.head.append(make("style", style));
  doc.body.replaceChildren(header, message, main, strip);

  function preview() {
    const box = make("div");
    box.className = "preview";
    const image = make("img");
    image.alt = "";
    const caption = make("span");
    box.append(image, caption);
    return { box, image, caption };
  }
  function slideLabel(slide) {
    return labels.slide.replace("{number}", number.format(slide.number));
  }
  function picture({ image, caption }, slide, fallback) {
    const url = slide?.thumbnail;
    image.hidden = !url;
    if (url && image.getAttribute("src") !== url) image.setAttribute("src", url);
    if (!url) image.removeAttribute("src");
    caption.hidden = Boolean(url);
    caption.textContent = slide ? slideLabel(slide) : fallback;
  }
  function resizeNotes(delta) {
    noteSize = Math.max(0, Math.min(noteSizes.length - 1, noteSize + delta));
    notes.style.fontSize = `${noteSizes[noteSize]}rem`;
    smaller.disabled = noteSize === 0;
    larger.disabled = noteSize === noteSizes.length - 1;
  }
  function updateTimer() {
    const start = timerStart ?? status?.startedAt;
    const seconds = start === undefined ? 0 : Math.max(0, Math.floor((now() - start) / 1000));
    const minutes = Math.floor(seconds / 60);
    const rest = String(seconds % 60).padStart(2, "0");
    timer.textContent = minutes < 60 ? `${minutes}:${rest}` :
      `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${rest}`;
  }
  function render() {
    const slides = status?.slides ?? [];
    const active = status?.index ?? 0;
    main.hidden = strip.hidden = exit.disabled = restart.disabled = ended || !slides.length;
    message.hidden = !main.hidden;
    message.textContent = ended ? labels.ended : status ? labels.end : labels.waiting;
    title.textContent = status?.title || labels.open;
    counter.hidden = !status;
    counter.textContent = status ? `${number.format(slides.length ? active + 1 : 0)} / ${number.format(slides.length)}` : "";
    builds.hidden = !status?.steps;
    builds.textContent = builds.hidden ? "" : labels.build.replace("{played}", number.format(status.played))
      .replace("{steps}", number.format(status.steps));
    if (main.hidden) return;
    currentLabel.textContent = slideLabel(slides[active]);
    picture(current, slides[active], "");
    picture(next, slides[active + 1], labels.end);
    notes.textContent = slides[active].notes || labels.noNotes;
    if (thumbs.length !== slides.length) {
      thumbs = slides.map((_, index) => {
        const item = button("", () => send("slide", index));
        const image = preview();
        const numeral = make("span");
        item.append(image.box, numeral);
        return { item, image, numeral };
      });
      strip.replaceChildren(...thumbs.map(({ item }) => item));
    }
    for (const [index, slide] of slides.entries()) {
      const { item, image, numeral } = thumbs[index];
      item.setAttribute("aria-label", slideLabel(slide));
      if (index === active) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
      picture(image, slide, "");
      image.caption.textContent = "";
      numeral.textContent = number.format(slide.number);
    }
  }
  function stopListening() {
    clearIntervalFn(tick);
    channel?.removeEventListener("message", receive);
    channel?.close();
    popup.removeEventListener("keydown", keydown);
  }
  function receive({ data }) {
    if (disposed || ended || !object(data)) return;
    if (data.type === "ended") {
      ended = true;
      stopListening();
    } else if (isStatus(data)) status = data;
    else return;
    render();
    updateTimer();
  }
  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || !status?.slides.length ||
        ((event.key === " " || event.key === "Enter") && event.target?.closest?.("button"))) return;
    if (noteScrollKeys.has(event.key) && notes.scrollHeight > notes.clientHeight && notes.contains(event.target)) return;
    if (nextKeys.has(event.key)) send("next");
    else if (previousKeys.has(event.key)) send("previous");
    else if (event.key === "Home") send("slide", 0);
    else if (event.key === "End") send("slide", status.slides.length - 1);
    else if (event.key === "Escape") send("stop");
    else return;
    event.preventDefault();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (!ended) stopListening();
    popup.removeEventListener("beforeunload", dispose);
    popup.removeEventListener("pagehide", dispose);
  }
  resizeNotes(0);
  render();
  const tick = setIntervalFn(() => {
    if (!status) send("hello");
    updateTimer();
  }, 1000);
  popup.addEventListener("keydown", keydown);
  popup.addEventListener("beforeunload", dispose);
  popup.addEventListener("pagehide", dispose);
  channel?.addEventListener("message", receive);
  send("hello");
  return dispose;
}
