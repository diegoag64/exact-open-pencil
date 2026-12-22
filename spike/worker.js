import { SceneGraph } from "@open-pencil/scene-graph";

const {LayoutNode, computeLayout} = await import(new URL("./taffy.js", self.location));
const root = new LayoutNode({width: 80, height: 60});
computeLayout(root);
const graph = new SceneGraph();
const {width, height} = root.layout;
const {id} = graph.createNode("RECTANGLE", graph.getPages()[0].id,
  {x: 20, y: 20, width, height});

function publish(kind) {
  const {x, y, width, height} = graph.getNode(id);
  postMessage({kind, id, x, y, width, height});
}
onmessage = ({data: {dx, dy}}) => {
  const {x, y} = graph.getNode(id);
  graph.updateNode(id, {x: x + dx, y: y + dy});
  publish("commit");
};
publish("ready");
