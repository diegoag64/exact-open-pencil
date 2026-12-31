export function tokenSnapshot(id) {
  // Evaluated in the reference page, the web worker and the background native engine.
  const graph = self.openPencil?.getStore().graph ?? self.viewportTestGraph();
  const collection = graph.getLiveCollections().find(item => item.name === "Theme");
  if (!collection) throw new Error("Missing Theme collection");
  const variable = [...graph.variables.values()].find(item => item.name === "colors/accent" && !item.deleted);
  const rgba = ({ r, g, b, a }) => [r, g, b, a].map(value => Math.round(value * 255));
  const color = fill => fill?.type === "SOLID" ? rgba({ ...fill.color, a: fill.opacity }) : null;
  const blocks = graph.getChildren(id);
  const [paragraph, table] = blocks.slice(-2);
  return {
    collectionId: collection.id, modeId: collection.defaultModeId, variableId: variable?.id ?? null,
    blockIds: blocks.map(node => node.id),
    value: variable ? rgba(variable.valuesByMode[collection.defaultModeId]) : null,
    headings: blocks.slice(0, -2).map(node => [node.type, node.text]),
    text: paragraph.text,
    runs: paragraph.styleRuns.map(({ start, length, style }) =>
      [start, length, style.boundVariables?.characters, color(style.fills?.[0])]),
    rows: graph.getChildren(table.id).map(row => graph.getChildren(row.id).map(cell => {
      const content = graph.getChildren(cell.id);
      const swatch = content.find(node => node.type === "RECTANGLE");
      return [content.find(node => node.type === "TEXT").text, color(swatch?.fills[0])];
    }))
  };
}
