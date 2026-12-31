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

const solid = (r, g, b) => [{ type: "SOLID", visible: true, opacity: 1,
  color: { r: r / 255, g: g / 255, b: b / 255, a: 1 } }];

function popoverDocument(generateId, fixture) {
  const nested = fixture === "nested-popover";
  const unbound = fixture === "unbound-popover";
  const overflow = fixture === "overflow-popover";
  const panelOnly = fixture === "panel-only-popover" || overflow;
  const replacement = fixture === "replacement-popover";
  const replacedChild = fixture === "replaced-child-popover";
  const dialogParent = fixture === "stacked-dialog" || fixture === "dialog-closed-popover";
  const dialogChild = fixture === "popover-dialog";
  const initiallyOpen = fixture === "open-popover" || unbound || panelOnly;
  const graph = new SceneGraph(generateId);
  const [page] = graph.getPages();
  function label(frame, text, width = frame.width) {
    graph.createNode("TEXT", frame.id, {
      name: "Label", text, fontFamily: "Inter", fontSize: 18, width, height: frame.height,
      textAlignHorizontal: "CENTER", textAlignVertical: "CENTER", fills: solid(255, 255, 255),
    });
  }
  const toggle = variants(graph, page, "switch", 580, "Checked", {
    Off: [90, 100, 114], On: [30, 175, 112],
  }, { booleans: { value: { propertyId: "Checked", off: "Off", on: "On" } } });
  toggle.forEach((variant, index) => label(variant, index ? "On" : "Off"));
  const [button] = nested ? variants(graph, page, "button", 690, "Interaction", {
    Default: [72, 66, 210], Hover: [40, 140, 220],
  }, { states: { propertyId: "Interaction", rest: "Default", hover: "Hover" } }) : [];
  if (button) label(button, "Settings");
  const colors = { Default: [72, 66, 210], Focus: [220, 100, 40],
    Hover: [20, 160, 110], Pressed: [130, 60, 180] };
  const interactions = nested ? Object.keys(colors) : ["Default"];
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: "Popover", y: 800, width: 540, height: 180 * interactions.length + 10,
    componentPropertyDefinitions: [{ id: "Open", name: "Open", type: "VARIANT",
      defaultValue: "Off", variantOptions: ["Off", "On"] },
      { id: "Interaction", name: "Interaction", type: "VARIANT",
        defaultValue: "Default", variantOptions: interactions }],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind: "popover", booleans: { open: { propertyId: "Open", off: "Off", on: "On" } },
    ...(nested && { states: { propertyId: "Interaction", rest: "Default", focus: "Focus", hover: "Hover", pressed: "Pressed" } }),
    parts: { trigger: "target", content: "panel" }, texts: {}, numbers: {},
  }) });
  const slot = propertyId => [{ field: "SLOT_CONTENT", propertyId }];
  const [closed, opened] = interactions.flatMap((interaction, row) => ["Off", "On"].map((value, index) => {
    const component = graph.createNode("COMPONENT", set.id, {
      name: `Open=${value}, Interaction=${interaction}`, x: 12 + index * 264, y: 12 + row * 180,
      width: 240, height: 160, componentPropertyValues: { Open: value, Interaction: interaction },
    });
    const hasTrigger = index ? !(panelOnly || replacement) : fixture !== "unreachable-popover" && !replacedChild;
    if (!index && fixture === "static-trigger-popover") {
      const face = graph.createNode("COMPONENT", page.id, {
        name: "Settings face", y: 1050, width: 144, height: 48, fills: solid(...colors.Default),
      });
      label(face, "Settings");
      graph.createInstance(face.id, component.id, { name: "Trigger", x: 48, y: 8 });
    } else if (index && fixture === "dialog-closed-popover") {
      // Only the open layout has a Switch at the closed trigger's path.
      graph.createInstance(toggle[0].id, component.id, { name: "Trigger", x: 72, y: 8 });
    } else if (hasTrigger) {
      const trigger = graph.createNode("FRAME", component.id, {
        name: fixture === "open-popover" && !index ? "Panel" : "Trigger",
        x: 48, y: 8, width: 144, height: 48, cornerRadius: 10,
        componentPropertyReferences: unbound && !index ? [] : slot("target"), fills: solid(...colors[interaction]),
      });
      if (button) graph.createInstance(button.id, trigger.id, { name: "Settings", x: 24 });
      else label(trigger, "Settings");
    }
    if (index) {
      const content = graph.createNode("FRAME", component.id, {
        name: replacement ? "Trigger" : "Panel", x: overflow ? 2400 : 0, y: 72, width: 240, height: 80, cornerRadius: 14,
        ...(overflow && { clipsContent: false }),
        componentPropertyReferences: slot("panel"), fills: solid(28, 35, 60), visible: false,
      });
      label(content, "Wi-Fi", 128);
      graph.createInstance(toggle[0].id, content.id, { name: "Wi-Fi", x: 128 - content.x, y: 16 });
    }
    return component;
  }));
  const root = graph.createNode("FRAME", page.id, {
    name: "Popover stage", width: 440, height: 280, fills: solid(245, 247, 255),
  });
  if (replacedChild || fixture === "stacked-popover" || dialogParent || dialogChild) {
    const parent = graph.createNode("COMPONENT_SET", page.id, {
      name: "Account", y: 1010, width: 600, height: 280,
      componentPropertyDefinitions: set.componentPropertyDefinitions, pluginData: graph.getNode(set.id).pluginData,
    });
    const modal = dialogParent ? parent : dialogChild ? set : null;
    if (modal) graph.updateNode(modal.id, { pluginData: withBehaviour(modal, {
      kind: "dialog", booleans: { open: { propertyId: "Open", off: "Off", on: "On" } },
      parts: { trigger: "target", content: "panel" }, texts: {}, numbers: {},
    }) });
    for (const value of ["Off", "On"]) {
      const layout = graph.createNode("COMPONENT", parent.id, {
        name: `Open=${value}, Interaction=Default`, width: 280, height: 260, x: value === "On" ? 300 : 0,
        componentPropertyValues: { Open: value, Interaction: "Default" },
      });
      const trigger = graph.createNode("FRAME", layout.id, {
        name: "Trigger", x: 68, width: 144, height: 48, cornerRadius: 10,
        componentPropertyReferences: slot("target"), fills: solid(28, 35, 60),
      });
      label(trigger, "Account");
      if (value === "Off" && !replacedChild) continue;
      const panel = graph.createNode("FRAME", layout.id, {
        name: "Panel", y: 64, width: 280, height: 184, cornerRadius: 16,
        componentPropertyReferences: slot("panel"), fills: solid(206, 215, 244), visible: false,
      });
      const child = { name: "Network", x: 20, y: 12 };
      if (value === "Off") {
        // This child has no trigger. The open layout replaces it at the same path.
        graph.createInstance(closed.id, panel.id, child);
      } else if (replacedChild) {
        const frame = graph.createNode("FRAME", panel.id, { ...child, width: 240, height: 160 });
        graph.createInstance(toggle[0].id, frame.id, { name: "Wi-Fi", x: 72, y: 56 });
      } else {
        const initiallyClosed = dialogChild || fixture === "dialog-closed-popover";
        graph.createInstance(initiallyClosed ? closed.id : opened.id, panel.id, child);
      }
    }
    graph.createInstance(graph.getChildren(parent.id)[0].id, root.id, { x: 80, y: 12 });
    return graph;
  }
  const instance = graph.createInstance(initiallyOpen ? opened.id : closed.id, root.id, { x: 100, y: 60 });
  if (nested) {
    // The next tab stop sits directly beneath the open panel's Switch.
    graph.updateNode(root.id, { layoutMode: "HORIZONTAL", itemReverseZIndex: true });
    graph.updateNode(instance.id, { layoutPositioning: "ABSOLUTE" });
    const sibling = graph.createInstance(toggle[1].id, root.id, { name: "Sibling", x: 228, y: 148 });
    graph.updateNode(sibling.id, { layoutPositioning: "ABSOLUTE" });
  }
  return graph;
}

