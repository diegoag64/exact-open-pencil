import assert from "node:assert/strict";
import { sceneCandidates } from "../../app/modules/workspace/web/chunks.mjs";

const rows = Array.from({ length: 200 }, (_, id) => ({ id, x: id * 20, y: -10 }));
const images = new Map(rows.map(({ id }) =>
  [id, { bitmap: { width: 20, height: 20 }, dx: 0, dy: 0 }]));
images.delete(0);
images.set(150, { bitmap: { width: 3020, height: 20 }, dx: -3010, dy: 0 });
const query = (page, left, moving = null, selection = []) =>
  sceneCandidates(page, page, images, moving, selection, left, -5, left + 40, 5);
const first = query(rows, 0);
assert(first.length < 20 && first.includes(rows[1]) && first.includes(rows[150]));
assert.deepEqual(first, rows.filter(row => first.includes(row)));
assert.deepEqual(query(rows, 4000), []);
assert(query(rows, 3980).includes(rows[199]));
assert.equal(query(rows, 0, { id: 199 }), rows);
assert.equal(query(rows, 0, { group: new Set([199]) }), rows);
assert.equal(query(rows, 0, null, [199]), rows);

// A fresh worker snapshot can replace an image without moving its row.
images.delete(150);
images.set(199, { bitmap: { width: 4000, height: 20 }, dx: -3980, dy: 0 });
const next = query([...rows], 0);
assert(next.includes(rows[199]) && !next.includes(rows[150]));
console.log("Scene chunks passed", first.length, next.length);
