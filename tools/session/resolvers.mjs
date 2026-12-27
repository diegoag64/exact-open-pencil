import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveVariable } from "@open-pencil/scene-graph/variables";
import { openArchive } from "../../engine/archive.mjs";
import { bindDocument } from "../../engine/session.mjs";

const [source, wasm, control] = process.argv.slice(2);
const { figArchiveOf } = await import(join(source, "packages/fig/tests/helpers/fig-fixtures.ts"));
const crate = await WebAssembly.compile(readFileSync(wasm));

async function rustResolutions(bytes) {
  const { exports } = await WebAssembly.instantiate(crate);
  const { memory, alloc, read_variables, result, result_length } = exports;
  const pointer = alloc(bytes.length);
  new Uint8Array(memory.buffer, pointer, bytes.length).set(bytes);
  const size = read_variables(pointer, bytes.length);
  const json = new TextDecoder().decode(new Uint8Array(memory.buffer, result(), result_length()));
  if (size < 0) throw Error(json);
  return JSON.parse(json).resolved;
}

function strict(view, node, variable) {
  const result = view.resolveVariable(node, variable);
  if (result.unresolved) return { error: result.unresolved.code };
  ok(Object.hasOwn(result, "value"), JSON.stringify({ node, variable, result }));
  return { value: result.value };
}

async function compare(name, bytes, checkCases) {
  const archive = await openArchive(bytes);
  const { graph } = archive;
  const session = bindDocument(name, graph);
  try {
    const view = session.attach("resolver", "read");
    const page = graph.getPages()[0];
    const rust = await rustResolutions(bytes);
    const nodes = new Map();
    const variables = [...graph.variables.values()].filter(v => graph.variableCollections.has(v.collectionId));
    deepStrictEqual(variables.map(v => v.id).sort(), Object.keys(rust).sort(), name + " variable IDs");
    let resolutions = 0;
    const errors = {};
    for (const { id, collectionId } of variables) {
      const { modes } = graph.variableCollections.get(collectionId);
      deepStrictEqual(modes.map(m => m.modeId).sort(), Object.keys(rust[id]).sort(), name + " modes for " + id);
      for (const { modeId } of modes) {
        const key = JSON.stringify([collectionId, modeId]);
        if (!nodes.has(key)) nodes.set(key, graph.createNode("FRAME", page.id, {
          variableModes: { [collectionId]: modeId },
        }).id);
        const actual = {
          strict: strict(view, nodes.get(key), id),
          drawn: resolveVariable(graph, id, modeId) ?? null,
        };
        deepStrictEqual(actual, rust[id][modeId], `${name}: variable ${id}, mode ${modeId}`);
        if (actual.strict.error) errors[actual.strict.error] = (errors[actual.strict.error] ?? 0) + 1;
        resolutions++;
      }
    }
    ok(resolutions > 0, name + ": no variable resolutions compared");
    const nested = checkCases?.(graph, view, rust);
    console.log(name, JSON.stringify({ variables: variables.length, resolutions, errors, nested }));
  } finally {
    session.close();
    archive.close();
  }
}

const guid = localID => ({ sessionID: 1, localID });
const under = (id, position = "!") => ({ guid: guid(id), position });
const variable = (localID, type, data, collection = 3) => ({
  guid: guid(localID), type: "VARIABLE", name: "Token " + localID, variableResolvedType: type,
  variableSetID: { guid: guid(collection) },
  variableDataValues: { entries: data.map(([mode, variableData]) => ({ modeID: guid(mode), variableData })) },
});
const collection = (localID, ...modes) => ({
  guid: guid(localID), type: "VARIABLE_SET", name: "Tokens " + localID,
  variableSetModes: modes.map(id => ({ id: guid(id), name: "Mode " + id })),
});
const literal = (dataType, field, value, resolvedDataType = dataType) =>
  ({ dataType, resolvedDataType, value: { [field]: value } });
