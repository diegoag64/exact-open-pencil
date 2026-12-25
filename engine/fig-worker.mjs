import { drawableEffects } from "./layer-effects.mjs";

// One worker owns the loaded graph, the editor and its original archive.
// Queue requests from startup, including while Taffy initializes.
let queue = import("./fig-document.mjs");
self.onmessage = ({ data }) => {
  queue = queue.then(
    async (module) => {
      try {
        self.postMessage({ result: await module.dispatch(data, pageRasterizer(data.effectInput)) });
      } catch (error) {
        self.postMessage({ error: error.message, unsupportedPage: error instanceof module.UnsupportedPage });
      }
      return module;
    },
    (error) => {
      self.postMessage({ error: error.message });
      throw error;
    },
  );
};

const procedural = new Set([
  "Aurora", "Swirl", "Marble", "Plasma", "Voronoi", "Stripes", "Checkerboard", "ColorWheel",
]);

// Request only built-in defaults and Core-rendered layer pixels. Imported properties,
// textures and URLs never reach the browser renderer. Keep saved frames on
// unsupported hosts and bound the time spent preparing a page.
function pageRasterizer(effectInput) {
  let deadline;
  return {
    effectInput,
    render(preset, { width, height }, input) {
      const types = preset.components.map(({ type }) => type);
      if ((input ? !effectInput || !drawableEffects(preset) : types.length !== 1 || !procedural.has(types[0])) ||
          JSON.stringify(preset) !== JSON.stringify({ components: types.map(type => ({ type })) }) ||
          ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 2048)) return null;
      deadline ??= performance.now() + 5000;
      const remaining = deadline - performance.now();
      if (remaining <= 0) return null;
      return new Promise(resolve => {
        const { port1, port2 } = new MessageChannel();
        const finish = bytes => {
          clearTimeout(timer);
          port1.close();
          if (!bytes) deadline = 0;
          resolve(bytes);
        };
        const timer = setTimeout(() => finish(null), remaining);
        port1.onmessage = event => finish(event.data);
        self.postMessage({ procedural: { types, width, height, input } }, [port2]);
      });
    },
  };
}
