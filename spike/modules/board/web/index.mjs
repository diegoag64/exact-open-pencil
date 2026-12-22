const asset = name => new URL("assets/engine/" + name, document.baseURI);
const stats = window.boardProbe = {live: 0, listeners: 0, commits: [], sizes: [], retired: 0};
let engine;
async function load() {
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.type = "module";
    script.onload = resolve;
    script.onerror = () => reject(Error("CanvasKit"));
    script.src = asset("loader.js");
    document.head.append(script);
  });
  const font = new FontFace("Probe", "url(" + asset("InterVariable.ttf") + ")");
  document.fonts.add(await font.load());
  return window.initProbeCanvas({locateFile: name => asset(name).href});
}

class Drawing {
  constructor({element, props, events}) {
    this.element = element;

    this.scale = 1;
    this.abort = new AbortController();
    this.count = 0;
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText = "width:100%;height:100%;touch-action:none;display:block";
    this.canvas.tabIndex = 0;
    this.overlay = document.createElement("button");
    this.overlay.textContent = "Focus canvas";
    this.overlay.style.cssText = "position:absolute;top:4px;right:4px";
    element.style.position = "relative";
    element.append(this.canvas, this.overlay);
    this.setProps(props);
    stats.live++;
    this.worker = new Worker(asset("worker.js"), {type: "module"});
    this.worker.onerror = e => this.fail(e.message || "worker");
    this.worker.onmessage = ({data}) => {
      if (this.closed || this.failed) return;
      stats.sizes.push(JSON.stringify(data).length);
      this.box = data;
      this.pending = false;
      this.paint();
      if (data.kind === "commit") {
        const {id, x, y, width, height} = data;
        const value = [this.props.documentId, this.props.pane, id, x, y, width, height].join("/");
        stats.commits.push(value);
        events.emit("selected", value);
      }
    };
    this.observer = new ResizeObserver(() => this.paint());
    this.observer.observe(this.canvas);
    this.listen("click", () => this.canvas.focus(), this.overlay);
    this.listen("wheel", e => {
      e.preventDefault();
      this.canvas.dataset.wheel = e.deltaY;
    });
    this.listen("pointerdown", e => {
      if (!this.surface || this.drag || this.pending || e.button !== 0) return;
      const {x, y, width, height} = this.bounds();
      if (e.offsetX < x || e.offsetX > x + width || e.offsetY < y || e.offsetY > y + height) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = {id: e.pointerId, x: e.clientX, y: e.clientY};
      stats.moves = 0;
      stats.down = e.timeStamp;
    });
    this.listen("pointermove", e => {
      if (this.drag?.id !== e.pointerId) return;
      stats.moves++;
      this.paint(e.clientX - this.drag.x, e.clientY - this.drag.y);
    });
    this.listen("pointerup", e => {
      if (this.drag?.id !== e.pointerId) return;
      const delta = {dx: (e.clientX - this.drag.x) / this.scale, dy: (e.clientY - this.drag.y) / this.scale};
      this.drag = null;
      this.pending = true;
      stats.up = e.timeStamp;
      stats.sizes.push(JSON.stringify(delta).length);
      this.worker.postMessage(delta);
    });
    for (const type of ["pointercancel", "lostpointercapture", "keydown"]) {
      this.listen(type, e => {
        if (!this.drag || (type === "keydown" ? e.key !== "Escape" : e.pointerId !== this.drag.id)) return;
        this.canvas.releasePointerCapture(this.drag.id);
        this.drag = null;
        this.paint();
      });
    }
    (engine ??= load()).then(ck => {
      if (this.closed || this.failed) return;
      this.ck = ck;
      this.paint();
    }).catch(e => this.fail(String(e)));
  }

  setProps(props) {
    this.props = props;
    this.canvas.dataset.pane = props.pane;
  }

  listen(type, handler, target = this.canvas) {
    target.addEventListener(type, handler, {signal: this.abort.signal});
    stats.listeners++;
    this.count++;
  }

  bounds() {
    const {x, y, width, height} = this.box;
    // Keep the same zoom anchor at (20,20).
    return {x: 20 + (x - 20) * this.scale, y: 20 + (y - 20) * this.scale,
      width: width * this.scale, height: height * this.scale};
  }

  paint(dx = 0, dy = 0) {
    if (!this.ck || !this.box || this.closed || this.failed) return;
    const {ck, canvas} = this;
    const ratio = devicePixelRatio;
    const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (!this.surface || canvas.width !== w || canvas.height !== h) {
      this.surface?.dispose();
      canvas.width = w;
      canvas.height = h;
      this.surface = ck.MakeSWCanvasSurface(canvas);
      if (!this.surface) return this.fail("surface");
    }
    const ctx = this.surface.getCanvas();
    const paint = new ck.Paint();
    paint.setColor(ck.Color(0, 100, 200, 1));
    ctx.clear(ck.WHITE);
    const {x, y, width, height} = this.bounds();
    ctx.drawRect(ck.XYWHRect((x + dx)*ratio, (y + dy)*ratio, width*ratio, height*ratio), paint);
    paint.delete();
    this.surface.flush();
    canvas.dataset.scale = this.scale;
  }

  command(name) {
    if (name === "zoom") {
      this.scale *= 1.25;
      this.paint();
    }
  }

  fail(message) {
    if (this.closed || this.failed) return;
    this.failed = true;
    this.element.append("Engine error: " + message);
    this.worker.terminate();
  }

  destroy() {
    if (this.closed) return;
    this.closed = true;
    this.abort.abort();
    stats.listeners -= this.count;
    stats.live--;
    stats.retired++;
    this.observer.disconnect();
    this.worker.terminate();
    this.surface?.dispose();
    this.overlay.remove();
    this.canvas.remove();
  }
}

export const roster = {"drawing-view": {view: Drawing}};