function networkSelect(graph, page, slot) {
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: "Select", y: 820, width: 520, height: 176,
    componentPropertyDefinitions: [
      { id: "Open", name: "Open", type: "VARIANT", defaultValue: "Off", variantOptions: ["Off", "On"] },
      { id: "value", name: "Value", type: "TEXT", defaultValue: "Choose a network" },
    ],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind: "select", booleans: { open: { propertyId: "Open", off: "Off", on: "On" } },
    parts: { trigger: "picker", content: "list", viewport: "items" },
    texts: { value: { propertyId: "value" } }, numbers: {},
  }) });
  function text(parent, name, y, height, size = 16, references = []) {
    graph.createNode("TEXT", parent.id, {
      name, text: name, x: 12, y, width: 216, height, fontFamily: "Inter", fontSize: size,
      textAlignVertical: "CENTER", fills: solid(28, 35, 60), componentPropertyReferences: references,
    });
  }
  const [closed] = ["Off", "On"].map((value, index) => {
    const component = graph.createNode("COMPONENT", set.id, {
      name: "Open=" + value, x: 10 + index * 256, y: 8, width: 240, height: 40,
      clipsContent: false, componentPropertyValues: { Open: value },
    });
    const trigger = graph.createNode("FRAME", component.id, {
      name: "Trigger", width: 240, height: 40, cornerRadius: 8, fills: solid(230, 232, 255),
      componentPropertyReferences: slot("picker"),
    });
    text(trigger, "Choose a network", 0, 40, 16, [{ propertyId: "value", field: "TEXT" }]);
    graph.createNode("RECTANGLE", trigger.id, {
      name: "Chevron", x: 213, y: 16, width: 8, height: 8, rotation: 45,
      fills: [], strokes: [{ ...solid(28, 35, 60)[0], weight: 2 }], strokeRightWeight: 2, strokeBottomWeight: 2,
    });
    if (index) {
      const list = graph.createNode("FRAME", component.id, {
        name: "Networks", y: 46, width: 240, height: 108, cornerRadius: 8, fills: solid(255, 255, 255),
        componentPropertyReferences: slot("list"),
      });
      text(list, "AVAILABLE NETWORKS", 0, 32, 12);
      const viewport = graph.createNode("FRAME", list.id, {
        name: "Viewport", y: 32, width: 240, height: 72, componentPropertyReferences: slot("items"),
      });
      // An option can itself be a control instance. Its listing role wins.
      const studio = graph.createNode("COMPONENT", page.id, {
        name: "Studio", y: 1020, width: 240, height: 36, fills: solid(255, 255, 255),
      });
      graph.updateNode(studio.id, { pluginData: withBehaviour(studio, {
        kind: "button", booleans: {}, parts: {}, texts: {}, numbers: {},
      }) });
      text(studio, "Studio", 0, 36);
      graph.createInstance(studio.id, viewport.id, { name: "Studio" });
      text(viewport, "Guest", 36, 36);
    }
    return component;
  });
  return closed;
}

