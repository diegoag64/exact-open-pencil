// One private WebKit context per document. Only the AppKit host initiates requests.
import { estimateTextSize } from "@open-pencil/core/layout";
import { dispatch } from "./fig-document.mjs";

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
  const result = await dispatch(message);
  if (FIXED_TEST_IDS && message.op === "open") {
    result.metrics = estimateTextSize({
      text: "Port witness", fontSize: 16, fontFamily: "Inter", fontWeight: 400,
    });
  }
  if (result.data) result.data = encode(result.data);
  for (const image of result.images ?? []) image.data = encode(image.data);
  return JSON.stringify(result);
};
