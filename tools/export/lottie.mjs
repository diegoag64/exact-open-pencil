import assert from "node:assert/strict";
import { strFromU8, unzipSync, zipSync } from "fflate";

function readAnimation(data) {
  const animation = JSON.parse(data);
  assert.deepEqual([animation.nm, animation.w, animation.h, animation.fr, animation.ip, animation.op],
    ["Motion card", 160, 96, 60, 0, 61]);
  const layers = [...animation.layers, ...animation.assets.flatMap(asset => asset.layers ?? [])];
  const moving = layers.find(layer => layer.nm === "Moving square");
  const position = moving?.ks.p;
  assert.equal(position?.a, 1, "the exported square must animate");
  const [start, end] = position.k;
  assert.deepEqual(position.k.map(key => key.t), [0, 60]);
  assert.deepEqual(end.s.map((value, i) => value - start.s[i]), [64, 0]);
  const [asset] = animation.assets.filter(asset => "p" in asset);
  assert(asset && layers.some(layer => layer.ty === 2 && layer.refId === asset.id),
    "the exported picture layer must reference its asset");
  return { animation, asset };
}

export function readLottie(data) {
  const { animation, asset } = readAnimation(data);
  assert.deepEqual([asset.u, asset.e], ["", 1]);
  assert.match(asset.p, /^data:image\/png;base64,/);
  return { animation, picture: Buffer.from(asset.p.split(",")[1], "base64") };
}

export function readDotLottie(data) {
  const files = unzipSync(data);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  assert.deepEqual(manifest, { version: "2", generator: "OpenPencil", animations: [{ id: "animation" }] });
  const entry = `a/${manifest.animations[0].id}.json`;
  const { animation, asset } = readAnimation(strFromU8(files[entry]));
  assert.deepEqual([asset.u, asset.e], ["/i/", 0]);
  assert.equal(asset.p, asset.id + ".png");
  const image = `i/${asset.p}`;
  assert(files[image], `missing dotLottie image target: ${image}`);
  assert.deepEqual(Object.keys(files).sort(), [entry, image, "manifest.json"].sort());
  return { animation, picture: Buffer.from(files[image]) };
}

export function withoutDotLottieImage(data) {
  const files = unzipSync(data);
  delete files[Object.keys(files).find(name => name.startsWith("i/"))];
  return zipSync(files);
}
