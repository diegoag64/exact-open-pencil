import { readEmbedderOrigin, serveEmbedder } from "./embed.mjs";

const origin = readEmbedderOrigin(location.search);
if (window.parent !== window && origin) start(origin);

function start(origin) {
  const status = document.querySelector("[role=status]");
  const caption = document.querySelector("footer");
  status.textContent = "Waiting for a FIG file";
  let current, worker, opening = false, stopped = false;

  const connection = serveEmbedder({
    origin, listener: window, page: window.parent,
    handlers: {
      open,
      export() {
        if (opening) throw Error("A file is opening");
        if (!current) throw Error("No document is open");
        return { file: current };
      },
    },
  });

  async function open({ file, save }) {
    if (save) throw Error("The widget is read-only");
    if (!/\.fig$/i.test(file.name)) throw Error("Choose a FIG file");
    if (opening) throw Error("A file is opening");
    opening = true;
    status.textContent = "Opening…";
    try {
      const data = await file.arrayBuffer();
      if (stopped) return {};
      worker = new Worker("/engine/worker.js", { type: "module", name: "pencil-widget" });
      const png = await new Promise((resolve, reject) => {
        const fail = () => reject(Error("Cannot preview this FIG file"));
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({ data }) => data.result instanceof Uint8Array ? resolve(data.result) : fail();
        worker.postMessage({ op: "widgetPreview", data }, [data]);
      });
      const preview = new Image();
      preview.alt = file.name;
      preview.src = URL.createObjectURL(new Blob([png], { type: "image/png" }));
      try {
        await preview.decode();
      } finally {
        URL.revokeObjectURL(preview.src);
      }
      if (stopped) return {};
      current = file;
      status.textContent = "";
      status.parentElement.replaceChildren(preview, status);
      caption.hidden = false;
      caption.textContent = file.name;
      connection.tell("opened", { name: file.name.replace(/\.fig$/i, "") });
      return {};
    } catch (error) {
      status.textContent = current ? "" : "Preview unavailable";
      throw error;
    } finally {
      worker?.terminate();
      worker = undefined;
      opening = false;
    }
  }

  window.addEventListener("pagehide", () => {
    stopped = true;
    connection.close();
    worker?.terminate();
    current = undefined;
    document.querySelector("main").replaceChildren();
  }, { once: true });
}