const number = value => literal("FLOAT", "floatValue", value);
const alias = (id, type = "FLOAT") => literal("ALIAS", "alias", { guid: guid(id) }, type);
const modes = id => ({ entries: [{ variableSetID: { guid: guid(3) }, variableModeID: guid(id) }] });
const frame = (localID, name, parent, mode, position) => ({
  guid: guid(localID), type: "FRAME", name, parentIndex: under(parent, position),
  ...(mode && { variableModeBySetMap: modes(mode) }),
});

const synthetic = new Uint8Array(await figArchiveOf([
  { guid: guid(1), type: "DOCUMENT" },
  { guid: guid(2), type: "CANVAS", name: "Page", parentIndex: under(1) },
  collection(3, 10, 11), collection(4, 12, 13),
  variable(20, "FLOAT", [[12, number(12)], [13, number(13)]], 4),
  variable(21, "FLOAT", [[10, alias(20)], [11, number(32)], [99, number(99)]]),
  variable(22, "FLOAT", [[10, alias(21)], [11, alias(21)]]),
  variable(23, "FLOAT", [[11, number(17)]]),
  variable(24, "FLOAT", [[10, alias(25)]]),
  variable(25, "FLOAT", [[10, alias(24)]]),
  variable(26, "FLOAT", [[10, alias(98)]]),
  variable(27, "FLOAT", [[10, alias(28)]]),
  variable(28, "STRING", [[10, literal("STRING", "textValue", "")], [11, literal("STRING", "textValue", "Ink")]]),
  variable(29, "BOOLEAN", [[10, literal("BOOLEAN", "boolValue", false)]]),
  variable(30, "COLOR", [[10, literal("COLOR", "colorValue", { r: 0, g: 0.5, b: 1, a: 1 })]]),
  variable(31, "TIMING", [[10, literal("FLOAT", "floatValue", 0.25, "TIMING")]]),
  variable(32, "EASING", [[10, literal("EASING", "easingValue", { easingType: "HOLD" })]]),
  frame(40, "Outer", 2, 11),
  frame(41, "Removed override", 40, 99, "a"),
  frame(42, "Inner", 40, 10, "b"),
  frame(43, "Inherit inner", 42),
]));

function checkSynthetic(graph, view, rust) {
  const token = "1:22";
  const expected = { "1:10": 12, "1:11": 32 };
  const nested = {};
  for (const [name, mode] of [["Outer", "1:11"], ["Removed override", "1:11"], ["Inner", "1:10"], ["Inherit inner", "1:10"]]) {
    const node = [...graph.getAllNodes()].find(node => node.name === name);
    ok(node, name);
    if (name === "Removed override") equal(node.variableModes["1:3"], "1:99");
    const actual = strict(view, node.id, token);
    const oracle = rust[token][mode].strict;
    deepStrictEqual(actual, control === "--negative-control" && name === "Inherit inner"
      ? { value: oracle.value + 1 } : oracle, name);
    equal(actual.value, expected[mode], name);
    nested[name] = actual.value;
  }
  ok(!Object.hasOwn(graph.variables.get("1:21").valuesByMode, "1:99"), "removed-mode value must not import");
  deepStrictEqual(rust["1:23"]["1:10"], { strict: { value: 17 }, drawn: 17 }, "first defined mode fallback");
  for (const [id, error] of [[24, "cycle"], [26, "missing-variable"], [27, "type"]]) {
    deepStrictEqual(rust["1:" + id]["1:10"], { strict: { error }, drawn: null });
  }
  for (const [id, value] of [[28, ""], [29, false], [30, { r: 0, g: 0.5, b: 1, a: 1 }],
    [31, 0.25], [32, { easing: "HOLD" }]]) {
    deepStrictEqual(rust["1:" + id]["1:10"], { strict: { value }, drawn: value });
  }
  return nested;
}

for (const name of ["gold-preview", "variable-override-precedence"]) {
  await compare(name, readFileSync(join(source, "tests/fixtures", name + ".fig")));
}
await compare("synthetic resolver cases", synthetic, checkSynthetic);
