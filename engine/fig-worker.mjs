// One worker owns the loaded graph, the editor and its original archive.
// Queue requests from startup, including while Taffy initializes.
let queue = import("./fig-document.mjs");
self.onmessage = ({ data }) => {
  queue = queue.then(
    async (module) => {
      try {
        self.postMessage({ result: await module.dispatch(data) });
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