function dialogDocument(generateId, fixture) {
  const graph = new SceneGraph(generateId);
  const [page] = graph.getPages();
  const slot = propertyId => [{ field: "SLOT_CONTENT", propertyId }];
  const empty = fixture === "empty-dialog";
  const initiallyOpen = fixture === "open-dialog-select";
  const picker = (initiallyOpen || fixture === "dialog-select") && networkSelect(graph, page, slot);
  function label(parent, text, size = 16) {
    graph.createNode("TEXT", parent.id, {
      name: "Label", text, fontFamily: "Inter", fontSize: size, width: parent.width, height: parent.height,
      textAlignHorizontal: "CENTER", textAlignVertical: "CENTER", fills: solid(255, 255, 255),
    });
  }
  const toggles = variants(graph, page, "switch", 380, "Checked", {
    Off: [90, 100, 114], On: [30, 175, 112],
  }, { booleans: { value: { propertyId: "Checked", off: "Off", on: "On" } } });
  toggles.forEach((variant, index) => label(variant, index ? "On" : "Off"));
  // Lifting the panel out of its themed ancestor must preserve its bound fill.
  const dark = solid(28, 35, 60);
  graph.addCollection({ id: "900:1", name: "Theme", defaultModeId: "900:2", variableIds: [],
    modes: [{ modeId: "900:2", name: "Light" }, { modeId: "900:3", name: "Dark" }] });
  graph.addVariable({ id: "900:4", name: "Panel", type: "COLOR", collectionId: "900:1",
    valuesByMode: { "900:2": solid(255, 255, 255)[0].color, "900:3": dark[0].color },
    description: "", hiddenFromPublishing: false });
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: "Dialog", y: 500, width: 720, height: 296,
    componentPropertyDefinitions: [{ id: "Open", name: "Open", type: "VARIANT",
      defaultValue: "Off", variantOptions: ["Off", "On"] }],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind: "dialog", booleans: { open: { propertyId: "Open", off: "Off", on: "On" } },
    parts: { trigger: "launch", content: "panel", title: "heading", description: "summary" },
    texts: {}, numbers: {},
  }) });
  const [closed, opened] = ["Off", "On"].map((value, index) => {
    const component = graph.createNode("COMPONENT", set.id, {
      name: "Open=" + value, x: 12 + index * 356, y: 12, width: 336, height: 268,
      componentPropertyValues: { Open: value },
    });
    const trigger = graph.createNode("FRAME", component.id, {
      name: "Trigger", x: 96, width: 144, height: 48, cornerRadius: 10,
      componentPropertyReferences: slot("launch"), fills: solid(72, 66, 210),
    });
    label(trigger, "Connections");
    if (!index) return component;
    const panel = graph.createNode("FRAME", component.id, {
      name: "Panel", y: 64, width: 336, height: empty ? 96 : picker ? 240 : 204, cornerRadius: 16,
      componentPropertyReferences: slot("panel"), fills: dark, visible: false,
    });
    graph.bindVariable(panel.id, "fills/0/color", "900:4");
    label(graph.createNode("FRAME", panel.id, { name: "Title", y: 14, width: 336, height: 32,
      componentPropertyReferences: slot("heading") }), "Network", 22);
    label(graph.createNode("FRAME", panel.id, { name: "Description", y: 46, width: 336, height: 26,
      componentPropertyReferences: slot("summary") }), picker ? "Connect to Wi-Fi" : "Choose your connections");
    if (picker) {
      if (initiallyOpen) graph.createInstance(toggles[0].id, panel.id, { name: "Before", x: 0, y: 8 });
      graph.createInstance(picker.id, panel.id, { name: "Wi-Fi network", x: 48, y: 76 });
      if (initiallyOpen) graph.createInstance(toggles[0].id, panel.id, { name: "After", x: 240, y: 8 });
    } else if (!empty) {
      for (const [i, name] of ["Wi-Fi", "Bluetooth"].entries()) {
        const y = 82 + i * 56;
        label(graph.createNode("FRAME", panel.id, { name, y, width: 176, height: 48 }), name);
        graph.createInstance(toggles[0].id, panel.id, { name, x: 202, y });
      }
    }
    return component;
  });
  const root = graph.createNode("FRAME", page.id, {
    name: "Dialog stage", width: 540, height: 340, fills: solid(245, 247, 255),
  });
  const theme = graph.createNode("FRAME", root.id, { name: "Theme", width: 336, height: 268,
    x: 102, y: 32, variableModes: { "900:1": "900:3" } });
  graph.createInstance(initiallyOpen ? opened.id : closed.id, theme.id);
  // The later sibling must paint behind the panel and cannot receive a backdrop press.
  if (!empty) graph.createInstance(toggles[0].id, root.id, { name: "Behind", x: 36, y: 178 });
  return graph;
}

