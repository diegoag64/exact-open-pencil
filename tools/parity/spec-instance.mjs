// The same local component in the reference editor and both test engines.
export function seedBadge() {
  const store = self.openPencil?.getStore();
  const graph = store?.graph ?? self.viewportTestGraph();
  const page = store?.state.currentPageId ?? graph.getPages()[0].id;
  const paint = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
  const badge = graph.createNode("COMPONENT", page, {
    name: "Badge", width: 96, height: 64, fills: [paint(0.2, 0.2, 0.8)],
  });
  const fills = [paint(1, 0.8, 0.2)];
  graph.createNode("RECTANGLE", badge.id, { x: 28, y: 26, width: 40, height: 12, fills });
  graph.createNode("RECTANGLE", badge.id, { x: 42, y: 12, width: 12, height: 40, fills });
  return '# Add item\n\n::instance{component="Badge" name="Add"}\n::\n\n::instance{component="Missing"}\n::\n';
}

export function instanceSnapshot(id) {
  const graph = self.openPencil?.getStore().graph ?? self.viewportTestGraph();
  const blocks = graph.getChildren(id);
  const [, instance, missing] = blocks;
  const component = graph.getNode(instance.componentId);
  const box = ({ x, y, width, height }) => [x, y, width, height];
  return {
    id, blockIds: blocks.map(node => node.id), types: blocks.map(node => node.type),
    component: [component?.id, component?.type, component?.name],
    name: instance.name, box: box(instance), children: graph.getChildren(instance.id).map(box),
    fallback: missing.text,
  };
}
