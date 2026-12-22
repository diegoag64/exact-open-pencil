import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer, get} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve, extname} from "node:path";
const [source, cli] = process.argv.slice(2);
const {chromium} = await import(source + "/node_modules/@playwright/test/index.mjs");
const browser = await chromium.launch({args:["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
let upstream;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (upstream && !path.startsWith("/assets/engine/")) {
    get(upstream + path, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    }).on("error", () => res.writeHead(502).end());
    return;
  }
  const file = resolve("dist", "." + (path === "/" ? "/index.html" : path));
  try {
    const data = await readFile(file);
    res.setHeader("content-type", {".js":"text/javascript", ".mjs":"text/javascript",
      ".wasm":"application/wasm", ".ttf":"font/ttf", ".html":"text/html"}[extname(file)]);
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;

async function trial(ratio) {
  const page = await browser.newPage({deviceScaleFactor: ratio, viewport: {width: 640,height: 550}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const external = [];
  await page.context().route("**/*", route => {
    if (new URL(route.request().url()).origin === url) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  let resume;
  const stalled = new Promise(resolve => resume = resolve);
  await page.route("**/loader.js", async route => { await stalled; await route.fallback(); });
  await page.goto(url, {waitUntil:"domcontentloaded"});
  const a = page.locator('[data-pane="primary"]');
  const b = page.locator('[data-pane="secondary"]');
  const toggle = page.getByRole("button", {name:"Toggle tab"});
  const zoom = page.getByRole("button", {name:"Zoom"});
  const stats = () => page.evaluate(() => window.boardProbe);
  await b.waitFor();
  await toggle.click();
  await b.waitFor({state:"detached"});
  resume();
  await page.waitForSelector('canvas[data-scale="1"]');
  await page.getByText("60", {exact:true}).waitFor();
  assert.equal((await stats()).live, 1);
  assert.equal(await page.evaluate(() => document.fonts.check("16px Probe")), true);
  const pixel = (pane, x, y) => pane.evaluate((c, [x,y]) =>
    [...c.getContext("2d").getImageData(x*devicePixelRatio,y*devicePixelRatio,1,1).data], [x,y]);
  const blue = [0,100,200,255], white = [255,255,255,255];
  assert.deepEqual(await pixel(a,30,30),blue);
  await page.setViewportSize({width:720, height:550});
  await page.waitForFunction(() => document.querySelector("canvas").width === 720*devicePixelRatio);
  assert.deepEqual(await pixel(a,30,30),blue);
  await toggle.click();
  await page.waitForSelector('[data-pane="secondary"][data-scale="1"]');
  const baseline = await stats();
  for (let i=0; i<20; i++) {
    await toggle.click();
    await b.waitFor({state:"detached"});
    await toggle.click();
    await page.waitForSelector('[data-pane="secondary"][data-scale="1"]');
  }
  const after = await stats();
  assert.equal(after.retired,21);
  assert.equal(after.live,2);
  assert.equal(after.listeners,baseline.listeners);
  await page.getByRole("button",{name:"Focus canvas"}).last().click();
  assert(await b.evaluate(c => c === document.activeElement));
  const {x,y} = await b.boundingBox();
  await page.mouse.move(x+30,y+30);
  await page.mouse.wheel(0,25);
  await page.waitForFunction(() => Number(document.querySelector('[data-pane="secondary"]').dataset.wheel) > 0);
  await page.mouse.down();
  await page.mouse.move(x+50,y+210);
  assert.deepEqual(await pixel(b,30,30),white);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await pixel(b,30,30),blue);
  assert.deepEqual((await stats()).commits,[]);
  await page.mouse.move(x+30,y+30);
  await page.mouse.down();
  await page.mouse.move(x+70,y+30,{steps:100});
  await page.mouse.up();
  await page.waitForFunction(() => window.boardProbe.commits.length > 0);
  await zoom.click();
  await zoom.click();
  await page.waitForSelector('[data-pane="primary"][data-scale="1.5625"]');
  assert.equal(await b.getAttribute("data-scale"),"1");
  assert.deepEqual(await pixel(a,140,30),blue);
  assert.deepEqual(await pixel(b,30,30),white);
  assert.deepEqual(await pixel(b,65,30),blue);
  const result = await stats();
  assert.equal(result.moves,100);
  assert(result.up >= result.down);
  assert.equal(result.commits.length,1);
  assert.match(result.commits[0], /^B\/secondary\/[^/]+\/60\/20\/80\/60$/);
  await page.getByText(result.commits[0],{exact:true}).waitFor();
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  await toggle.click();
  await b.waitFor({state:"detached"});
  const final = await stats();
  assert.equal(final.live,1);
  assert.equal(final.listeners,baseline.listeners/2);
  assert.equal(final.commits.length,1);
  console.log(upstream ? "dev":"static",ratio, result.commits, result.listeners,
    result.up-result.down, "ms", result.sizes.slice(-2), "bytes");
  await page.close();
}
let dev;
try {
  const broken = await browser.newPage();
  await broken.route(url + "/assets/engine/loader.js", route => route.abort());
  await broken.goto(url);
  await broken.getByText("Engine error: Error: CanvasKit").first().waitFor({timeout:5000});
  await broken.getByRole("button",{name:"Toggle tab"}).click();
  await broken.waitForFunction(() => window.boardProbe.live === 1);
  assert.deepEqual(await broken.evaluate(() => window.boardProbe.commits),[]);
  await broken.close();
  await trial(1);
  await trial(2);
  dev = spawn(cli, ["dev","web","--port","0","--no-interactive"]);
  upstream = await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error("dev startup")),10000);
    const read = chunk => {
      const found = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) {clearTimeout(timer); resolve(found[0]);}
    };
    dev.stdout.on("data",read);
    dev.stderr.on("data",read);
  });
  await trial(1);
  await trial(2);
} finally {
  if (dev && dev.exitCode === null) {dev.kill(); await once(dev,"exit");}
  await browser.close();
  server.close();
}
