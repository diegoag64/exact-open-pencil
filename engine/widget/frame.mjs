import { readEmbedderOrigin, serveEmbedder } from "./embed.mjs";

const origin = readEmbedderOrigin(location.search);
if (window.parent !== window && origin) start(origin);

function start(origin) {
  const status = document.querySelector("[role=status]");
  const caption = document.querySelector("footer");
  status.textContent = "Waiting for a FIG file";
  let current, worker, stopped = false;

  const connection = serveEmbedder({
    origin, listener: window, page: window.parent,
    handlers: {
      open,
      export() {
        if (worker) throw Error("A file is opening");
        if (!current) throw Error("No document is open");
        return { file: current };
      },
    },
  });

  async function open({ file, save }) {
    if (save) throw Error("The widget is read-only");
    if (!/\.fig$/i.test(file.name)) throw Error("Choose a FIG file");
    if (worker) throw Error("A file is opening");
    // Match openArchive's expansion budget before allocating the input buffer.
    if (file.size > 384 * 1024 * 1024) throw Error("FIG exceeds the 384 MiB preview limit");
    status.textContent = "Opening…";
    try {
      worker = new Worker("/engine/worker.js", { type: "module", name: "pencil-widget" });
      const png = await new Promise((resolve, reject) => {
        const fail = () => reject(Error("Cannot preview this FIG file"));
        worker.onerror = worker.onmessageerror = fail;
        worker.onmessage = ({ data }) => data.result instanceof Uint8Array ? resolve(data.result) : fail();
        // Closing the frame can terminate the file read as well as rendering.
        worker.postMessage({ op: "widgetPreview", file });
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
    }
  }

  window.addEventListener("pagehide", function hide(event) {
    if (event.persisted) return;
    window.removeEventListener("pagehide", hide);
    stopped = true;
    connection.close();
    worker?.terminate();
    current = undefined;
    document.querySelector("main").replaceChildren();
  });
}
