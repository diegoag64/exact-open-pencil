import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { encodeTransferDocument } from "../../engine/transfer-providers.mjs";

const paste = (target, representations) => target.evaluate((element, data) => {
  const clipboardData = new DataTransfer();
  for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
  return !element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, composed: true, cancelable: true }));
}, representations);

const [dist, proof] = process.argv.slice(2).map(path => resolve(path));
const mode = process.argv[4];
const source = resolve(".parity/source");
const { chromium, expect } = await import(pathToFileURL(source + "/node_modules/@playwright/test/index.mjs"));
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const file = resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  try {
    if (!file.startsWith(dist + "/")) throw Error("Outside build");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"] });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const photoKeys = { unsplash: randomUUID(), pexels: randomUUID() };
  await page.addInitScript(secrets => {
    window.Worker = class extends Worker {
      postMessage(message, ...args) {
        if (window.holdTransfer && message.op === "transfer") {
          window.pendingTransfer = true;
          return;
        }
        if (message.action === "insertPhoto") {
          const encoded = JSON.stringify(message);
          (window.photoIntents ??= []).push(secrets.some(secret => encoded.includes(secret)));
        }
        super.postMessage(message, ...args);
      }
    };
  }, Object.values(photoKeys));
  const iconRequests = [];
  const heart = '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>';
  // Canned Iconify answers keep the probe offline.
  const iconify = url => {
    iconRequests.push(url.pathname + url.search);
    const headers = { "Access-Control-Allow-Origin": "*" };
    const json = body => ({ headers, contentType: "application/json", body: JSON.stringify(body) });
    const query = url.searchParams.get("query");
    if (url.pathname === "/search")
      return query === "offline" ? { headers, status: 503 } :
        json({ icons: query === "nothing" ? [] : ["lucide:heart", "lucide:missing", "../escape:x"] });
    if (url.pathname === "/lucide.json") return json(url.searchParams.get("icons") === "heart"
      ? { prefix: "lucide", width: 24, height: 24, icons: { heart: { body: heart } } }
      : { prefix: "lucide", icons: {}, not_found: ["missing"] });
    return { headers, contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" color="#000">${heart}</svg>` };
  };
  const photoRequests = [];
  const photoReports = [];
  let stockBytes;
  const stock = async (route, url) => {
    const headers = { "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Accept-Version" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    photoRequests.push(url);
    const request = await route.request().allHeaders();
    if (url.hostname.startsWith("images.")) {
      assert.equal(request.authorization, undefined, "API keys must not reach the image CDN");
      return route.fulfill({ headers, contentType: "image/png", body: stockBytes });
    }
    const unsplash = url.hostname === "api.unsplash.com";
    assert.equal(request.authorization, unsplash ? `Client-ID ${photoKeys.unsplash}` : photoKeys.pexels);
    assert.equal(request["accept-version"], unsplash ? "v1" : undefined);
    // A refused report must leave the placed photo alone.
    if (url.pathname === "/photos/reef/download") {
      photoReports.push(url.search);
      return route.fulfill({ headers, status: 503 });
    }
    const query = url.searchParams.get("query");
    if (query === "offline") return route.fulfill({ headers, status: 503 });
    const cdn = unsplash ? "https://images.unsplash.com" : "https://images.pexels.com";
    const preview = cdn + "/stock?size=preview", asset = cdn + "/stock?size=full";
    const dimensions = { width: 120, height: 80 };
    const item = unsplash
      ? { ...dimensions, id: "reef", alt_description: "Reef", urls: { small: preview, regular: asset },
        user: { name: "Ada", links: { html: "https://unsplash.com/@ada" } },
        links: { html: "https://unsplash.com/photos/reef",
          download_location: "https://api.unsplash.com/photos/reef/download?ixid=probe" } }
      : { ...dimensions, id: 1, alt: "Forest", src: { medium: preview, large: asset },
        photographer: "Lin", photographer_url: "https://www.pexels.com/@lin/", url: "https://www.pexels.com/photo/1/" };
    const results = query === "nothing" ? [] : [item];
    return route.fulfill({ headers, json: unsplash
      ? (url.pathname === "/photos" ? results : { results }) : { photos: results } });
  };
  const photoOrigins = new Set(["https://api.unsplash.com", "https://images.unsplash.com",
    "https://api.pexels.com", "https://images.pexels.com"]);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (mode === "--insert-icon" && url.origin === "https://api.iconify.design") return route.fulfill(iconify(url));
    if (mode === "--insert-photo" && photoOrigins.has(url.origin)) return stock(route, url);
    return route.abort();
  });
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.getByTestId("home-new-design").click();
  const canvas = page.getByLabel("Drawing", { exact: true });
  const board = page.locator("[data-page]");
  const snapshot = async revision => {
    try {
      await board.and(page.locator(`[data-revision="${revision}"][aria-busy="false"]`)).waitFor();
    } catch (error) {
      console.error("Workspace state:", await board.evaluate(el => ({ ...el.dataset })),
        await page.locator('output[role="status"]').allTextContents(), errors);
      throw error;
    }
    return board.evaluate(el => ({ ...el.dataset }));
  };
  await snapshot(0);
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const png = (color, right = color) => page.evaluate(([color, right]) => {
    const image = document.createElement("canvas");
    image.width = 120;
    image.height = 80;
    const ctx = image.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, image.width / 2, image.height);
    ctx.fillStyle = right;
    ctx.fillRect(image.width / 2, 0, image.width / 2, image.height);
    return image.toDataURL().split(",")[1];
  }, [color, right]);
  const drop = (files) => canvas.evaluate((element, files) => {
    const dataTransfer = new DataTransfer();
    for (const { name, bytes, type } of files)
      dataTransfer.items.add(new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], name, { type }));
    const { left, top } = element.getBoundingClientRect();
    const clientX = Math.round(left + element.clientWidth / 2);
    const clientY = Math.round(top + element.clientHeight / 2);
    const ratio = devicePixelRatio;
    const expected = new DOMPoint((clientX - left) * ratio, (clientY - top) * ratio)
      .matrixTransform(element.getContext("2d").getTransform().inverse());
    const accepted = !element.dispatchEvent(new DragEvent("drop", {
      clientX, clientY, dataTransfer, bubbles: true, composed: true, cancelable: true,
    }));
    return { accepted, expected: [expected.x, expected.y] };
  }, files);
  const image = { name: "Probe.png", bytes: await png("#7b53db"), type: "image/png" };
  if (mode === "--replace-image") await verifyReplacement();
  else if (mode === "--crop-image") await verifyCrop();
  else if (mode === "--insert-icon") await verifyIcon();
  else if (mode === "--insert-photo") await verifyPhoto();
  else if (mode === "--pages") await verifyPages();
  else if (mode === "--boolean") await verifyBoolean();
  else if (mode === "--strokes") await verifyStrokes();
  else if (mode === "--effect-dependencies") await verifyEffect("drop-shadow", true);
  else if (mode === "--layered-linear-style") await verifyLayeredGradient("linear");
  else if (mode === "--layered-radial-style") await verifyLayeredGradient("radial");
  else if (["--fill-style", "--layered-style", "--stroke-style", "--gradient-style", "--radial-style",
    "--angular-style", "--rotated-angular-style", "--diamond-style", "--skewed-diamond-style"].includes(mode))
    await verifyFillStyle();
  else if (mode === "--bound-foreground-blur") await verifyEffect("foreground-blur");
  else if (mode === "--bound-background-blur") await verifyEffect("background-blur");
  else if (mode === "--bound-progressive-background-blur") await verifyEffect("progressive-background-blur");
  else if (mode === "--bound-progressive-foreground-blur") await verifyEffect("progressive-foreground-blur");
  else if (["--effect-style", "--shadow-radius", "--scaled-shadow-radius", "--shadow-offsets", "--shadow-spread",
    "--shadow-color", "--bound-effect-style"].includes(mode))
    await verifyEffect("drop-shadow");
  else if (["--drop-shadow", "--inner-shadow", "--foreground-blur", "--background-blur",
    "--progressive-background-blur", "--progressive-foreground-blur", "--glass", "--noise", "--texture"].includes(mode))
    await verifyEffect(mode.slice(2));
  else if (mode === "--shapes") await verifyShapes();
  else if (mode === "--groups") await verifyGroups();
  else if (mode === "--vectors") {
    await verifyVectors();
    await verifyVectors("Bound");
    await verifyVectors("Rotated");
    await verifyVectors("Leading");
  }
  else await verifyTransfer();

  async function verifyVectors(variant = "") {
    const boundText = variant === "Bound", rotated = variant === "Rotated", leading = variant === "Leading";
    const title = (variant ? variant + " " : "") + "Vectors.fig";
    const tab = title => page.locator("#workspace-tabs").getByRole("button", { name: new RegExp("^" + title.replace(".", "\\.")) });
    const input = resolve(".parity/vectors.fig");
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { createEditor } from "@open-pencil/core";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }];
      if (!${leading}) graph.createNode("FRAME", page.id, { name: "Leading frame", x: -180, width: 140, height: 170 });
      const host = graph.createNode("FRAME", page.id, {
        name: ${rotated} ? "Empty frame" : "Mixed frame", x: 210, width: 240, height: 186,
        fills: ${rotated || leading} ? fill(0.86, 0.9, 0.93) : fill(1, 1, 1), clipsContent: true,
      });
      if (!${rotated}) {
        if (!${leading})
          graph.createNode("RECTANGLE", host.id, { name: "Backdrop", width: 240, height: 186, fills: fill(0.86, 0.9, 0.93) });
        const inset = graph.createNode("FRAME", host.id, { name: "Inset", x: 190, y: 124,
          width: 36, height: 42, fills: [], clipsContent: false });
        graph.createNode("RECTANGLE", inset.id, { name: "Inset tile", width: 15, height: 15,
          ...(${leading} ? { fills: fill(0, 0, 1) } : {}) });
      }
      if (${boundText}) {
        const component = graph.createNode("COMPONENT", page.id, {
          name: "Label component", x: -180, y: 210, width: 80, height: 22, fills: [],
        });
        const label = graph.createNode("TEXT", component.id, {
          name: "Bound caption", text: "Caption", width: 80, height: 22, fontSize: 14, textAutoResize: "NONE",
        });
        const editor = createEditor({ graph });
        if (!editor.exposeComponentProperty(label.id, "TEXT", "Caption")) throw Error("Missing text binding");
        const instance = graph.createInstance(component.id, host.id);
        graph.updateNode(instance.id, { x: 10, y: 140 });
        editor.flushComponentSync();
        editor.dispose();
      }
      const zero = { x: 0, y: 0 };
      const width = ${rotated} ? 140 : 100;
      graph.createNode("VECTOR", page.id, { name: "Coral vector", x: 18, y: 38, width, height: 70, rotation: ${rotated} ? 90 : 0,
        fills: fill(1, 0.25, 0.25), vectorNetwork: {
          vertices: [{ x: width / 2, y: 0 }, { x: width, y: 70 }, { x: 0, y: 70 }],
          segments: [0, 1, 2].map(start => ({ start, end: (start + 1) % 3, tangentStart: zero, tangentEnd: zero })),
          regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2]] }],
        } });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    `, input], { cwd: source, stdio: "inherit" });
    await drop([{ name: title, bytes: await readFile(input, "base64") }]);
    await tab(title).waitFor();
    const initial = (await snapshot(0)).children;
    const ids = initial.split(",");
    const frame = ids[leading ? 0 : 1], sourceVector = ids.at(-1);
    const caption = board.locator(`button[data-parent="${frame}"]`).filter({ hasText: "Bound caption" });
    if (boundText) await expect(caption).toBeVisible();
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    const select = async id => {
      await layer(id).click();
      await expect(board).toHaveAttribute("data-selection", id);
    };
    const clear = async () => {
      await canvas.press("Escape");
      await expect(board).toHaveAttribute("data-selection", "");
    };
    const clickAt = async (point, button = "left") => {
      const { x, y } = await canvas.evaluate((element, [x, y]) => {
        const box = element.getBoundingClientRect();
        const point = new DOMPoint(x, y).matrixTransform(element.getContext("2d").getTransform());
        return { x: box.x + point.x * box.width / element.width, y: box.y + point.y * box.height / element.height };
      }, point);
      await page.mouse.click(x, y, { button });
    };
    const pixels = points => canvas.evaluate((element, points) => {
      const ctx = element.getContext("2d");
      return points.map(([x, y]) => {
        const point = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
      });
    }, points);
    const checkFrameHit = async () => {
      const tile = [405, 129];
      await expect.poll(() => pixels([tile])).toEqual([[0, 0, 255, 255]]);
      await clear();
      await clickAt(tile);
      await expect(board).toHaveAttribute("data-selection", frame);
    };
    const checkVector = async (id, parent) => {
      await expect(layer(id)).toHaveAttribute("data-parent", parent);
      const [x, y] = await Promise.all(["X", "Y"].map(name => page.getByLabel(name, { exact: true }).inputValue()));
      const points = (rotated ? [[8, 20], [55, 20]] : [[50, 40], [6, 8]])
        .map(([dx, dy]) => [210 + Number(x) + dx, Number(y) + dy]);
      await expect.poll(() => pixels(points)).toEqual([[255, 64, 64, 255], [219, 230, 237, 255]]);
      await clear();
      await select(id);
      await clear();
      await clickAt(points[0]);
      await expect(board).toHaveAttribute("data-selection", id);
      if (boundText) {
        await clear();
        await clickAt(points[0], "right");
        await expect(board).toHaveAttribute("data-selection", id);
      }
    };
    if (leading) await checkFrameHit();
    await select(sourceVector);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Coral vector");
    await select(frame);
    await canvas.press(mod + "+v");
    const pasted = await snapshot(1);
    assert.ok(pasted.selection && pasted.selection !== sourceVector);
    assert.equal(pasted.children, initial);
    assert.equal(pasted.undo, "Paste");
    if (boundText) await expect(caption).toBeVisible();
    await checkVector(pasted.selection, frame);
    if (leading) {
      await checkFrameHit();
      await select(pasted.selection);
    }
    await canvas.press(mod + "+x");
    assert.equal((await snapshot(2)).undo, "Cut");
    await expect(layer(pasted.selection)).toHaveCount(0);
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(3)).selection, pasted.selection);
    await expect(layer(pasted.selection)).toBeVisible();
    await canvas.press(mod + "+Shift+z");
    await snapshot(4);
    await expect(layer(pasted.selection)).toHaveCount(0);
    await select(frame);
    await canvas.press(mod + "+v");
    const restored = await snapshot(5);
    assert.ok(restored.selection && restored.selection !== pasted.selection);
    await checkVector(restored.selection, frame);
    if (!variant) await page.screenshot({ path: proof, animations: "disabled" });
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "5");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    await drop([{ name: "Reopened " + title, bytes: await readFile(await (await pending).path(), "base64") }]);
    await tab("Reopened " + title).waitFor();
    const reopenedFrame = (await snapshot(0)).children.split(",")[leading ? 0 : 1];
    const reopenedVector = await page.locator(`button[data-parent="${reopenedFrame}"]`)
      .filter({ hasText: "Coral vector" }).getAttribute("data-layer");
    await select(reopenedVector);
    await checkVector(reopenedVector, reopenedFrame);
    assert.deepEqual(errors, []);
    if (boundText) console.log("PASS shipped Chromium vector selection alongside editable bound text");
    if (rotated) console.log("PASS shipped Chromium rotated vector hit outside its unrotated box");
    if (leading) console.log("PASS shipped Chromium leading frame hit over unprojected nested content after vector Paste");
    console.log("PASS shipped Chromium VECTOR Copy/Cut/Paste, mixed frame Layers, canvas selection, Undo/Redo, pixels and FIG reopen");
  }

  async function verifyGroups() {
    const input = resolve(".parity/groups.fig");
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, visible: true, opacity: 1 }];
      graph.createNode("FRAME", page.id, { name: "Leading frame", x: -180, width: 140, height: 170 });
      const host = graph.createNode("FRAME", page.id, {
        name: "Mixed frame", x: 210, width: 238, height: 186, fills: fill(1, 1, 1),
      });
      graph.createNode("RECTANGLE", host.id, { name: "Under group", width: 238, height: 186, fills: fill(0.86, 0.9, 0.93) });
      graph.createNode("TEXT", host.id, { name: "Frame label", x: 8, y: 8, width: 95, height: 20,
        text: "Frame label" });
      const inset = graph.createNode("FRAME", host.id, { name: "Inset", x: 192, y: 124, width: 35, height: 42 });
      graph.createNode("RECTANGLE", inset.id, { name: "Inset tile", width: 15, height: 15 });
      const group = graph.createNode("GROUP", page.id, { name: "Grouped design", x: 18, y: 38, width: 152, height: 76 });
      graph.createNode("RECTANGLE", group.id, { name: "Coral tile", width: 72, height: 76, fills: fill(1, 0.25, 0.25) });
      const nested = graph.createNode("GROUP", group.id, { name: "Finish", x: 98, y: 10, width: 54, height: 54 });
      graph.createNode("ELLIPSE", nested.id, { name: "Blue dot", width: 54, height: 54, fills: fill(0, 0.5, 1) });
      const open = graph.createNode("FRAME", group.id, {
        name: "Clear frame", x: 74, width: 16, height: 76, fills: [], clipsContent: false,
      });
      graph.createNode("RECTANGLE", open.id, {
        name: "Overflow tile", x: 18, y: 55, width: 22, height: 17, fills: fill(0, 0.75, 0),
      });
      const clipped = graph.createNode("FRAME", group.id, {
        name: "Clipped frame", x: 120, y: 65, width: 10, height: 10, fills: [], clipsContent: true,
      });
      graph.createNode("RECTANGLE", clipped.id, {
        name: "Clipped tile", x: 13, width: 15, height: 10, fills: fill(0, 0.75, 0),
      });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    `, input], { cwd: source, stdio: "inherit" });
    await drop([{ name: "Groups.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Groups\.fig/ }).waitFor();
    const initial = await snapshot(0);
    const [leading, frame, original] = initial.children.split(",");
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    await layer(original).click();
    await expect(board).toHaveAttribute("data-selection", original);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Blue dot");
    await canvas.press(mod + "+x");
    assert.equal((await snapshot(1)).children, [leading, frame].join(","));
    assert.equal(await layer(original).count(), 0);
    await layer(frame).click();
    await expect(board).toHaveAttribute("data-selection", frame);
    await canvas.focus();
    await page.keyboard.press(mod + "+v");
    const pasted = await snapshot(2);
    assert.ok(pasted.selection && pasted.selection !== original);
    assert.equal(pasted.children, [leading, frame].join(","));
    assert.equal(pasted.undo, "Paste");
    await expect(layer(pasted.selection)).toHaveAttribute("data-parent", frame);
    await expect(page.locator(`button[data-parent="${frame}"]`).filter({ hasText: "Frame label" })).toBeVisible();
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(3)).selection, frame);
    assert.equal(await layer(pasted.selection).count(), 0);
    await canvas.press(mod + "+Shift+z");
    assert.equal((await snapshot(4)).selection, pasted.selection);
    const [x, y] = await Promise.all(["X", "Y"].map(name => page.getByLabel(name, { exact: true }).inputValue()));
    const points = [[32, 38], [125, 37], [85, 37], [95, 68], [141, 70]].map(([dx, dy]) =>
      [210 + Number(x) + dx, Number(y) + dy]);
    await expect.poll(() => canvas.evaluate((element, points) => {
      const ctx = element.getContext("2d");
      return points.map(([x, y]) => {
        const point = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
      });
    }, points)).toEqual([[255, 64, 64, 255], [0, 128, 255, 255], [219, 230, 237, 255],
      [0, 191, 0, 255], [219, 230, 237, 255]]);
    const clickAt = async coordinates => {
      const { x, y } = await canvas.evaluate((element, [x, y]) => {
        const box = element.getBoundingClientRect();
        const point = new DOMPoint(x, y).matrixTransform(element.getContext("2d").getTransform());
        return { x: box.x + point.x * box.width / element.width, y: box.y + point.y * box.height / element.height };
      }, coordinates);
      await page.mouse.click(x, y);
    };
    await canvas.press("Escape");
    await expect(board).toHaveAttribute("data-selection", "");
    await layer(pasted.selection).click();
    await expect(board).toHaveAttribute("data-selection", pasted.selection);
    await canvas.press("Escape");
    await expect(board).toHaveAttribute("data-selection", "");
    await clickAt(points[1]);
    await expect(board).toHaveAttribute("data-selection", pasted.selection);
    const under = await page.locator(`button[data-parent="${frame}"]`).filter({ hasText: "Under group" }).getAttribute("data-layer");
    for (const [point, selected] of [[points[2], under], [points[3], pasted.selection], [points[4], under]]) {
      await canvas.press("Escape");
      await expect(board).toHaveAttribute("data-selection", "");
      await clickAt(point);
      await expect(board).toHaveAttribute("data-selection", selected);
    }
    await layer(pasted.selection).click();
    await page.screenshot({ path: proof, animations: "disabled" });
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium group Copy/Cut/Paste, mixed frame Layers, canvas selection, Undo/Redo and nested pixels");
  }

  async function verifyShapes() {
    const input = resolve(".parity/shapes.fig");
    const mixed = resolve(".parity/shapes-and-text.fig");
    const shapes = [
      ["RECTANGLE", { name: "Behind arc", x: 32, y: 32, width: 20, height: 20 }, [80, 110, 140]],
      ["ELLIPSE", { name: "Arc", x: 0, y: 0, width: 84, height: 84,
        arcData: { startingAngle: 0, endingAngle: Math.PI * 1.5, innerRadius: 0.5 } }, [230, 35, 65]],
      ["POLYGON", { name: "Heptagon", x: 112, y: 0, width: 84, height: 84, pointCount: 7 }, [25, 145, 90]],
      ["STAR", { name: "Star", x: 224, y: 0, width: 84, height: 84, pointCount: 6, starInnerRadius: 0.375 },
        [120, 64, 205]],
      ["LINE", { name: "Dash", x: 0, y: 120, width: 308, height: 0 }, [40, 100, 220]],
    ];
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      for (const [type, props, [r, g, b]] of JSON.parse(process.argv[2])) {
        const paint = { type: "SOLID", color: { r: r / 255, g: g / 255, b: b / 255, a: 1 },
          opacity: 1, visible: true };
        graph.createNode(type, page.id, { ...props, fills: type === "LINE" ? [] : [paint],
          ...(type === "LINE" && { strokes: [{ ...paint, weight: 8, align: "CENTER", cap: "ROUND",
            join: "BEVEL", dashPattern: [18, 14] }] }) });
      }
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
      const frame = graph.createNode("FRAME", page.id, { name: "Mixed frame", x: 350, y: 0, width: 200, height: 160 });
      graph.createNode("TEXT", frame.id, { name: "Frame label", x: 10, y: 10, width: 90, height: 20,
        text: "Frame label" });
      await Bun.write(process.argv[3], (await figFormat.writeDocument(graph)).data);
    `, input, JSON.stringify(shapes), mixed], { cwd: source, stdio: "inherit" });
    await drop([{ name: "Shapes.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Shapes\.fig/ }).waitFor();
    const initial = await snapshot(0);
    await canvas.press(mod + "+a");
    await expect(board).toHaveAttribute("data-selection", initial.children);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      return item?.types.includes("text/html") && (await (await item.getType("text/html")).text()).includes("figma");
    })).toBe(true);
    await canvas.press(mod + "+x");
    const cut = await snapshot(1);
    assert.equal(cut.children, "");
    assert.equal(cut.undo, "Cut");
    await canvas.press(mod + "+v");
    const pasted = await snapshot(2);
    assert.equal(pasted.selection, pasted.children);
    assert.equal(pasted.children.split(",").length, shapes.length);
    assert.notEqual(pasted.children, initial.children);
    assert.equal(pasted.undo, "Paste");
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(3)).children, "");
    await canvas.press(mod + "+Shift+z");
    assert.equal((await snapshot(4)).selection, pasted.selection);
    const [underlay, first] = pasted.children.split(",");
    await page.locator(`button[data-layer="${first}"]`).click();
    await expect(board).toHaveAttribute("data-selection", first);
    const [x, y] = await Promise.all(["X", "Y"].map(name => page.getByLabel(name, { exact: true }).inputValue()));
    await canvas.press("Escape");
    await expect(board).toHaveAttribute("data-selection", "");
    const samples = [[42, 72], [42, 42], [72, 12], [154, 42], [266, 42], [10, 116], [20, 116]];
    await expect.poll(() => canvas.evaluate((element, { x, y, samples, colors }) => {
      const ctx = element.getContext("2d");
      return samples.map(([dx, dy], index) => {
        const point = new DOMPoint(x + dx, y + dy).matrixTransform(ctx.getTransform());
        const rgb = [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data].slice(0, 3);
        const matches = rgb.every((channel, i) => Math.abs(channel - colors[index][i]) <= 4);
        return matches;
      });
    }, { x: Number(x), y: Number(y), samples,
      colors: [shapes[1][2], shapes[1][2], shapes[1][2], shapes[2][2], shapes[3][2], shapes[4][2], shapes[4][2]],
    })).toEqual([true, false, false, true, true, true, false]);
    const clickShape = async (dx, dy, id) => {
      const screen = await canvas.evaluate((element, [x, y]) => {
        const { x: left, y: top, width, height } = element.getBoundingClientRect();
        const point = new DOMPoint(x, y).matrixTransform(element.getContext("2d").getTransform());
        return { x: left + point.x * width / element.width, y: top + point.y * height / element.height };
      }, [Number(x) + dx, Number(y) + dy]);
      await page.mouse.click(screen.x, screen.y);
      await expect(board).toHaveAttribute("data-selection", id);
    };
    await clickShape(42, 42, underlay);
    await clickShape(42, 72, first);
    await clickShape(10, 113, pasted.children.split(",").at(-1));
    await canvas.press("Escape");
    await expect(board).toHaveAttribute("data-selection", "");
    await page.screenshot({ path: proof, animations: "disabled" });
    await drop([{ name: "Mixed.fig", bytes: await readFile(mixed, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Mixed\.fig/ }).waitFor();
    const mixedState = await snapshot(0);
    const mixedIds = mixedState.children.split(",");
    const frame = mixedIds.at(-1);
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    await layer(mixedIds[1]).click();
    await expect(board).toHaveAttribute("data-selection", mixedIds[1]);
    await page.evaluate(() => navigator.clipboard.writeText("Awaiting Arc copy"));
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Arc");
    await layer(frame).click();
    await expect(board).toHaveAttribute("data-selection", frame);
    await canvas.press(mod + "+v");
    const nested = await snapshot(1);
    await expect(layer(nested.selection)).toHaveAttribute("data-parent", frame);
    await expect(page.locator(`button[data-parent="${frame}"]`).filter({ hasText: "Frame label" })).toBeVisible();
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium keeps text and pasted shape exposed in a non-leading plain frame");
    console.log("PASS shipped Chromium shape Copy/Cut/Paste, Undo/Redo, painted shape picks, ring-hole click-through, and sampled pixels");
  }

  async function verifyStrokes() {
    const input = resolve(".parity/strokes.fig");
    const image = await png("#1ba67c", "#e9a834");
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { SceneGraph } from "@open-pencil/scene-graph";
      import { computeImageHash } from "@open-pencil/scene-graph/images";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const black = { r: 0, g: 0, b: 0, a: 1 };
      const white = { r: 1, g: 1, b: 1, a: 1 };
      const geometry = { color: black, visible: true, opacity: 1, weight: 18, align: "INSIDE" };
      graph.createNode("FRAME", page.id, {
        name: "Host", x: 360, y: 0, width: 400, height: 230,
        fills: [{ type: "SOLID", color: white, visible: true, opacity: 1 }],
      });
      const frame = graph.createNode("FRAME", page.id, {
        name: "Painted strokes", x: 0, y: 25, width: 330, height: 165, fills: [], clipsContent: true,
      });
      graph.createNode("RECTANGLE", frame.id, {
        name: "Gradient stroke", x: 10, y: 20, width: 144, height: 120, fills: [],
        strokes: [{ ...geometry, type: "GRADIENT_LINEAR",
          gradientStops: [{ position: 0, color: { ...black, r: 1 } }, { position: 1, color: { ...black, b: 1 } }],
          gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        }],
      });
      const bytes = Uint8Array.from(Buffer.from(process.argv[2], "base64"));
      const imageHash = computeImageHash(bytes);
      graph.images.set(imageHash, bytes);
      graph.createNode("RECTANGLE", frame.id, {
        name: "Image stroke", x: 174, y: 20, width: 144, height: 120, fills: [],
        strokes: [{ ...geometry, type: "IMAGE", imageHash, imageScaleMode: "CROP",
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        }],
      });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    `, input, image], { cwd: source, stdio: "inherit" });
    await drop([{ name: "Strokes.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Strokes\.fig/ }).waitFor();
    const initial = await snapshot(0);
    const [host, original] = initial.children.split(",");
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    await layer(original).click();
    await expect(board).toHaveAttribute("data-selection", original);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Painted strokes");
    await layer(host).click();
    await expect(board).toHaveAttribute("data-selection", host);
    await canvas.press(mod + "+v");
    const pasted = await snapshot(1);
    assert.ok(pasted.selection && pasted.selection !== original);
    assert.equal(pasted.children, initial.children);
    assert.equal(pasted.undo, "Paste");
    await expect(layer(pasted.selection)).toHaveAttribute("data-parent", host);
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(2)).selection, host);
    assert.equal(await layer(pasted.selection).count(), 0);
    await canvas.press(mod + "+Shift+z");
    assert.equal((await snapshot(3)).selection, pasted.selection);
    const [x, y] = await Promise.all(["X", "Y"].map(name => page.getByLabel(name, { exact: true }).inputValue()));
    await expect.poll(() => canvas.evaluate((element, [x, y]) => {
      const ctx = element.getContext("2d");
      const pixels = [[26, 29], [138, 29], [198, 29], [292, 29], [224, 70]].map(([dx, dy]) => {
        const point = new DOMPoint(x + dx, y + dy).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
      });
      return pixels.map(([r, g, b, a], i) => a === 255 && [
        r > 180 && g < 80 && b < 80,
        r < 80 && g < 80 && b > 180,
        r < 70 && g > 140 && b > 80 && b < 160,
        r > 200 && g > 140 && b < 90,
        r === 255 && g === 255 && b === 255,
      ][i]);
    }, [360 + Number(x), Number(y)])).toEqual([true, true, true, true, true]);
    await page.screenshot({ path: proof, animations: "disabled" });
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium gradient and image stroke Copy/Paste, Undo/Redo and sampled stroke pixels");
  }

  async function verifyEffect(kind, refuseDependencies = false) {
    const styled = mode === "--effect-style" || mode === "--bound-effect-style";
    const scale = mode === "--scaled-shadow-radius" ? 4 : 1;
    const bound = mode === "--shadow-radius" || scale !== 1 || mode === `--bound-${kind}`;
    const offsets = mode === "--shadow-offsets";
    const spread = mode === "--shadow-spread";
    const color = mode === "--shadow-color" || mode === "--bound-effect-style";
    const inner = kind === "inner-shadow";
    const progressive = kind.startsWith("progressive-");
    const blur = kind.endsWith("foreground-blur");
    const background = kind.endsWith("background-blur");
    const initialRadius = progressive ? 26 : blur || background ? 16 : 4 / scale;
    const editedRadius = blur || background ? 40 : 32 / scale;
    const radiusName = blur || background ? "Blur radius" : "Shadow radius";
    const glass = kind === "glass";
    const noise = kind === "noise";
    const texture = kind === "texture";
    const backdrop = glass || background || progressive;
    const inFrame = backdrop || noise || texture;
    const name = `${kind}.fig`;
    const layerName = texture ? "Texture rectangle" : noise ? "Noise rectangle" : glass ? "Glass rectangle" :
      blur || backdrop ? "Blurred rectangle" : "Shadowed rectangle";
    const input = resolve(`.parity/${name}`);
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { buildFigmaClipboardHTML } from "@open-pencil/core/clipboard";
      import { encodeFigmaClipboard, parseFigmaClipboard } from "@open-pencil/fig/clipboard";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const white = [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, visible: true, opacity: 1 }];
      const host = ${inFrame} ? graph.createNode("FRAME", page.id, {
        name: "Backdrop", width: ${glass ? 256 : 220}, height: ${glass ? 256 : 180},
        ...(${noise || texture} ? { fills: white } : {}),
      }) : page;
      if (${backdrop}) {
        const stripes = ${glass}
          ? Array.from({ length: 16 }, (_, i) => [i * 16, i % 2])
          : [[0, 0], [110, 1]];
        for (const [x, level] of stripes) {
          graph.createNode("RECTANGLE", host.id, {
            x, y: 0, width: ${glass ? 16 : 110}, height: host.height,
            fills: [{ type: "SOLID", color: { r: level, g: level, b: level, a: 1 }, visible: true, opacity: 1 }],
          });
        }
      }
      const subject = graph.createNode("RECTANGLE", host.id, {
        name: "${layerName}", x: ${glass ? 28 : 40}, y: ${glass ? 28 : 40},
        width: ${glass ? 200 : 140}, height: ${glass ? 200 : 100},
        fills: ${glass} ? [] : ${noise} ? white : [{ type: "SOLID", color: { r: ${backdrop ? 1 : 0}, g: ${backdrop ? 1 : 0.5}, b: 1, a: 1 },
          visible: true, opacity: ${background ? 0.01 : progressive ? 0.5 : 1} }],
        effects: [{ type: "${kind.replace("progressive-", "").toUpperCase().replace("-", "_")}",
          color: ${noise} ? { r: 0, g: 0, b: 0, a: 1 } : { r: 0.875, g: 0.125, b: 0.25, a: 1 },
          offset: { x: ${inner || blur || inFrame ? 0 : 24}, y: ${blur || inFrame ? 0 : 20} },
          radius: ${glass || noise ? 0 : texture ? 8 : blur || background ? initialRadius : 4},
          spread: 0, visible: true, blendMode: "NORMAL",
          showShadowBehindNode: false,
          ...(${glass} ? { glass: { refraction: 1, depth: 40, lightAngle: 0, lightIntensity: 0, dispersion: 0 } } : {}),
          ...(${noise} ? { noise: { noiseType: "MONOTONE", noiseSize: { x: 1, y: 1 }, density: 1, seed: 23 } } : {}),
          ...(${texture} ? { texture: { noiseSize: { x: 5, y: 7 }, clipToShape: false, seed: 23 } } : {}),
          ...(${progressive} ? { progressive: { startRadius: 0, startOffset: { x: 0.5, y: 0.25 },
            endOffset: { x: 0.5, y: 0.75 } } } : {}) }],
      });
      if (${bound}) {
        const radius = graph.createVariable("${radiusName}", "FLOAT", graph.createCollection("Elevation").id, ${initialRadius});
        graph.bindVariable(subject.id, "effects/0/radius", radius.id);
        if (${scale} !== 1) graph.updateNode(subject.id, {
          variableBindingScales: { "effects/0/radius": ${scale} },
          effects: [{ ...subject.effects[0], radius: 4 }],
        });
      }
      if (${offsets}) {
        const position = graph.createCollection("Position");
        const x = graph.createVariable("Shadow X", "FLOAT", position.id, 24);
        const y = graph.createVariable("Shadow Y", "FLOAT", position.id, 20);
        graph.bindVariable(subject.id, "effects/0/offsetX", x.id);
        graph.bindVariable(subject.id, "effects/0/offsetY", y.id);
      }
      let effectOwner = subject;
      if (${styled}) {
        effectOwner = graph.createNode("RECTANGLE", page.id, {
          name: "Shared shadow", sharedStyleType: "EFFECT", internalOnly: true, effects: subject.effects,
        });
        effectOwner.source.id = "1:500";
        graph.updateNode(subject.id, { effectStyleId: effectOwner.source.id });
      }
      if (${color}) {
        const theme = graph.createCollection("Elevation");
        const ink = graph.createVariable("Shadow color", "COLOR", theme.id, subject.effects[0].color);
        const x = graph.createVariable("Shadow X", "FLOAT", theme.id, 24);
        graph.bindVariable(effectOwner.id, "effects/0/color", ink.id);
        graph.bindVariable(effectOwner.id, "effects/0/offsetX", x.id);
      }
      if (${spread}) {
        const extent = graph.createVariable("Shadow spread", "FLOAT", graph.createCollection("Elevation").id, 4);
        graph.updateNode(subject.id, {
          boundVariables: { "effects/0/spread": extent.id },
          variableBindingScales: { "effects/0/spread": -2 },
          effects: [{ ...subject.effects[0], spread: -8 }],
        });
      }
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
      if (${refuseDependencies}) {
        const { nodes, blobs } = await parseFigmaClipboard(await buildFigmaClipboardHTML(graph.getChildren(host.id), graph));
        const plain = nodes.find(node => node.name === "${layerName}");
        const linked = { ...plain, name: "Linked shadow", guid: { sessionID: 7, localID: 77 },
          styleIdForEffect: { assetRef: { key: "unavailable-shadow" } } };
        await Bun.write(process.argv[2], encodeFigmaClipboard([...nodes, linked], blobs, 40));
      }
    `, input, input + ".html"], { cwd: source, stdio: "inherit" });
    await drop([{ name, bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: new RegExp(`^${kind}\\.fig`, "i") }).waitFor();
    if (inFrame) await expect(page.locator("button[data-layer]").filter({ hasText: "Backdrop" })).toHaveCount(1);
    const initial = await snapshot(0);
    const frame = inFrame ? initial.children : null;
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    const original = inFrame
      ? await page.locator("button[data-layer]").filter({ hasText: layerName }).getAttribute("data-layer")
      : initial.children;
    const grainPixels = () => canvas.evaluate((element, texture) => {
      const ctx = element.getContext("2d");
      const origin = new DOMPoint(68, texture ? 31 : 66).matrixTransform(ctx.getTransform());
      const width = texture ? 100 : 64;
      const data = ctx.getImageData(Math.round(origin.x), Math.round(origin.y), width, texture ? 18 : 48).data;
      const edge = new DOMPoint(68, 40).matrixTransform(ctx.getTransform()).y - Math.round(origin.y);
      return { red: Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]), width, edge };
    }, texture);
    let originalGrain;
    if (noise) await expect.poll(async () => {
      ({ red: originalGrain } = await grainPixels());
      const average = originalGrain.reduce((sum, value) => sum + value, 0) / originalGrain.length;
      return average > 90 && average < 165 && new Set(originalGrain).size > 8;
    }).toBe(true);
    if (texture) await expect.poll(async () => {
      const { red, width, edge } = await grainPixels();
      originalGrain = red;
      const spill = red.filter((value, index) => value < 128 && Math.floor(index / width) < edge - 1).length;
      const missing = red.filter((value, index) => value > 128 && Math.floor(index / width) > edge + 1).length;
      return spill > 8 && missing > 8;
    }).toBe(true);
    const verifyBareGrain = () => expect.poll(async () =>
      (await grainPixels()).red.every(red => red === 255)).toBe(true);
    const verifyGrain = () => expect.poll(async () => {
      const { red } = await grainPixels();
      return red.every((value, index) => value === originalGrain[index]);
    }).toBe(true);
    await layer(original).click();
    await expect(board).toHaveAttribute("data-selection", original);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(layerName);
    await canvas.press(mod + "+x");
    const cut = await snapshot(1);
    assert.deepEqual([cut.children, cut.undo], [frame ?? "", "Cut"]);
    await expect(layer(original)).toHaveCount(0);
    // Pinned Core's 1× frame exports (0209 Steps 49–51). The ramp runs from y = 65 to 115.
    const samples = {
      "background-blur": {
        points: [[106, 90], [114, 90], [106, 30], [114, 30], [65, 90], [155, 90]],
        bare: [0, 255, 0, 255, 0, 255],
        initial: [81, 191, 0, 255, 3, 255],
        edited: [109, 155, 0, 255, 3, 255],
      },
      "progressive-background-blur": {
        points: [[106, 65], [114, 65], [106, 115], [114, 115], [106, 30], [114, 30]],
        bare: [0, 255, 0, 255, 0, 255],
        initial: [3, 255, 94, 173, 0, 255],
        edited: [3, 255, 104, 161, 0, 255],
      },
      "progressive-foreground-blur": {
        // Across the layer's left edge, then the black/white boundary under and above it.
        points: [[30, 65], [50, 65], [30, 115], [50, 115], [106, 115], [114, 115], [106, 30], [114, 30]],
        bare: [0, 0, 0, 0, 0, 255, 0, 255],
        initial: [0, 128, 21, 109, 127, 255, 0, 255],
        edited: [0, 128, 30, 92, 119, 255, 0, 255],
      },
    }[kind];
    const backdropPixels = () => canvas.evaluate((element, points) => {
      const ctx = element.getContext("2d");
      return points.map(([x, y]) => {
        const point = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data[0];
      });
    }, samples.points);
    const glassPixels = () => canvas.evaluate(element => {
      const ctx = element.getContext("2d");
      const origin = new DOMPoint(24, 128).matrixTransform(ctx.getTransform());
      const data = ctx.getImageData(Math.round(origin.x), Math.round(origin.y), 77, 1).data;
      return Array.from({ length: 77 }, (_, i) => data[i * 4]);
    });
    const glassReference = glass ? JSON.parse((await readFile(
      resolve(source, "packages/core/tests/canvas/glass.test.ts"), "utf8")).match(/refraction: (\[[\d,\s]+\])/)[1]) : null;
    const bareStripes = glass ? glassReference.map((_, i) => Math.floor((24 + i) / 16) % 2 * 255) : null;
    const verifyGlass = () => expect.poll(async () => {
      const red = await glassPixels();
      const diffs = red.map((value, i) => Math.abs(value - glassReference[i]));
      return [Math.max(...diffs) <= 6, Math.sqrt(diffs.reduce((sum, diff) => sum + diff ** 2, 0) / diffs.length) <= 2];
    }).toEqual([true, true]);
    if (inFrame) {
      if (glass) await expect.poll(glassPixels).toEqual(bareStripes);
      else if (noise || texture) await verifyBareGrain();
      else await expect.poll(backdropPixels).toEqual(samples.bare);
      await layer(frame).click();
      await expect(board).toHaveAttribute("data-selection", frame);
    }
    await canvas.press(mod + (inFrame ? "+Shift+v" : "+v"));
    const pasted = await snapshot(2);
    const replacement = pasted.selection;
    assert.ok(replacement && replacement !== original);
    assert.deepEqual([pasted.children, pasted.undo], [frame ?? replacement, "Paste"]);
    if (inFrame) await expect(layer(replacement)).toHaveAttribute("data-parent", frame);
    if (glass || noise || texture) {
      await canvas.press("Escape");
      await expect(board).toHaveAttribute("data-selection", "");
      if (noise || texture) await verifyGrain();
      else await verifyGlass();
    }
    if (samples) await expect.poll(backdropPixels).toEqual(samples.initial);
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(3)).children, frame ?? "");
    await expect(layer(replacement)).toHaveCount(0);
    if (glass) await expect.poll(glassPixels).toEqual(bareStripes);
    if (noise || texture) await verifyBareGrain();
    if (samples) await expect.poll(backdropPixels).toEqual(samples.bare);
    await canvas.press(mod + "+Shift+z");
    assert.equal((await snapshot(4)).selection, replacement);
    const [x, y] = inFrame ? [] : await Promise.all(["X", "Y"].map(name =>
      page.getByLabel(name, { exact: true }).inputValue()));
    await canvas.press("Escape");
    await expect(board).toHaveAttribute("data-selection", "");
    if (glass) await verifyGlass();
    else if (noise || texture) await verifyGrain();
    else if (samples) await expect.poll(backdropPixels).toEqual(samples.initial);
    else await expect.poll(() => canvas.evaluate((element, [x, y, inner, blur]) => {
      const ctx = element.getContext("2d");
      const pixel = (dx, dy) => {
        const point = new DOMPoint(x + dx, y + dy).matrixTransform(ctx.getTransform());
        return ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data;
      };
      if (blur) {
        const tint = dx => {
          const [r, , b, a] = pixel(dx, 50);
          return (b - r) * a / 255;
        };
        const outside = tint(-36), halo = tint(-4), edge = tint(4), center = tint(70);
        return [Math.abs(outside) < 8, halo > 12 && edge > halo + 12, center > edge + 12 && center > 200];
      }
      const [r, g, b] = inner ? pixel(70, 8) : pixel(148, 70);
      const [fr, fg, fb] = pixel(70, 50), [br, bg, bb] = inner ? pixel(70, -8) : pixel(-12, 70);
      return [r > 190 && g < 60 && b < 100, fr < 20 && fg > 100 && fb > 230,
        Math.max(br, bg, bb) - Math.min(br, bg, bb) < 8];
    }, [Number(x), Number(y), inner, blur])).toEqual([true, true, true]);
    if (bound) {
      const halo = () => canvas.evaluate((element, [x, y, blur]) => {
        const ctx = element.getContext("2d");
        const sample = blur ? new DOMPoint(x - 20, y + 50) : new DOMPoint(x + 174, y + 70);
        const point = sample.matrixTransform(ctx.getTransform());
        const [r, g, b, a] = ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data;
        return (blur ? b - r : r - g) * a / 255;
      }, [Number(x), Number(y), blur]);
      if (!samples) await expect.poll(halo).toBeLessThan(8);
      await layer(replacement).click();
      const value = page.locator(".variable-values input[data-variable-id][data-mode-id]:not(.variable-formula)");
      await expect(value).toHaveValue(String(initialRadius));
      await value.fill(String(editedRadius));
      await value.blur();
      await snapshot(5);
      await expect(value).toHaveValue(String(editedRadius));
      if (samples) await expect.poll(backdropPixels).toEqual(samples.edited);
      else await expect.poll(halo).toBeGreaterThan(24);
      await value.scrollIntoViewIfNeeded();
      console.log(`PASS pasted ${radiusName} edits from ${initialRadius} to ${editedRadius} at ${scale}×`);
    }
    const shadowPixels = (points, green = false) => canvas.evaluate((element, [x, y, points, green]) => {
      const ctx = element.getContext("2d");
      return points.map(([dx, dy]) => {
        const point = new DOMPoint(x + dx, y + dy).matrixTransform(ctx.getTransform());
        const [r, g, , a] = ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data;
        return (green ? g - r : r - g) * a / 255 > 120;
      });
    }, [Number(x), Number(y), points, green]);
    if (color) {
      const points = [[152, 70], [176, 70]];
      await expect.poll(() => shadowPixels(points)).toEqual([true, false]);
      await layer(replacement).click();
      const ink = page.getByRole("textbox", { name: /Shadow color/ });
      const horizontal = page.getByRole("spinbutton", { name: /Shadow X/ });
      await ink.fill("#10CC74");
      await ink.blur();
      await snapshot(5);
      await expect(horizontal).toHaveValue("24");
      await expect.poll(() => shadowPixels(points, true)).toEqual([true, false]);
      await horizontal.fill("48");
      await horizontal.blur();
      await snapshot(6);
      await expect(ink).toHaveValue("#10CC74");
      await expect.poll(() => shadowPixels(points, true)).toEqual([true, true]);
      await ink.scrollIntoViewIfNeeded();
      console.log("PASS pasted shadow turns green and keeps its color after editing X from 24 to 48");
    }
    if (spread) {
      // Right edge at 140 + 24 + spread. Distinguish both edits from an unspread shadow.
      const edge = () => shadowPixels([[148, 70], [160, 70], [179, 70], [192, 70]]);
      await expect.poll(edge).toEqual([true, false, false, false]);
      await layer(replacement).click();
      const value = page.getByRole("spinbutton", { name: /Shadow spread/ });
      await expect(value).toHaveValue("4");
      await value.fill("-10");
      await value.blur();
      await snapshot(5);
      await expect(value).toHaveValue("-10");
      await expect.poll(edge).toEqual([true, true, true, false]);
      await value.scrollIntoViewIfNeeded();
      console.log("PASS pasted shadow spread grows from -8 to 20 at -2× after editing 4 to -10");
    }
    if (offsets) {
      // Sample off-center to avoid the selection's size label below the layer.
      const sides = () => shadowPixels([[-12, 50], [152, 50], [32, -10], [32, 110]]);
      await expect.poll(sides).toEqual([false, true, false, true]);
      await layer(replacement).click();
      const horizontal = page.getByRole("spinbutton", { name: /Shadow X/ });
      const vertical = page.getByRole("spinbutton", { name: /Shadow Y/ });
      await expect(horizontal).toHaveValue("24");
      await horizontal.fill("-28");
      await horizontal.blur();
      await snapshot(5);
      await expect(vertical).toHaveValue("20");
      await expect.poll(sides).toEqual([true, false, false, true]);
      await vertical.fill("-24");
      await vertical.blur();
      await snapshot(6);
      await expect(horizontal).toHaveValue("-28");
      await expect(vertical).toHaveValue("-24");
      await expect.poll(sides).toEqual([true, false, true, false]);
      await vertical.scrollIntoViewIfNeeded();
      console.log("PASS pasted shadow moves from lower right to lower left to upper left on separate X and Y edits");
    }
    if (styled) {
      await layer(replacement).click();
      const picker = page.locator('select[data-style-kind="effect"]');
      await expect(picker.locator("option:checked")).toHaveText("Shared shadow");
      const rename = page.locator('div[data-style-kind="effect"] .style-management input');
      await rename.fill("Raised shadow");
      await rename.press("Enter");
      await expect(picker.locator("option:checked")).toHaveText("Raised shadow");
      await picker.scrollIntoViewIfNeeded();
      console.log("PASS pasted shadow remains linked and editable in the Design inspector");
    }
    if (refuseDependencies) {
      const before = await snapshot(4);
      const beforePixels = await canvas.screenshot({ animations: "disabled" });
      assert.equal(await paste(canvas, {
        "text/html": await readFile(input + ".html", "utf8"), "text/plain": "Must not paste this fallback",
      }), true);
      await expect(page.locator("output.error")).toContainText("Unsupported clipboard effect");
      assert.deepEqual(await snapshot(4), before);
      assert.deepEqual(await canvas.screenshot({ animations: "disabled" }), beforePixels);
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(layerName);
      console.log("PASS shipped Chromium refuses mixed effect-style Paste without changing pixels, history or clipboard");
    }
    await page.screenshot({ path: proof, animations: "disabled" });
    assert.deepEqual(errors, []);
    console.log(`PASS shipped Chromium ${kind.replace("-", " ")} Copy/Cut/Paste, Undo/Redo and sampled effect pixels`);
  }

  async function verifyLayeredGradient(kind) {
    const variants = ["Initial", "Edited"];
    const inputs = variants.map(name => resolve(".parity/" + name + ".fig"));
    const fixture = fileURLToPath(new URL("./layered-gradient.mjs", import.meta.url));
    const { points, replays } = JSON.parse(execFileSync(process.env.BUN || "bun", [fixture, kind, ...inputs], {
      encoding: "utf8", env: { ...process.env, NODE_PATH: source + "/node_modules" },
    }));
    const picker = page.locator('select[data-style-kind="fill"] option:checked');
    const colors = () => canvas.evaluate((element, samples) => {
      const ctx = element.getContext("2d");
      return samples.map(([x, y]) => {
        const spot = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(spot.x), Math.round(spot.y), 1, 1).data];
      });
    }, points);
    async function open(name, file) {
      await drop([{ name: name + ".fig", bytes: await readFile(file, "base64") }]);
      await page.locator("#workspace-tabs").getByRole("button", { name: new RegExp("^" + name + "\\.fig") }).waitFor();
      return snapshot(0);
    }
    for (const [index, name] of variants.entries()) {
      const check = phase => expect.poll(async () => {
        const actual = await colors();
        return actual.flatMap((pixel, i) => pixel.flatMap((channel, j) => {
          const expected = replays[index][i][j];
          return Math.abs(channel - expected) <= (j === 3 ? 0 : 1)
            ? [] : [{ point: points[i], channel: j, actual: channel, expected }];
        }));
      }, { message: `${name} composite ${phase}` }).toEqual([]);
      const original = await open(name, inputs[index]);
      await check("on open");
      await canvas.press(mod + "+a");
      await expect(board).toHaveAttribute("data-selection", original.children);
      await canvas.press(mod + "+x");
      assert.equal((await snapshot(1)).children, "");
      await canvas.press(mod + "+Shift+v");
      const pasted = await snapshot(2);
      assert.equal(pasted.selection.split(",").length, 2);
      assert.notEqual(pasted.selection, original.children);
      await canvas.press("Escape");
      await check("after Paste in Place");
      await page.getByTestId("save").click();
      await expect(board).toHaveAttribute("data-saved", "2");
      const pending = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download FIG" }).click();
      const reopened = await open(name + "-reopened", await (await pending).path());
      await check("after FIG reopen");
      const ids = reopened.children.split(",");
      assert.equal(ids.length, 2);
      for (const id of ids) {
        await page.locator(`button[data-layer="${id}"]`).click();
        await expect(board).toHaveAttribute("data-selection", id);
        await expect(picker).toHaveText("Brand");
      }
      if (index === 1) {
        await picker.locator("..").scrollIntoViewIfNeeded();
        await page.screenshot({ path: proof, animations: "disabled" });
      }
    }
    assert.deepEqual(errors, []);
    console.log(`PASS shared layered ${kind} pixels matched Core within 1 RGB level and exact alpha on both cards`,
      "before Cut, after Paste and FIG reopen",
      JSON.stringify(replays));
  }

  async function verifyFillStyle() {
    const stroke = mode === "--stroke-style";
    const layered = mode === "--layered-style";
    const red = [255, 0, 0, 255], blue = [0, 0, 255, 255], white = [255, 255, 255, 255];
    const green = [0, 255, 0, 255];
    // Straddle the starting ray below and above the center before and after a half-turn.
    const seam = [[46, 90], [54, 90], [46, 10], [54, 10]];
    // The axes reach green while the diagonals of a diamond already reach blue.
    const contours = [[50, 50], [76, 50], [50, 76], [76, 76], [23, 76], [76, 23], [23, 23]];
    const gradient = {
      "--gradient-style": {
        type: "GRADIENT_LINEAR",
        transform: { m00: 2, m01: 0, m02: -0.25, m10: 0, m11: 1, m12: 0 },
        points: [[10, 50], [37, 50], [65, 50]],
        ramp: [red, green, blue],
      },
      "--radial-style": {
        type: "GRADIENT_RADIAL",
        transform: { m00: 1, m01: 0, m02: 0.125, m10: 0, m11: 2, m12: -0.25 },
        points: [[37, 37], [62, 37], [91, 37], [37, 50], [37, 65]],
        ramp: [red, green, blue, green, blue],
      },
      "--angular-style": {
        type: "GRADIENT_ANGULAR",
        transform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 },
        points: seam,
        ramp: [red, blue, green, green],
      },
      "--rotated-angular-style": {
        type: "GRADIENT_ANGULAR",
        transform: { m00: 0, m01: -1, m02: 1, m10: 1, m11: 0, m12: 0 },
        points: seam,
        ramp: [green, green, blue, red],
      },
      "--diamond-style": {
        type: "GRADIENT_DIAMOND",
        transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        points: contours,
        ramp: [red, green, green, blue, blue, blue, blue],
      },
      "--skewed-diamond-style": {
        type: "GRADIENT_DIAMOND",
        transform: { m00: 1, m01: 1, m02: -0.5, m10: 0, m11: 1, m12: 0 },
        points: contours,
        ramp: [red, green, blue, blue, green, green, blue],
      },
    }[mode];
    const input = resolve(".parity/brand.fig");
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const fills = [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }];
      if (${layered}) fills.push({ ...fills[0], color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 0.25 });
      const gradient = ${JSON.stringify(gradient)};
      if (gradient) {
        const red = fills[0].color, green = { ...red, r: 0, g: 1 }, blue = { ...red, r: 0, b: 1 };
        fills[0] = {
          ...fills[0], type: gradient.type, gradientStops: [
            { position: 0, color: red },
            ...(gradient.type !== "GRADIENT_LINEAR" ? [{ position: 0.125, color: red }] : []),
            { position: 0.375, color: green },
            { position: 0.625, color: green },
            ...(gradient.type === "GRADIENT_ANGULAR" ? [{ position: 0.875, color: blue }] : []),
            { position: 1, color: blue },
          ],
          gradientTransform: gradient.transform,
        };
      }
      const style = graph.createNode("RECTANGLE", page.id, {
        name: "Brand", sharedStyleType: "FILL", internalOnly: true, fills,
      });
      style.source.id = "1:520";
      const shared = { fills, fillStyleId: style.source.id };
      graph.createNode("RECTANGLE", page.id, { name: "Card", ...shared });
      const peer = ${stroke} ? {
        fills: [{ ...fills[0], color: { r: 1, g: 1, b: 1, a: 1 } }],
        strokes: [{ ...fills[0], weight: 12, align: "INSIDE" }], strokeStyleId: style.source.id,
      } : shared;
      graph.createNode("RECTANGLE", page.id, { name: "Peer", x: 140, ...peer });
      if (!gradient) graph.createVariable("Blue", "COLOR", graph.createCollection("Palette").id, { r: 0, g: 0, b: 1, a: 1 });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    `, input], { cwd: source, stdio: "inherit" });
    await drop([{ name: "Brand.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Brand\.fig/ }).waitFor();
    const initial = await snapshot(0);
    const samples = gradient
      ? [0, 140].flatMap(offset => gradient.points.map(([x, y]) => [x + offset, y]))
      : (stroke ? [50, 141, 151, 152, 190] : [50, 190]).map(x => [x, 50]);
    const colors = () => canvas.evaluate((element, samples) => {
      const ctx = element.getContext("2d");
      return samples.map(([x, y]) => {
        const spot = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(spot.x), Math.round(spot.y), 1, 1).data];
      });
    }, samples);
    const solid = (fill, peer) => stroke ? [fill, peer, peer, white, white] : [fill, peer];
    // The workspace binds paint zero. Core draws the quarter-opacity green paint above it.
    const before = layered ? [191, 64, 0, 255] : red;
    const after = layered ? [0, 64, 191, 255] : blue;
    const original = gradient ? [...gradient.ramp, ...gradient.ramp] : solid(before, before);
    const check = expected => expect.poll(colors).toEqual(expected);
    await check(original);
    await canvas.press(mod + "+a");
    await expect(board).toHaveAttribute("data-selection", initial.children);
    await canvas.press(mod + "+x");
    assert.equal((await snapshot(1)).children, "");
    await canvas.press(mod + "+Shift+v");
    const pasted = await snapshot(2);
    const cards = pasted.selection.split(",");
    assert.equal(cards.length, 2);
    assert.notEqual(pasted.selection, initial.children);
    await canvas.press("Escape");
    await check(original);
    const section = page.locator('div[data-style-kind="fill"]');
    const picker = section.locator("select");
    for (const id of cards.toReversed()) {
      await page.locator(`button[data-layer="${id}"]`).click();
      await expect(board).toHaveAttribute("data-selection", id);
      const kind = stroke && id === cards[1] ? "stroke" : "fill";
      await expect(page.locator(`select[data-style-kind="${kind}"] option:checked`)).toHaveText("Brand");
    }
    if (gradient) {
      const name = section.locator("form.style-management input");
      await name.fill("Spectrum");
      await name.press("Enter");
      await snapshot(3);
      await page.locator(`button[data-layer="${cards[1]}"]`).click();
      const selected = picker.locator("option:checked");
      await expect(selected).toHaveText("Spectrum");
      await canvas.press(mod + "+z");
      await snapshot(4);
      await expect(selected).toHaveText("Brand");
      await canvas.press(mod + "+Shift+z");
      await snapshot(5);
      await expect(selected).toHaveText("Spectrum");
      await check(original);
    } else {
      const binding = page.locator('.variable-bindings select[data-field="fills/0/color"]');
      const variable = await binding.locator("option").filter({ hasText: "Blue" }).getAttribute("value");
      await binding.selectOption(variable);
      await snapshot(3);
      await check(solid(after, before));
      await section.getByRole("button", { name: "Update style" }).click();
      await snapshot(4);
      await check(solid(after, after));
      await canvas.press(mod + "+z");
      await snapshot(5);
      await check(solid(after, before));
      await canvas.press(mod + "+Shift+z");
      await snapshot(6);
      await check(solid(after, after));
    }
    await picker.scrollIntoViewIfNeeded();
    await page.screenshot({ path: proof, animations: "disabled" });
    if (layered) {
      await page.getByTestId("save").click();
      await expect(board).toHaveAttribute("data-saved", "6");
      const pending = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download FIG" }).click();
      await drop([{ name: "Layered.fig", bytes: await readFile(await (await pending).path(), "base64") }]);
      await page.locator("#workspace-tabs").getByRole("button", { name: /^Layered\.fig/ }).waitFor();
      const ids = (await snapshot(0)).children.split(",");
      assert.equal(ids.length, 2);
      await check([after, after]);
      for (const id of ids) {
        await page.locator(`button[data-layer="${id}"]`).click();
        await expect(board).toHaveAttribute("data-selection", id);
        await expect(picker.locator("option:checked")).toHaveText("Brand");
      }
    }
    assert.deepEqual(errors, []);
    console.log("PASS shared paint style pixels, edit and Undo/Redo", mode);
  }

  async function verifyBoolean() {
    const input = resolve(".parity/boolean.fig");
    execFileSync(process.env.BUN || "bun", ["-e", `
      import { figFormat } from "@open-pencil/core/io";
      import { SceneGraph } from "@open-pencil/scene-graph";
      const graph = new SceneGraph();
      const [page] = graph.getPages();
      const fill = (r, g, b) => [{ type: "SOLID", color: { r, g, b, a: 1 }, visible: true, opacity: 1 }];
      graph.createNode("FRAME", page.id, {
        name: "Host", x: 320, y: 0, width: 300, height: 240, fills: fill(0.91, 0.95, 1),
      });
      const mark = graph.createNode("BOOLEAN_OPERATION", page.id, {
        name: "Subtract", booleanOperation: "SUBTRACT", x: 30, y: 40,
        width: 160, height: 160, fills: fill(0.15, 0.30, 0.82),
      });
      graph.createNode("RECTANGLE", mark.id, { name: "Base", width: 160, height: 160, fills: mark.fills });
      graph.createNode("RECTANGLE", mark.id, {
        name: "Cutter", x: 48, y: 48, width: 64, height: 64, fills: mark.fills,
      });
      await Bun.write(process.argv[1], (await figFormat.writeDocument(graph)).data);
    `, input], { cwd: source, stdio: "inherit" });
    await drop([{ name: "Boolean.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Boolean\.fig/ }).waitFor();
    const initial = await snapshot(0);
    const [frame, original] = initial.children.split(",");
    const layer = id => page.locator(`button[data-layer="${id}"]`);
    await layer(original).click();
    await expect(board).toHaveAttribute("data-selection", original);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Subtract");
    await layer(frame).click();
    await expect(board).toHaveAttribute("data-selection", frame);
    await canvas.press(mod + "+v");
    const pasted = await snapshot(1);
    assert.ok(pasted.selection && pasted.selection !== original);
    assert.equal(pasted.children, initial.children);
    assert.equal(pasted.undo, "Paste");
    await expect(layer(pasted.selection)).toHaveAttribute("data-parent", frame);
    await canvas.press(mod + "+z");
    assert.equal((await snapshot(2)).selection, frame);
    assert.equal(await layer(pasted.selection).count(), 0);
    await canvas.press(mod + "+Shift+z");
    assert.equal((await snapshot(3)).selection, pasted.selection);
    await expect(layer(pasted.selection)).toHaveAttribute("data-parent", frame);
    const [x, y] = await Promise.all(["X", "Y"].map(name => page.getByLabel(name, { exact: true }).inputValue()));
    await expect.poll(() => canvas.evaluate((element, [x, y]) => {
      const ctx = element.getContext("2d");
      return [[x + 24, y + 24], [x + 80, y + 80]].map(([x, y]) => {
        const point = new DOMPoint(x, y).matrixTransform(ctx.getTransform());
        return [...ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data];
      });
    }, [320 + Number(x), Number(y)])).toEqual([[38, 77, 209, 255], [232, 242, 255, 255]]);
    await page.screenshot({ path: proof, animations: "disabled" });
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium Boolean Copy/Paste, frame placement, Undo/Redo and cutout pixels");
  }

  async function verifyPages() {
    const input = resolve(".parity/pages.fig");
    const reference = await readFile("tools/transfer/pages.mjs", "utf8");
    const runCore = (...args) => execFileSync(process.env.BUN || "bun", ["-e", reference, input, ...args],
      { cwd: source, stdio: "inherit" });
    runCore();
    await drop([{ name: "Pages.fig", bytes: await readFile(input, "base64") }]);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Pages\.fig/ }).waitFor();
    const original = await snapshot(0);
    assert.equal(original.children.split(",").length, 2);
    await canvas.press(mod + "+a");
    await expect(board).toHaveAttribute("data-selection", original.children);
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Blue");
    const pages = ["Near", "Far", "Center", "Offset", "Inset"];
    let extra = 0;
    for (const [index, name] of pages.entries()) {
      const revision = index * 3 + extra;
      await canvas.press("PageDown");
      await expect(page.locator("#page")).toHaveText(name);
      const inFrame = index >= 2;
      if (inFrame) {
        await canvas.press(mod + "+a");
        await expect(board).toHaveAttribute("data-selection", await board.getAttribute("data-children"));
      }
      const before = await snapshot(revision);
      assert.equal(before.selection, inFrame ? before.children : "");
      assert.equal(before.dirty, String(revision > 0));
      await canvas.press(mod + "+v");
      const pasted = await snapshot(revision + 1);
      assert.equal(pasted.page, before.page);
      assert.equal(pasted.undo, "Paste");
      assert.equal(pasted.dirty, "true");
      assert.equal(pasted.selection.split(",").length, 2);
      assert.equal(pasted.children, inFrame ? before.children : before.children + "," + pasted.selection, name);
      await canvas.press(mod + "+z");
      const undone = await snapshot(revision + 2);
      for (const field of ["page", "children", "selection", "dirty", "undo"])
        assert.equal(undone[field], before[field], name + " Undo " + field);
      assert.equal(undone.redo, "Paste");
      await canvas.press(mod + "+Shift+z");
      const restored = await snapshot(revision + 3);
      for (const field of ["page", "children", "selection", "dirty", "undo", "redo"])
        assert.equal(restored[field], pasted[field], name + " Redo " + field);
      if (name === "Far") {
        await page.screenshot({ path: proof.replace(/\.png$/, "-ordinary.png"), animations: "disabled" });
        await canvas.press(mod + "+Shift+v");
        const inPlace = await snapshot(revision + 4);
        const ids = inPlace.selection.split(",");
        assert.equal(ids.length, 2);
        assert.ok(ids.every(id => id && !restored.children.split(",").includes(id)));
        function checkInPlace(state) {
          assert.equal(state.children, restored.children + "," + inPlace.selection);
          assert.equal(state.selection, inPlace.selection);
          assert.equal(state.undo, "Paste");
        }
        checkInPlace(inPlace);
        await canvas.press(mod + "+z");
        const undone = await snapshot(revision + 5);
        assert.equal(undone.children, restored.children);
        assert.equal(undone.selection, restored.selection);
        assert.equal(undone.redo, "Paste");
        await canvas.press(mod + "+Shift+z");
        checkInPlace(await snapshot(revision + 6));
        await canvas.press("Shift+2");
        await snapshot(revision + 6);
        await page.screenshot({ path: proof, animations: "disabled" });
        await page.locator(`button[data-layer="${ids[0]}"]`).click();
        await expect(board).toHaveAttribute("data-selection", ids[0]);
        await expect(page.getByLabel("X", { exact: true })).toHaveValue("12");
        await expect(page.getByLabel("Y", { exact: true })).toHaveValue("30");
        extra = 3;
        console.log("PASS offscreen Paste in Place shortcut, coordinates, Undo and stable Redo IDs");
      }
      if (name === "Offset") {
        await page.evaluate(() => navigator.clipboard.writeText("Awaiting frame copy"));
        await canvas.press(mod + "+c");
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Blue");
      }
    }
    const revision = pages.length * 3 + extra;
    await canvas.press("PageDown");
    await expect(page.locator("#page")).toHaveText("Repeat");
    const initial = await snapshot(revision);
    const [, right] = initial.children.split(",");
    const tile = page.locator("button[data-layer]").filter({ hasText: /^Tile$/ });
    await tile.click();
    await expect(board).toHaveAttribute("data-selection", await tile.getAttribute("data-layer"));
    await canvas.press(mod + "+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Tile");
    await page.locator(`button[data-layer="${right}"]`).click();
    await expect(board).toHaveAttribute("data-selection", right);
    const copies = page.locator(`button[data-parent="${right}"]`).filter({ hasText: /^Tile$/ });
    async function checkRepeat(state, ...ids) {
      assert.equal(state.page, initial.page);
      assert.equal(state.children, initial.children);
      assert.equal(state.selection, ids.at(-1) ?? right);
      assert.equal(state.undo, ids.length ? "Paste" : initial.undo);
      assert.deepEqual(await copies.evaluateAll(rows => rows.map(row => row.dataset.layer)), ids);
      if (ids.length) {
        await expect(page.getByLabel("X", { exact: true })).toHaveValue("40");
        await expect(page.getByLabel("Y", { exact: true })).toHaveValue("100");
      }
    }
    await canvas.press(mod + "+v");
    const first = await snapshot(revision + 1);
    await checkRepeat(first, first.selection);
    await canvas.press(mod + "+v");
    const second = await snapshot(revision + 2);
    assert.notEqual(first.selection, second.selection);
    await checkRepeat(second, first.selection, second.selection);
    await canvas.press(mod + "+z");
    const undone = await snapshot(revision + 3);
    assert.equal(undone.redo, "Paste");
    await checkRepeat(undone, first.selection);
    await canvas.press(mod + "+z");
    const bothUndone = await snapshot(revision + 4);
    assert.equal(bothUndone.redo, "Paste");
    await checkRepeat(bothUndone);
    await canvas.press(mod + "+Shift+z");
    await checkRepeat(await snapshot(revision + 5), first.selection);
    await canvas.press(mod + "+Shift+z");
    await checkRepeat(await snapshot(revision + 6), first.selection, second.selection);
    let settled = revision + 6;
    for (const name of ["Source Present", "Source Deleted"]) {
      const deleted = name === "Source Deleted";
      await canvas.press("PageDown");
      await expect(page.locator("#page")).toHaveText(name);
      const initial = await snapshot(settled);
      const [backdrop, frame] = initial.children.split(",");
      const stamp = page.locator("button[data-layer]").filter({ hasText: /^Stamp$/ });
      const original = await stamp.getAttribute("data-layer");
      await stamp.click();
      await expect(board).toHaveAttribute("data-selection", original);
      await page.evaluate(() => navigator.clipboard.writeText("Awaiting Stamp copy"));
      await canvas.press(mod + "+c");
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Stamp");
      await canvas.press("Escape");
      await expect(board).toHaveAttribute("data-selection", "");
      if (deleted) {
        const html = await page.evaluate(async () => {
          const [item] = await navigator.clipboard.read();
          return (await item.getType("text/html")).text();
        });
        await page.locator(`button[data-layer="${frame}"]`).click();
        await expect(board).toHaveAttribute("data-selection", frame);
        await canvas.press(mod + "+x");
        const removal = await snapshot(++settled);
        assert.equal(removal.children, backdrop);
        assert.equal(removal.selection, "");
        assert.equal(removal.undo, "Cut");
        await page.evaluate(html => navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob(["Stamp"], { type: "text/plain" }),
        })]), html);
      }
      const before = await snapshot(settled);
      const parent = deleted ? initial.page : frame;
      await canvas.press(mod + "+v");
      const pasted = await snapshot(++settled);
      if (!deleted) await page.screenshot({ path: proof.replace(/\.png$/, "-source-frame.png"), animations: "disabled" });
      async function checkStamp(state) {
        assert.equal(state.page, initial.page);
        assert.ok(pasted.selection && pasted.selection !== original);
        assert.equal(state.selection, pasted.selection);
        assert.equal(state.children, deleted ? backdrop + "," + pasted.selection : initial.children, name);
        assert.equal(state.undo, "Paste");
        const ids = deleted ? [pasted.selection] : [original, pasted.selection];
        assert.deepEqual(await stamp.evaluateAll(rows => rows.map(row => row.dataset.layer)), ids);
        await expect(page.locator(`button[data-layer="${pasted.selection}"]`)).toHaveAttribute("data-parent", parent);
        await expect(page.getByLabel("X", { exact: true })).toHaveValue(deleted ? "165" : "45");
        await expect(page.getByLabel("Y", { exact: true })).toHaveValue(deleted ? "145" : "65");
      }
      await checkStamp(pasted);
      await canvas.press(mod + "+z");
      const undone = await snapshot(++settled);
      assert.equal(undone.selection, "");
      assert.equal(undone.children, before.children);
      assert.equal(undone.undo, before.undo);
      assert.equal(undone.redo, "Paste");
      await expect(stamp).toHaveCount(deleted ? 0 : 1);
      await canvas.press(mod + "+Shift+z");
      await checkStamp(await snapshot(++settled));
    }
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", String(settled));
    await expect(board).toHaveAttribute("data-dirty", "false");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    runCore(await (await pending).path());
    assert.deepEqual(errors, []);
    console.log("PASS cross-page, repeated and cleared-selection Paste, placement, Undo, Redo and saved FIG");
  }

  async function verifyPhoto() {
    stockBytes = Buffer.from(await png("#7b53db", "#18be65"), "base64");
    const insert = page.getByRole("button", { name: "Insert photo", exact: true });
    const picker = page.locator("#photo-picker");
    const service = picker.getByLabel("Service", { exact: true });
    const key = picker.getByLabel("API key", { exact: true });
    const search = picker.getByLabel("Search photos", { exact: true });
    const status = picker.getByRole("status");
    const reef = picker.getByRole("button", { name: "Reef — Ada" });
    const forest = picker.getByRole("button", { name: "Forest — Lin" });
    const x = page.getByLabel("X", { exact: true });
    const y = page.getByLabel("Y", { exact: true });
    await page.getByTestId("insert").click();
    const initial = await snapshot(1);
    await insert.click();
    await expect(status).toHaveText("Enter an API key to search this service.");
    await expect(key).toBeFocused();
    await expect(key).toHaveAttribute("type", "password");
    assert.equal(photoRequests.length, 0);
    await key.fill(photoKeys.unsplash);
    await expect(reef).toBeVisible();
    await search.fill("nothing");
    await expect(status).toHaveText("No photos found.");
    await search.fill("offline");
    await expect(status).toHaveText("Photos could not be loaded.");
    await search.fill("reef");
    for (const name of ["Backspace", "ArrowLeft", "ArrowUp", "Delete"]) await search.press(name);
    assert.deepEqual(await snapshot(1), initial, "Search field keys must not edit the selected layer");
    await search.press("Escape");
    await expect(insert).toBeFocused();
    await expect(picker).toBeHidden();
    await insert.click();
    await expect(key).toHaveValue(photoKeys.unsplash);
    await service.selectOption("pexels");
    await expect(key).toHaveValue("");
    await expect(status).toHaveText("Enter an API key to search this service.");
    await expect(reef).toHaveCount(0);
    await key.fill(photoKeys.pexels);
    await expect(forest).toBeVisible();
    await expect(picker.getByRole("link", { name: "Lin" })).toHaveAttribute("href", "https://www.pexels.com/@lin/");
    await service.selectOption("unsplash");
    await expect(key).toHaveValue(photoKeys.unsplash);
    await search.fill("reef");
    await expect(reef).toBeVisible();
    await expect(picker.getByRole("link", { name: "Ada" })).toHaveAttribute("href",
      "https://unsplash.com/@ada?utm_source=openpencil&utm_medium=referral");
    await expect.poll(() => reef.locator("img").evaluate(img => img.naturalWidth)).toBe(120);
    await page.screenshot({ path: proof.replace(/\.png$/, "-picker.png"), animations: "disabled" });
    console.log("PASS photo key, provider switch, empty and error results, native field keys and Escape");

    const [centerX, centerY] = await canvas.evaluate(element => {
      const center = new DOMPoint(element.width / 2, element.height / 2)
        .matrixTransform(element.getContext("2d").getTransform().inverse());
      return [center.x, center.y];
    });
    const decodable = stockBytes;
    stockBytes = Buffer.from("not an image");
    await reef.click();
    await page.locator('output[role="status"].error').filter({ hasText: "Photo could not be inserted." }).waitFor();
    assert.deepEqual((await snapshot(1)).children, initial.children);
    assert.deepEqual(photoReports, [], "A refused photo was not used");
    stockBytes = decodable;
    await insert.click();
    await search.fill("reef");
    await reef.click();
    const inserted = await snapshot(2);
    assert.equal(inserted.children.split(",").length, 2);
    assert.equal(inserted.undo, "Insert photo");
    assert.ok(Math.abs(Number(await x.inputValue()) + 60 - centerX) <= 1);
    assert.ok(Math.abs(Number(await y.inputValue()) + 40 - centerY) <= 1);
    await expect(page.getByRole("button", { name: "Replace image" })).toBeVisible();
    const hasPixels = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 100 && data[i] < 150 && data[i + 1] > 60 && data[i + 1] < 105 &&
            data[i + 2] > 200 && data[i + 3] === 255) return true;
      return false;
    });
    await expect.poll(hasPixels).toBe(true);
    await expect.poll(() => photoReports).toEqual(["?ixid=probe"]);
    await canvas.focus();
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(3)).children, initial.children);
    await expect.poll(hasPixels).toBe(false);
    await page.keyboard.press(mod + "+Shift+z");
    assert.equal((await snapshot(4)).children, inserted.children);
    await expect.poll(hasPixels).toBe(true);
    const photoId = inserted.selection;
    await page.locator(`button[data-layer="${photoId}"]`).click();
    await board.and(page.locator(`[data-selection="${photoId}"][aria-busy="false"]`)).waitFor();
    const moved = Number(await x.inputValue()) + 150;
    await x.fill(String(moved));
    await x.press("Enter");
    await snapshot(5);
    assert.equal(Number(await x.inputValue()), moved);
    console.log("PASS centered raster, one-step undo/redo, and editable photo position");

    await insert.click();
    await service.selectOption("pexels");
    await expect(key).toHaveValue(photoKeys.pexels);
    await forest.click();
    assert.equal((await snapshot(6)).children.split(",").length, 3);
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "6");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const path = await (await pending).path();
    const raw = await readFile(path);
    const entries = execFileSync("unzip", ["-Z1", path], { encoding: "utf8" }).trim().split("\n");
    assert.equal(entries.filter(entry => /^images\/[^/]+$/.test(entry)).length, 1, "Two photos with the same bytes must share one FIG asset");
    const contents = execFileSync("unzip", ["-p", path]);
    for (const secret of Object.values(photoKeys)) assert.ok(!raw.includes(secret) && !contents.includes(secret));
    assert.deepEqual(await page.evaluate(() => window.photoIntents), [false, false, false], "No API key can reach the worker");
    assert.equal((await drop([{ name: "Photos.fig", bytes: raw.toString("base64") }])).accepted, true);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Photos\.fig/ }).waitFor();
    assert.equal((await snapshot(0)).children.split(",").length, 3);
    const rows = page.locator("button[data-layer]").filter({ hasText: "Stock photo" });
    assert.equal(await rows.count(), 2);
    await expect.poll(hasPixels).toBe(true);
    await page.screenshot({ path: proof, animations: "disabled" });
    assert.deepEqual(photoReports, ["?ixid=probe"], "Only the one placed Unsplash photo is reported");
    console.log("PASS one Unsplash report per placement, none for refused, repeated or Pexels edits");
    assert.deepEqual(errors, []);
    console.log("PASS Pexels placement, deduplicated FIG assets, key exclusion, and FIG reopen");
  }

  async function verifyIcon() {
    const insert = page.getByRole("button", { name: "Insert icon", exact: true });
    const field = page.getByRole("searchbox");
    const heartChoice = page.getByRole("button", { name: "lucide:heart", exact: true });
    const status = page.locator('output[role="status"]');
    const x = page.getByLabel("X", { exact: true });
    const darkPixels = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      let dark = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] === 255 && data[i] < 40 && data[i + 1] < 40 && data[i + 2] < 40) dark++;
      return dark;
    });
    const choose = async (name = heartChoice) => {
      await insert.click();
      await field.fill("heart");
      await name.click();
    };
    const before = await darkPixels();
    await insert.click();
    await field.fill("nothing");
    await page.getByText("No icons found.").waitFor();
    await field.fill("offline");
    await page.getByText("Icons could not be loaded.").waitFor();
    await field.fill("");
    await field.pressSequentially("heart");
    await heartChoice.waitFor();
    assert.equal(await page.locator("#icon-picker button").count(), 2, "Invalid result names are dropped");
    await expect.poll(() => heartChoice.locator("img").evaluate(img => img.naturalWidth)).toBe(24);
    await page.screenshot({ path: proof.replace(/\.png$/, "-picker.png"), animations: "disabled" });
    await field.press("Escape");
    assert.equal(await field.isVisible(), false);
    await snapshot(0);

    await choose(page.getByRole("button", { name: "lucide:missing", exact: true }));
    await status.and(page.locator(".error")).filter({ hasText: "The icon could not be inserted." }).waitFor();
    assert.equal((await snapshot(0)).children, "");

    await choose();
    const inserted = await snapshot(1);
    assert.equal(inserted.undo, "Insert icon");
    assert.equal(inserted.selection, inserted.children);
    assert.equal(await field.isVisible(), false);
    const drawn = await darkPixels();
    assert.ok(drawn > before + 20, `Icon must paint: ${before} then ${drawn}`);
    assert.deepEqual(iconRequests.filter(path => path.startsWith("/lucide.json")),
      ["/lucide.json?icons=missing", "/lucide.json?icons=heart"]);
    await canvas.focus();
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(2)).children, "");
    assert.equal(await darkPixels(), before);
    await page.keyboard.press(mod + "+Shift+z");
    assert.equal((await snapshot(3)).children, inserted.children);
    console.log("PASS icon search states, invalid names, failed icon, one-step insert and undo/redo");

    await page.getByTestId("insert").click();
    const mixed = await snapshot(4);
    assert.equal(mixed.children.split(",").length, 2);
    await insert.click();
    await field.pressSequentially("hearts");
    for (const key of ["Backspace", "ArrowLeft", "ArrowUp", "Delete"]) await field.press(key);
    assert.deepEqual(await snapshot(4), mixed, "Search field keys must not edit the selected layer");
    await field.press("Escape");
    await choose();
    const third = await snapshot(5);
    assert.equal(third.children.split(",").length, 3, "Icons must join a page of plain layers");
    const moved = Number(await x.inputValue()) + 100;
    await x.fill(String(moved));
    await x.press("Enter");
    await snapshot(6);
    assert.equal(Number(await x.inputValue()), moved);
    const y = page.getByLabel("Y", { exact: true });
    const top = Number(await y.inputValue());
    const box = await canvas.boundingBox();
    const center = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(...center);
    await page.mouse.down();
    await page.mouse.move(center[0], center[1] + 60, { steps: 4 });
    await page.mouse.up();
    assert.equal((await snapshot(7)).undo, "Move");
    assert.ok(Math.abs(Number(await y.inputValue()) - top - 60) < 2, "A canvas drag must move the whole icon");
    await canvas.focus();
    const kept = await snapshot(7);
    await page.keyboard.press(mod + "+x");
    await status.and(page.locator(".error")).waitFor();
    assert.equal((await snapshot(7)).children, kept.children, "Cut must not delete an icon it cannot copy");
    await page.screenshot({ path: proof, animations: "disabled" });
    console.log("PASS icons share a page with shapes and move as one layer");

    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "7");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const bytes = await readFile(await (await pending).path());
    assert.equal((await drop([{ name: "Icons.fig", bytes: bytes.toString("base64") }])).accepted, true);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Icons\.fig/ }).waitFor();
    const reopened = await snapshot(0);
    assert.equal(reopened.children.split(",").length, 3);
    const rows = page.locator("[data-layer]").filter({ hasText: /heart/i });
    assert.equal(await rows.count(), 2);
    await rows.first().click();
    await board.and(page.locator('[data-selection]:not([data-selection=""])[aria-busy="false"]')).waitFor();
    const reopenedX = Number(await x.inputValue());
    await x.fill(String(reopenedX + 10));
    await x.press("Enter");
    await snapshot(1);
    assert.deepEqual(errors, []);
    console.log("PASS FIG save/reopen keeps both icons movable");

    await page.getByTestId("file-menu").click();
    await page.getByTestId("file-new-design").click();
    await snapshot(0);
    for (const revision of [1, 2]) {
      await page.getByTestId("insert").click();
      await snapshot(revision);
    }
    await choose();
    const stacked = (await snapshot(3)).children.split(",");
    await page.locator("[data-layer]").filter({ hasText: "Port witness" }).first().click();
    await board.and(page.locator('[data-selection]:not([data-selection=""])[aria-busy="false"]')).waitFor();
    const cut = (await snapshot(3)).selection;
    assert.notEqual(cut, stacked[2]);
    await canvas.focus();
    await page.keyboard.press(mod + "+x");
    assert.deepEqual((await snapshot(4)).children.split(","), stacked.filter(id => id !== cut),
      "Cut must allow a rectangle below an icon");
    await page.keyboard.press(mod + "+v");
    const restacked = (await snapshot(5)).children.split(",");
    assert.deepEqual(restacked.slice(0, 2), stacked.filter(id => id !== cut), "Paste must not move an icon to the back");
    assert.equal(restacked.length, 3);
    assert.deepEqual(errors, []);
    console.log("PASS cut and paste keep an icon above rectangles");
  }

  async function verifyTransfer() {
    const fill = { type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 };
    const layer = (id, parentId, type, x) => ({
      id, parentId, kind: "layer", type, x, y: 0,
      props: { width: 100, height: 100, fills: [fill] },
    });
    const oversized = encodeTransferDocument({ sourcePageId: "source", nodes: [
      layer("frame", "source", "FRAME", 0), layer("overflow", "frame", "RECTANGLE", 9000),
    ] });
    await canvas.focus();
    assert.equal(await paste(canvas, { "text/html": oversized }), true);
    await page.locator('output[role="status"]').filter({ hasText: "This page has unsupported layers." }).waitFor();
    assert.equal((await snapshot(0)).children, "");
    await page.getByTestId("insert").click();
    const original = await snapshot(1);
    console.log("PASS oversized paste rejected and the next edit succeeded");
    assert.ok(original.selection);
    await canvas.focus();
    await page.keyboard.press(mod + "+c");
    let clipboard;
    await expect(async () => {
      const representations = await page.evaluate(async () => {
        const item = (await navigator.clipboard.read()).find(item =>
          item.types.includes("text/html") && item.types.includes("text/plain"));
        if (!item) return {};
        const entries = await Promise.all(item.types.map(async type => [type, await (await item.getType(type)).text()]));
        return Object.fromEntries(entries);
      });
      assert.match(representations["text/html"], /figmeta/);
      assert.ok(representations["text/plain"]);
      clipboard = representations;
    }).toPass({ timeout: 10000 });
    assert.equal(await paste(canvas, clipboard), true);
    const pasted = await snapshot(2);
    assert.equal(pasted.children.split(",").length, 2);
    assert.equal(pasted.undo, "Paste");
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(3)).children, original.children);
    const field = page.locator('input[type="number"]').first();
    await field.focus();
    assert.equal(await paste(field, { "text/plain": "123" }), false);
    assert.equal((await snapshot(3)).children, original.children);
    await canvas.focus();
    await page.keyboard.press(mod + "+x");
    const cut = await snapshot(4);
    assert.equal(cut.children, "");
    assert.equal(cut.undo, "Cut");
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(5)).children, original.children);

    const { accepted, expected } = await drop([image, image]);
    assert.equal(accepted, true);
    const dropped = await snapshot(6);
    assert.equal(dropped.children.split(",").length, 2);
    assert.equal(dropped.undo, "Drop files");
    const actual = await Promise.all(["X", "Y"].map(async axis =>
      Number(await page.getByLabel(axis, { exact: true }).inputValue())));
    assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) < 0.01),
      `Dropped at ${actual}; expected ${expected}`);
    console.log("PASS image drop follows the pointer in canvas coordinates");
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(7)).children, original.children);
    await page.keyboard.press(mod + "+Shift+z");
    assert.equal((await snapshot(8)).children, dropped.children);
    console.log("PASS shipped Chromium canvas: clipboard HTML/text, paste/cut, image drop deduplication, one-step undo/redo, native-field bypass");
    await page.screenshot({ path: proof, animations: "disabled" });

    const fixture = await readFile(source + "/tests/fixtures/gold-preview.fig");
    assert.equal((await drop([{ name: "Transfer fixture.fig", bytes: fixture.toString("base64") }])).accepted, true);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Transfer fixture\.fig/ }).waitFor();
    assert.notEqual((await snapshot(0)).page, original.page);
    assert.equal((await drop([{ name: "Transfer fixture.pen", bytes: "" }])).accepted, true);
    await page.locator('output[role="status"]').filter({ hasText: "Transfer fixture.pen" }).waitFor();
    await snapshot(0);
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium canvas: deferred .fig opened a tab; .pen reached the FIG-only opener");

    await page.evaluate(() => { window.holdTransfer = true; });
    assert.equal((await drop([image])).accepted, true);
    await page.waitForFunction(() => window.pendingTransfer);
    await page.getByTestId("close").click();
    assert.equal((await snapshot(8)).children, dropped.children);
    assert.equal(await page.locator("#workspace-tabs").getByRole("button", { name: /^Transfer fixture\.fig/ }).count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium canvas: tab close cancels a pending worker transfer");
  }

  async function verifyCrop() {
    const crop = page.getByRole("button", { name: "Crop image", exact: true });
    const apply = page.getByRole("button", { name: "Apply crop", exact: true });
    const left = page.getByRole("spinbutton", { name: "X (%)", exact: true });
    const width = page.getByRole("spinbutton", { name: "Width (%)", exact: true });
    assert.equal(await crop.isVisible(), false);
    await page.getByTestId("insert").click();
    const solid = await snapshot(1);
    assert.equal(await crop.isVisible(), false);
    const striped = { ...image, bytes: await png("#7b53db", "#18be65") };
    assert.equal((await drop([striped])).accepted, true);
    const dropped = await snapshot(2);
    const layerId = dropped.children.split(",").find(id => id !== solid.children);
    const select = async id => {
      await page.locator(`[data-layer="${id}"]`).click();
      await board.and(page.locator(`[data-selection="${id}"][aria-busy="false"]`)).waitFor();
    };
    await select(layerId);
    assert.equal(await crop.isVisible(), true, "Selected image must expose the crop editor");
    const pixelCounts = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      let purple = 0, green = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 100 && r < 150 && g > 60 && g < 105 && b > 200) purple++;
        if (r < 50 && g > 165 && g < 215 && b > 75 && b < 130) green++;
      }
      return { purple, green };
    });
    const original = await pixelCounts();
    assert.ok(original.purple > 100 && original.green > 100);
    await crop.click();
    assert.equal(await left.inputValue(), "0");
    assert.equal(await width.inputValue(), "100");
    await left.fill("50");
    assert.equal(await apply.isDisabled(), true, "Crop must stay inside the source image");
    await width.fill("50");
    await width.press("Escape");
    assert.equal(await apply.isVisible(), false);
    await snapshot(2);
    assert.deepEqual(await pixelCounts(), original);
    await crop.click();
    await left.fill("50");
    await width.fill("50");
    await select(solid.children);
    assert.equal(await apply.isVisible(), false);
    assert.equal(await crop.isVisible(), false);
    await select(layerId);
    await crop.click();
    assert.equal(await left.inputValue(), "0", "Selection changes must discard the previous crop draft");
    assert.equal(await apply.isDisabled(), true, "An unchanged crop should not create history");
    await left.fill("50");
    await width.fill("50");
    await apply.click();
    const cropped = await snapshot(3);
    assert.equal(cropped.children, dropped.children);
    assert.equal(cropped.undo, "Crop image");
    const rightOnly = await pixelCounts();
    assert.equal(rightOnly.purple, 0);
    assert.ok(rightOnly.green > 1.8 * original.green);
    await crop.click();
    assert.equal(await left.inputValue(), "50");
    assert.equal(await width.inputValue(), "50");
    await page.screenshot({ path: proof, animations: "disabled" });
    await width.press("Escape");
    await canvas.focus();
    await page.keyboard.press(mod + "+z");
    assert.equal((await snapshot(4)).redo, "Crop image");
    assert.deepEqual(await pixelCounts(), original);
    await page.keyboard.press(mod + "+Shift+z");
    assert.equal((await snapshot(5)).undo, "Crop image");
    assert.deepEqual(await pixelCounts(), rightOnly);

    await crop.click();
    await left.fill("20");
    await width.fill("80");
    await apply.click();
    await snapshot(6);
    await page.getByTestId("save").click();
    await expect(board).toHaveAttribute("data-saved", "6");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download FIG" }).click();
    const bytes = await readFile(await (await pending).path());
    const name = "Edge crop.fig";
    assert.equal((await drop([{ name, bytes: bytes.toString("base64") }])).accepted, true);
    await page.locator("#workspace-tabs").getByRole("button", { name: /^Edge crop\.fig/ }).waitFor();
    await snapshot(0);
    const imageRow = page.locator("[data-layer]").filter({ hasText: "Probe.png" });
    await select(await imageRow.getAttribute("data-layer"));
    await crop.click();
    assert.ok(Number(await left.inputValue()) + Number(await width.inputValue()) > 100,
      "The FIG round trip must reproduce edge overflow");
    const height = page.getByRole("spinbutton", { name: "Height (%)", exact: true });
    await height.fill("90");
    assert.equal(await apply.isEnabled(), true, "An unchanged FIG-rounded axis must not block a crop on the other axis");
    await apply.click();
    assert.equal((await snapshot(1)).undo, "Crop image");
    assert.deepEqual(errors, []);
    console.log("PASS shipped Chromium canvas: crop pixels, invalid bounds, cancel, selection change, one-step undo/redo and FIG round-trip edge");
  }

  async function verifyReplacement() {
    const replace = page.getByRole("button", { name: "Replace image", exact: true });
    assert.equal(await replace.isVisible(), false);
    await page.getByTestId("insert").click();
    const original = await snapshot(1);
    assert.equal(await replace.isVisible(), false);
    assert.equal((await drop([image])).accepted, true);
    const dropped = await snapshot(2);
    const layerId = dropped.children.split(",").find(id => id !== original.children);
    await page.locator(`[data-layer="${layerId}"]`).click();
    await board.and(page.locator(`[data-selection="${layerId}"][aria-busy="false"]`)).waitFor();
    const selected = await snapshot(2);
    assert.equal(selected.selection, layerId);
    assert.equal(await replace.isVisible(), true, "Selected image must expose the replacement picker");
    const status = page.locator('output[role="status"]');
    const openImagePicker = async () => {
      const chooser = page.waitForEvent("filechooser");
      await replace.click();
      return chooser;
    };
    const pixelCounts = () => canvas.evaluate(element => {
      const { data } = element.getContext("2d").getImageData(0, 0, element.width, element.height);
      let original = 0, replacement = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 100 && r < 150 && g > 60 && g < 105 && b > 200) original++;
        if (r < 50 && g > 165 && g < 215 && b > 75 && b < 130) replacement++;
      }
      return { original, replacement };
    });
    const originalPixels = await pixelCounts();
    assert.ok(originalPixels.original > 100);
    assert.equal(originalPixels.replacement, 0);
    await (await openImagePicker()).setFiles([]);
    assert.deepEqual(await snapshot(2), selected);
    assert.deepEqual(await pixelCounts(), originalPixels);
    assert.equal(await status.evaluate(element => element.classList.contains("error")), false);
    for (const mimeType of ["text/plain", "image/png"]) {
      await (await openImagePicker()).setFiles({ name: "Invalid", mimeType, buffer: Buffer.from("not a PNG") });
      await status.and(page.locator(".error")).filter({ hasText: "The image could not be replaced." }).waitFor();
      assert.deepEqual(await snapshot(2), selected);
      assert.deepEqual(await pixelCounts(), originalPixels);
      await page.locator(`[data-layer="${layerId}"]`).click();
      await status.and(page.locator(":not(.error)")).waitFor();
      await snapshot(2);
  }
  await (await openImagePicker()).setFiles({ name: "Replacement.png", mimeType: "image/png",
    buffer: Buffer.from(await png("#18be65"), "base64") });
  const replaced = await snapshot(3);
  assert.equal(replaced.children, selected.children);
  assert.equal(replaced.undo, "Replace image");
  const replacedPixels = await pixelCounts();
  assert.equal(replacedPixels.original, 0);
  assert.ok(replacedPixels.replacement >= 0.98 * originalPixels.original);
  await page.screenshot({ path: proof, animations: "disabled" });
  await canvas.focus();
  await page.keyboard.press(mod + "+z");
  const restored = await snapshot(4);
  assert.equal(restored.children, selected.children);
  assert.equal(restored.redo, "Replace image");
  assert.deepEqual(await pixelCounts(), originalPixels);
  await page.locator(`[data-layer="${original.children}"]`).click();
  await board.and(page.locator(`[data-selection="${original.children}"][aria-busy="false"]`)).waitFor();
  assert.equal(await replace.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log("PASS shipped Chromium canvas: image replacement pixels, cancel, invalid files and one-step undo");
  }
} finally {
  await browser.close();
  server.close();
}
