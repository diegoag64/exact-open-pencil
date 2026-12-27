import assert from "node:assert/strict";
import { posix } from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { unzipSync, zipSync } from "fflate";

const presentation = "http://schemas.openxmlformats.org/presentationml/2006/main";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
const documentRels = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRels = "http://schemas.openxmlformats.org/package/2006/relationships";
const contentTypes = "http://schemas.openxmlformats.org/package/2006/content-types";
const elements = (element, namespace, tag) => Array.from(element.getElementsByTagNameNS(namespace, tag));
const isMedia = path => /^ppt\/media\/[^/]+$/.test(path);

export function withoutPPTXMedia(bytes) {
  const files = unzipSync(bytes);
  const media = Object.keys(files).find(isMedia);
  assert(media, "negative control needs a referenced image");
  delete files[media];
  return zipSync(files);
}

export function readPPTX(bytes) {
  const files = unzipSync(bytes);
  const xml = path => {
    assert(files[path]?.length, `missing PPTX part: ${path}`);
    return new DOMParser({ onError: (level, message) => assert.fail(`${path}: ${level}: ${message}`) })
      .parseFromString(new TextDecoder().decode(files[path]), "application/xml");
  };
  const relationships = (relsPath, sourceDir) =>
    elements(xml(relsPath), packageRels, "Relationship").map(rel => ({
      id: rel.getAttribute("Id"),
      type: rel.getAttribute("Type"),
      target: posix.normalize(posix.join(sourceDir, rel.getAttribute("Target"))),
    }));
  const types = xml("[Content_Types].xml");
  const defaults = new Map(elements(types, contentTypes, "Default").map(entry =>
    [entry.getAttribute("Extension"), entry.getAttribute("ContentType")]));
  const overrides = new Map(elements(types, contentTypes, "Override").map(entry =>
    [entry.getAttribute("PartName"), entry.getAttribute("ContentType")]));
  const [main] = relationships("_rels/.rels", "").filter(rel => rel.type === documentRels + "/officeDocument");
  assert.equal(main?.target, "ppt/presentation.xml");
  assert.equal(overrides.get("/" + main.target),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml");
  const [list] = elements(xml(main.target), presentation, "sldIdLst");
  assert(list, "missing slide order");
  const slideRels = relationships("ppt/_rels/presentation.xml.rels", "ppt").filter(rel => rel.type === documentRels + "/slide");
  const slidePaths = elements(list, presentation, "sldId").map(id => {
    const rel = slideRels.find(rel => rel.id === id.getAttributeNS(documentRels, "id"));
    assert.match(rel?.target ?? "", /^ppt\/slides\/slide\d+\.xml$/);
    return rel.target;
  });
  assert.deepEqual([...slidePaths].sort(), Object.keys(files).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).sort());
  const usedMedia = new Set();
  const slides = slidePaths.map(path => {
    assert.equal(overrides.get("/" + path), "application/vnd.openxmlformats-officedocument.presentationml.slide+xml");
    const slide = xml(path);
    const images = relationships(`ppt/slides/_rels/${posix.basename(path)}.rels`, "ppt/slides")
      .filter(rel => rel.type === documentRels + "/image");
    const media = elements(slide, drawing, "blip").map(blip => {
      const rel = images.find(rel => rel.id === blip.getAttributeNS(documentRels, "embed"));
      assert(rel && isMedia(rel.target), `missing image relationship in ${path}`);
      assert(files[rel.target]?.length, `missing PPTX image target: ${rel.target}`);
      usedMedia.add(rel.target);
      const png = Buffer.from(files[rel.target]);
      assert.equal(overrides.get("/" + rel.target) ?? defaults.get(posix.extname(rel.target).slice(1)), "image/png");
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      return png;
    });
    return { hidden: slide.documentElement.getAttribute("show") === "0",
      text: elements(slide, drawing, "t").map(run => run.textContent).join(""), media };
  });
  assert.deepEqual([...usedMedia].sort(), Object.keys(files).filter(isMedia).sort());
  return slides;
}
