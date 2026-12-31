import { SceneGraph } from "@open-pencil/scene-graph";
import { withBehaviour } from "@open-pencil/scene-graph/behaviours";
import { easingPreset } from "@open-pencil/scene-graph/variables";

export function behaviourTransitionDocument(generateId) {
  const graph = new SceneGraph(generateId);
  const [page] = graph.getPages();
  const black = [{ type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }];
  const transition = { duration: 0.4, easing: easingPreset("OUT_CUBIC") };
  const set = graph.createNode("COMPONENT_SET", page.id, {
    name: "Fade Switch", x: 160, width: 132, height: 48,
    componentPropertyDefinitions: [{ id: "Checked", name: "Checked", type: "VARIANT",
      defaultValue: "Off", variantOptions: ["Off", "On"] }],
  });
  graph.updateNode(set.id, { pluginData: withBehaviour(set, {
    kind: "switch", booleans: { value: { propertyId: "Checked", off: "Off", on: "On" } },
    texts: {}, numbers: {}, parts: {}, transition,
  }) });
  const variants = ["Off", "On"].map((value, index) => {
    const component = graph.createNode("COMPONENT", set.id, {
      name: "Checked=" + value, x: index * 68, width: 64, height: 48,
      componentPropertyValues: { Checked: value },
    });
    graph.createNode("RECTANGLE", component.id, {
      name: "Thumb", x: 16, y: 8, width: 32, height: 32, opacity: index ? 1 : 0.25, fills: black,
    });
    return component;
  });
  const root = graph.createNode("FRAME", page.id, { name: "Transition stage", x: 12, y: 10, width: 112, height: 76 });
  const control = graph.createInstance(variants[0].id, root.id, { name: "Switch", x: 24, y: 14 });
  return { graph, page, root, control, set, transition };
}
