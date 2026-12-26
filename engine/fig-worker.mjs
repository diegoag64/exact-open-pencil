import { drawableEffects } from "./layer-effects.mjs";
import { drawableFill } from "./shader-fills.mjs";

// One worker owns the loaded graph, the editor and its original archive.
// Queue requests from startup, including while Taffy initializes.
let queue = import("./fig-document.mjs").then(module => {
  module.keepOnlineFonts();
  return module;
});
const waiting = new Set();
let fontList = 0;
self.onmessage = ({ data }) => {
  if (data.stopOnlineFonts) {
    // Ahead of the queue. Requests sent earlier must not turn them on again.
    for (const request of waiting) request.onlineFonts = false;
    self.dispatchEvent(new Event("stoponlinefonts"));
    return;
  }
  waiting.add(data);
  queue = queue.then(
    async (module) => {
      try {
        if ((data.fontList ?? 0) !== fontList) {
          await module.useBrowserFonts(data.fontList ?? 0);
          fontList = data.fontList ?? 0;
        }
        // An opt-out can arrive while the page supplies its installed list.
        // Keep this request cancellable until dispatch consumes the setting.
        waiting.delete(data);
        const result = await module.dispatch(data, pageRasterizer(data.effectInput),
          progress => self.postMessage({ progress }));
        self.postMessage({ result });
      } catch (error) {
        waiting.delete(data);
        self.postMessage({ error: error.message, unsupportedPage: error instanceof module.UnsupportedPage });
      }
      return module;
    },
    (error) => {
      waiting.delete(data);
      self.postMessage({ error: error.message });
      throw error;
    },
  );
};

// Request only listed shaders and settings, and Core-rendered layer pixels.
// Imported textures and URLs never reach the browser renderer. Keep saved
// frames on unsupported hosts and bound the time spent preparing a page.
function pageRasterizer(effectInput) {
  let deadline;
  return {
    effectInput,
    render(preset, { width, height }, input) {
      const { components, ...rest } = preset;
      if (!(input ? effectInput && drawableEffects(preset) : drawableFill(preset)) || Object.keys(rest).length ||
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
        self.postMessage({ procedural: { components, width, height, input } }, [port2]);
      });
    },
  };
}