function tooltipDocument(generateId, nested) {
  const graph = new SceneGraph(generateId);
  const [page] = graph.getPages();
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: "Tooltip", y: 280, width: 390, height: 144,
    componentPropertyDefinitions: [{ id: "Open", name: "Open", type: "VARIANT",
      defaultValue: "Off", variantOptions: ["Off", "On"] }],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind: "tooltip", booleans: { open: { propertyId: "Open", off: "Off", on: "On" } },
    parts: { trigger: "target", content: "hint" }, texts: {}, numbers: {},
  }) });
  const slot = propertyId => [{ field: "SLOT_CONTENT", propertyId }];
  const [enabled, , disabled] = nested ? variants(graph, page, "button", 470, "Interaction", {
    Default: [48, 80, 180], Hover: [40, 140, 220], Disabled: [110, 110, 110],
  }, { states: { propertyId: "Interaction", rest: "Default", hover: "Hover", disabled: "Disabled" } }) : [];
  const button = nested === "disabled" ? disabled : enabled;
  const [closed] = ["Off", "On"].map((value, index) => {
    const component = graph.createNode("COMPONENT", set.id, {
      name: "Open=" + value, x: 12 + index * 192, y: 12, width: 176, height: 120,
      componentPropertyValues: { Open: value },
    });
    const changesTrigger = nested === "moved" || nested === "leaving";
    const holdsShare = nested === "moved" ? value === "On" : nested === "leaving" ? value === "Off" : true;
    const trigger = graph.createNode("FRAME", component.id, {
      name: changesTrigger && holdsShare ? "Share frame" : "Trigger",
      x: 28, y: 64, width: 120, height: 44, cornerRadius: 10,
      componentPropertyReferences: slot("target"), fills: solid(72, 66, 210),
    });
    function label(frame, text) {
      graph.createNode("TEXT", frame.id, {
        name: "Label", text, fontFamily: "Inter", fontSize: 16, width: frame.width, height: frame.height,
        textAlignHorizontal: "CENTER", textAlignVertical: "CENTER", fills: solid(255, 255, 255),
      });
    }
    if (button && holdsShare)
      graph.createInstance(button.id, trigger.id, { name: "Share", x: nested === "offscreen" ? 2400 : 12 });
    else label(trigger, "Export");
    if (!holdsShare) {
      const other = graph.createNode("FRAME", component.id, {
        name: "Share frame", y: 4, width: 120, height: 48,
      });
      graph.createInstance(button.id, other.id, { name: "Share", x: 12 });
    }
    if (value === "On" || nested) {
      const content = graph.createNode("FRAME", component.id, {
        name: value === "On" ? "Content" : "Closed hint", y: 8, width: 176, height: 42, cornerRadius: 8,
        componentPropertyReferences: slot("hint"), fills: solid(28, 35, 60), visible: false,
      });
      label(content, "Save a local copy");
    }
    return component;
  });
  const root = graph.createNode("FRAME", page.id, {
    name: "Tooltip stage", width: 390, height: 220, fills: solid(245, 247, 255),
  });
  graph.createInstance(closed.id, root.id, { x: 107, y: 50 });
  return graph;
}

