export function tokenSnapshot(id) {
  // Evaluated in the reference page, the web worker and the background native engine.
  const graph = self.openPencil?.getStore().graph ?? self.viewportTestGraph();
  const collection = [...graph.variableCollections.values()].find(item => item.name === "Theme");
  const variable = [...graph.variables.values()].find(item => item.name === "colors/accent" && !item.deleted);
  const color = fill => fill?.type === "SOLID"
    ? [fill.color.r, fill.color.g, fill.color.b, fill.opacity].map(value => Math.round(value * 255)) : null;
  const blocks = graph.getChildren(id);
  const [, paragraph, table] = blocks;
  return {
    collectionId: collection.id, modeId: collection.defaultModeId, variableId: variable?.id ?? null,
    blockIds: blocks.map(node => node.id),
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
