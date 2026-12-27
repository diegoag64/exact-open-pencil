import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MAX_PAYLOAD_BYTES, TransferError, checkSize, decodeBase64, encodeBase64, malformed,
} from "./transfer-format.mjs";

const pasteboardScript = `
function run([name]) {
  ObjC.import("AppKit");
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const request = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)));
  const board = $.NSPasteboard.pasteboardWithName(name);
  if (request.operation === "types") {
    return JSON.stringify({ types: ObjC.deepUnwrap(board.types) || [], changeCount: board.changeCount });
  }
  if (request.operation === "clear") {
    board.clearContents;
    board.releaseGlobally;
    return "null";
  }
  if (request.operation === "write") {
    const item = $.NSPasteboardItem.alloc.init;
    for (const type of Object.keys(request.entries)) {
      const data = $.NSData.alloc.initWithBase64EncodedStringOptions(request.entries[type], 0);
      if (!item.setDataForType(data, type)) return '{"error":"PASTEBOARD_WRITE_FAILED"}';
    }
    board.clearContents;
    if (!board.writeObjects($.NSArray.arrayWithObject(item))) return '{"error":"PASTEBOARD_WRITE_FAILED"}';
    return "null";
  }
  if (board.changeCount !== request.changeCount) return '{"error":"PASTEBOARD_CHANGED"}';
  if (request.operation === "files") {
    const urls = [];
    let total = 0;
    const items = board.pasteboardItems;
    for (let i = 0; i < items.count; i++) {
      const url = items.objectAtIndex(i).stringForType("public.file-url");
      if (!url.isNil()) {
        total += url.lengthOfBytesUsingEncoding($.NSUTF8StringEncoding);
        if (total > request.maxBytes) return '{"error":"PAYLOAD_TOO_LARGE"}';
        urls.push(ObjC.unwrap(url));
      }
    }
    if (board.changeCount !== request.changeCount) return '{"error":"PASTEBOARD_CHANGED"}';
    return JSON.stringify(urls);
  }
  const data = board.dataForType(request.type);
  if (board.changeCount !== request.changeCount) return '{"error":"PASTEBOARD_CHANGED"}';
  if (data.isNil()) return '{"error":"PASTEBOARD_CHANGED"}';
  if (data.length > request.maxBytes) return '{"error":"PAYLOAD_TOO_LARGE"}';
  return JSON.stringify(ObjC.unwrap(data.base64EncodedStringWithOptions(0)));
}
`;

function run(name, request, { signal, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", pasteboardScript, name], {
      signal, maxBuffer: Math.max(65536, maxBytes * 2 + 1024), timeout: 15000,
    }, (error, stdout) => {
      if (error) {
        reject(signal?.aborted ? new TransferError("CANCELLED") : error);
        return;
      }
      try {
        const data = JSON.parse(stdout);
        if (data?.error) throw new TransferError(data.error);
        resolve(data);
      } catch (error) { reject(error); }
    });
    child.stdin.on("error", reject);
    child.stdin.end(JSON.stringify(request));
  });
}

async function readFile(url, maxBytes, signal) {
  let path;
  try { path = fileURLToPath(url); }
  catch { throw malformed(); }
  // Reject FIFOs/devices and cap reads even if a file grows after stat.
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw malformed();
    checkSize(stat.size, maxBytes);
    const bytes = new Uint8Array(stat.size);
    let offset = 0;
    while (offset < bytes.byteLength) {
      if (signal?.aborted) throw new TransferError("CANCELLED");
      const { bytesRead } = await handle.read(bytes, offset, bytes.byteLength - offset);
      if (!bytesRead) throw new TransferError("FILE_CHANGED");
      offset += bytesRead;
    }
    if ((await handle.read(new Uint8Array(1), 0, 1)).bytesRead) throw new TransferError("FILE_CHANGED");
    const name = basename(path);
    const extension = name.split(".").pop().toLowerCase();
    const mimeType = fileTypes.get(extension) ?? "application/octet-stream";
    return { name, mimeType, bytes };
  } finally {
    await handle.close();
  }
}

const fileTypes = new Map([
  ["svg", "image/svg+xml"], ["jpg", "image/jpeg"],
  ...["png", "jpeg", "webp", "gif", "avif"].map(ext => [ext, "image/" + ext]),
]);

export function createNamedMacOSPasteboard() {
  if (process.platform !== "darwin") throw new TransferError("UNSUPPORTED_PLATFORM");
  const name = "org.exact.transfer." + randomUUID();
  return {
    readTypes: options => run(name, { operation: "types" }, options),
    async read(type, { maxBytes, changeCount, signal }) {
      checkSize(0, maxBytes);
      const value = await run(name, { operation: "read", type, maxBytes, changeCount }, { maxBytes, signal });
      return decodeBase64(value, maxBytes);
    },
    async readFiles({ maxBytes, changeCount, signal }) {
      checkSize(0, maxBytes);
      const urls = await run(name, { operation: "files", maxBytes, changeCount }, { maxBytes, signal });
      const files = [];
      let remaining = maxBytes;
      for (const url of urls) {
        if (signal?.aborted) throw new TransferError("CANCELLED");
        const file = await readFile(url, remaining, signal);
        remaining -= file.bytes.byteLength;
        files.push(file);
      }
      return files;
    },
    write(entries, { maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, signal } = {}) {
      const encoded = {};
      let total = 0;
      for (const [type, bytes] of Object.entries(entries)) {
        if (!(bytes instanceof Uint8Array)) throw malformed();
        checkSize(total += bytes.byteLength, maxBytes);
        encoded[type] = encodeBase64(bytes);
      }
      return run(name, { operation: "write", entries: encoded }, { maxBytes, signal });
    },
    clear: () => run(name, { operation: "clear" }),
  };
}
