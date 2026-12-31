import assert from "node:assert/strict";
import { figFormat } from "@open-pencil/core/io";
import { SceneGraph } from "@open-pencil/scene-graph";
import { withBehaviour } from "@open-pencil/scene-graph/behaviours";

const [folder, mode] = process.argv.slice(1);
const file = name => Bun.file(folder + "/" + name + ".fig");

function variants(graph, page, kind, y, property, palette, binding) {
  const names = Object.keys(palette);
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: kind, y, width: 540, height: 90,
    componentPropertyDefinitions: [{ id: property, name: property, type: "VARIANT",
      defaultValue: names[0], variantOptions: names }],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind, booleans: {}, texts: {}, numbers: {}, parts: {}, ...binding,
  }) });
  return names.map((value, index) => {
    const [r, g, b] = palette[value].map(channel => channel / 255);
    return graph.createNode("COMPONENT", set.id, {
      name: property + "=" + value, x: 10 + index * 105, y: 20,
      width: 96, height: 48, cornerRadius: 8, componentPropertyValues: { [property]: value },
      fills: [{ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true }],
    });
  });
}

if (mode === "compare") {
  async function projection(name) {
    const input = file(name);
    const { graph } = await figFormat.readDocument({ name: input.name, data: await input.arrayBuffer() });
    return graph.getPages().map(page => graph.flattenTree(page.id).map(({ node }) => {
      const { id, parentId, childIds, name, type, x, y, width, height, opacity, fills, componentId,
        componentPropertyDefinitions, componentPropertyValues, pluginData, instanceOverrides } = node;
      return { id, parentId, childIds, name, type, x, y, width, height, opacity, fills, componentId,
        componentPropertyDefinitions, componentPropertyValues, pluginData, instanceOverrides };
    }));
  }
  const original = await projection("behaviours");
  const transition = await projection("transition");
  for (const browser of ["chromium", "webkit"]) {
    const before = await projection(browser + "-before");
    const after = await projection(browser + "-after");
    assert.deepEqual(before, original, browser + " pre-preview FIG");
    assert.deepEqual(after, before, browser + " post-preview FIG");
    console.log("PASS", browser, "saved FIG structure, fills, component identity, properties and behaviour metadata");
    for (const when of ["before", "midpoint", "reversing"])
      assert.deepEqual(await projection(browser + "-timed-" + when), transition, browser + " " + when + " timed FIG");
    console.log("PASS", browser, "before/midpoint/reversing FIG retains authored opacity, structure and behaviour metadata");
  }
} else {
  let localId = 0;
  const graph = new SceneGraph(() => `2:${++localId}`);
  const [page] = graph.getPages();
  const [rest, , , , disabled] = variants(graph, page, "button", 240, "Interaction", {
    Default: [48, 80, 180], Hover: [40, 140, 220], Pressed: [130, 60, 180],
    Focus: [220, 100, 40], Disabled: [110, 110, 110],
  }, { states: { propertyId: "Interaction", rest: "Default", hover: "Hover",
    pressed: "Pressed", focus: "Focus", disabled: "Disabled" } });
  const [off] = variants(graph, page, "switch", 350, "Checked", {
    Off: [90, 100, 114], On: [30, 175, 112],
  }, { booleans: { value: { propertyId: "Checked", off: "Off", on: "On" } } });
  const root = graph.createNode("FRAME", page.id, { name: "Interaction stage", width: 440, height: 180 });
  graph.createInstance(rest.id, root.id, { x: 24, y: 24 });
  graph.createInstance(disabled.id, root.id, { x: 146, y: 24 });
  const nested = graph.createNode("FRAME", root.id, { name: "Settings", x: 24, y: 98, width: 220, height: 60 });
  graph.createInstance(off.id, nested.id, { x: 0, y: 0 });
  graph.createInstance(off.id, nested.id, { x: 122, y: 0 });
  await Bun.write(file("behaviours"), (await figFormat.writeDocument(graph)).data);
  const { behaviourTransitionDocument } = await import(process.env.BEHAVIOUR_TRANSITION_FIXTURE);
  const timed = behaviourTransitionDocument(() => `2:${++localId}`);
  await Bun.write(file("transition"), (await figFormat.writeDocument(timed.graph)).data);
}