if (mode === "compare") {
  async function projection(name) {
    const input = file(name);
    const { graph } = await figFormat.readDocument({ name: input.name, data: await input.arrayBuffer() });
    return graph.getPages().map(page => graph.flattenTree(page.id).map(({ node }) => {
      const { id, parentId, childIds, name, type, x, y, width, height, opacity, fills, componentId,
        componentPropertyDefinitions, componentPropertyValues, pluginData, instanceOverrides,
        visible, text, componentPropertyReferences, boundVariables, variableModes } = node;
      return { id, parentId, childIds, name, type, x, y, width, height, opacity, fills, componentId,
        componentPropertyDefinitions, componentPropertyValues, pluginData, instanceOverrides,
        visible, text, componentPropertyReferences, boundVariables, variableModes };
    }));
  }
  const original = await projection("behaviours");
  const transition = await projection("transition");
  const tooltip = await projection("tooltip");
  const popover = await projection("popover");
  for (const browser of ["chromium", "webkit"]) {
    const before = await projection(browser + "-before");
    const after = await projection(browser + "-after");
    assert.deepEqual(before, original, browser + " pre-preview FIG");
    assert.deepEqual(after, before, browser + " post-preview FIG");
    console.log("PASS", browser, "saved FIG structure, fills, component identity, properties and behaviour metadata");
    for (const when of ["before", "midpoint", "reversing"])
      assert.deepEqual(await projection(browser + "-timed-" + when), transition, browser + " " + when + " timed FIG");
    console.log("PASS", browser, "before/midpoint/reversing FIG retains authored opacity, structure and behaviour metadata");
    assert.deepEqual(await projection(browser + "-tooltip"), tooltip, browser + " open Tooltip FIG");
    console.log("PASS", browser, "open Tooltip copy retains visibility, slots, text and authored variant");
    assert.deepEqual(await projection(browser + "-popover"), popover, browser + " open Popover FIG");
    console.log("PASS", browser, "open Popover copy retains the authored panel and Switch");
    assert.deepEqual(await projection(browser + "-stacked-popover"), await projection("stacked-popover"),
      browser + " stacked Popover FIG");
    assert.deepEqual(await projection(browser + "-dialog"), await projection("dialog"), browser + " open Dialog FIG");
    console.log("PASS", browser, "open Dialog copy retains the authored panel and switches");
    assert.deepEqual(await projection(browser + "-dialog-select"), await projection("dialog-select"),
      browser + " Select choice leaves authored text, slots and variants intact");
    console.log("PASS", browser, "open Select copy retains the authored value and both overlay variants");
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
  const tooltip = tooltipDocument(() => `2:${++localId}`);
  await Bun.write(file("tooltip"), (await figFormat.writeDocument(tooltip)).data);
  for (const fixture of ["dialog", "empty-dialog", "dialog-select", "open-dialog-select"]) {
    const dialog = dialogDocument(() => `2:${++localId}`, fixture);
    await Bun.write(file(fixture), (await figFormat.writeDocument(dialog)).data);
  }
  for (const fixture of ["popover", "nested-popover", "open-popover", "unbound-popover",
    "replacement-popover", "panel-only-popover", "overflow-popover", "unreachable-popover", "static-trigger-popover",
    "replaced-child-popover", "stacked-popover", "stacked-dialog", "dialog-closed-popover", "popover-dialog"]) {
    const popover = popoverDocument(() => `2:${++localId}`, fixture);
    await Bun.write(file(fixture), (await figFormat.writeDocument(popover)).data);
  }
  for (const state of ["enabled", "disabled", "offscreen", "moved", "leaving"]) {
    const nestedTooltip = tooltipDocument(() => `2:${++localId}`, state);
    await Bun.write(file(state + "-tooltip"), (await figFormat.writeDocument(nestedTooltip)).data);
  }
}
