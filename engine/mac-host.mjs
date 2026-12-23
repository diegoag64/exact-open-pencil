// One private WebKit context per document. Only the AppKit host initiates requests.
import { setFigCanvasCompressor } from "@open-pencil/core/io/formats/fig";
import { buildFigCanvas } from "../node_modules/@open-pencil/core/dist/io/formats/fig/export/compress.js";
import { estimateTextSize } from "@open-pencil/core/layout";
import { dispatch, UnsupportedPage } from "./fig-document.mjs";

// The private WebKit engine has no worker URL. Run Core’s compressor in this context.
setFigCanvasCompressor(buildFigCanvas);

function encode(data) {
  const bytes = new Uint8Array(data);
  let value = "";
  for (let i = 0; i < bytes.length; i += 32768)
    value += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(value);
}

window.exchange = async (message) => {
  if (message.op === "open") {
    message.data = Uint8Array.from(atob(message.data), (v) => v.charCodeAt(0)).buffer;
  }
  let result;
  try {
    result = await dispatch(message);
  } catch (error) {
    if (error instanceof UnsupportedPage) return { unsupportedPage: true };
    throw error;
  }
  if (FIXED_TEST_IDS && message.op === "open") {
    result.metrics = estimateTextSize({
      text: "Port witness", fontSize: 16, fontFamily: "Inter", fontWeight: 400,
    });
  }
  if (result.data) result.data = encode(result.data);
  for (const image of result.images ?? []) image.data = encode(image.data);
  return JSON.stringify(result);
};
