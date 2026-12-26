// Core's paragraph enables small caps implicitly, but its glyph bounds use
// only explicit features. Mirror the paragraph on a measurement-only copy.
export function measureInk(renderer, node) {
  const small = value => value === "SMALL_CAPS" || value === "SMALL_CAPS_FORCED";
  if (!small(node.textCase) && !node.styleRuns.some(run => small(run.style.textCase)))
    return renderer.measureTextInk(node);
  function features(style) {
    const value = style.textCase ?? node.textCase;
    const own = style.fontFeatures ?? node.fontFeatures;
    if (!small(value)) return own;
    const tags = value === "SMALL_CAPS" ? ["SMCP"] : ["SMCP", "C2SC"];
    return [...own.filter(f => !tags.includes(f.tag.toUpperCase())), ...tags.map(tag => ({ tag, enabled: true }))];
  }
  return renderer.measureTextInk({
    ...node, fontFeatures: features(node),
    styleRuns: node.styleRuns.map(run => ({
      ...run, style: { ...run.style, fontFeatures: features(run.style) },
    })),
  });
}

export function alignedInk(ink) {
  return ink && { minX: Math.floor(ink.minX), minY: Math.floor(ink.minY),
    maxX: Math.ceil(ink.maxX), maxY: Math.ceil(ink.maxY) };
}
