export function slideNotesTarget(graph, page, id) {
  const node = graph.getNode(id);
  if (node?.type !== "SLIDE") return null;
  if (node.parentId === page) return node;
  const row = graph.getNode(node.parentId);
  const grid = row?.type === "SLIDE_ROW" && graph.getNode(row.parentId);
  return grid?.type === "SLIDE_GRID" && grid.parentId === page ? node : null;
}

export function speakerNotes(node) {
  return typeof node.slide?.notes === "string" ? node.slide.notes : typeof node.notes === "string" ? node.notes : "";
}

function children(graph, id) {
  return (graph.getNode?.(id)?.childIds?.map(child => graph.getNode(child)) ??
    graph.getChildren?.(id) ?? []).filter(Boolean);
}

function gridRows(graph, grid) {
  return children(graph, grid.id).filter(row => row.type === "SLIDE_ROW")
    .map(row => children(graph, row.id).filter(node => node.type === "SLIDE"));
}

export function emptyDeckTarget(graph, page) {
  if (graph.documentKind !== "slides") return null;
  const layers = children(graph, page);
  if (layers.some(node => node.type === "SLIDE" ||
    (node.type === "SLIDE_GRID" && gridRows(graph, node).some(row => row.length)))) return null;
  return layers.find(node => node.type === "SLIDE_GRID") ?? graph.getNode(page);
}

export function deckSlideTarget(graph, page, id) {
  if (graph.documentKind !== "slides") return null;
  const node = slideNotesTarget(graph, page, id);
  const row = node && graph.getNode(node.parentId);
  const grid = children(graph, page).find(node => node.type === "SLIDE_GRID");
  return grid && row?.type === "SLIDE_ROW" && row.parentId === grid.id ? node : null;
}

// Project section anchors once per deck, including empty sections. A manual
// insertion may have to move every sibling at or below the chosen height.
export function deckRowTargets(graph, page, editable = () => true) {
  if (graph.documentKind !== "slides") return [];
  const grid = children(graph, page).find(node => node.type === "SLIDE_GRID");
  if (!grid || grid.locked) return [];
  const siblings = children(graph, grid.id);
  const protectedRow = row => row.locked || !editable(row.id);
  let lockedY = -Infinity;
  if (grid.layoutMode === "NONE") {
    for (const row of siblings) if (protectedRow(row)) lockedY = Math.max(lockedY, row.y);
  }
  return siblings.filter(row => row.type === "SLIDE_ROW").flatMap((row, index) =>
    protectedRow(row) || row.y <= lockedY ? [] : [{ id: row.id, name: row.name, rowNumber: index + 1 }]);
}

export function deckSlideEditorRows(graph, page, editable = () => true) {
  if (graph.documentKind !== "slides") return [];
  const grid = children(graph, page).find(node => node.type === "SLIDE_GRID");
  if (!grid) return [];
  // Keep empty rows and protected positions so moves cannot jump over them.
  const rows = gridRows(graph, grid).map(slides => slides.map(node => editable(node.id) ? node : null));
  return rows.flatMap((entries, rowIndex) => {
    const rowEnd = offset => {
      const last = rows[rowIndex + offset]?.at(-1);
      return last && !graph.getNode(last.parentId)?.locked ? last : null;
    };
    return entries.flatMap((node, index) => {
      if (!node) return [];
      const neighbor = other => other && !node.locked && !other.locked ? other.id : null;
      const locked = grid.locked || graph.getNode(node.parentId)?.locked;
      return [{ id: node.id, name: node.name, width: node.width, height: node.height,
        skipped: node.slide?.skipped === true, notes: speakerNotes(node), canResize: !locked && !node.locked,
        rowId: node.parentId, rowNumber: rowIndex + 1, previousRowEndId: locked ? null : neighbor(rowEnd(-1)),
        nextRowEndId: locked ? null : neighbor(rowEnd(1)),
        onlySlide: entries.length === 1, canInsertRow: !locked && !node.locked,
        canMoveToNewRow: !locked && !node.locked && (entries.length > 1 || rowIndex < rows.length - 1),
        earlierId: neighbor(entries[index - 1]), laterId: neighbor(entries[index + 1]) }];
    });
  });
}

export function presentationSlides(graph, page, { timeline, deckOnly = false } = {}) {
  const layers = children(graph, page);
  const grid = layers.find(node => node.type === "SLIDE_GRID");
  const slides = grid ? gridRows(graph, grid).flat().filter(node => node.slide?.skipped !== true)
    : deckOnly ? [] : layers.filter(node => (node.type === "FRAME" || node.type === "SLIDE") &&
      !node.skipped && !node.slideSkipped && !node.slide?.skipped && node.visible !== false);
  return slides.map((node, index) => {
    const { duration, autoplay = true, loop = true } = (timeline ? timeline(node) : node.timeline) ?? {};
    const notes = speakerNotes(node);
    return { id: node.id, name: node.name, index, slideNumber: index + 1,
      duration: Number.isFinite(duration) ? Math.max(0, duration) : 0, autoplay, loop, ...(notes && { notes }) };
  });
}

export function sampleDeckTransition(graph, page, fromSlideId, time, { resolve, frames }) {
  if (typeof fromSlideId !== "string" || !Number.isFinite(time) || time < 0) return { reason: "invalid" };
  const slides = presentationSlides(graph, page, { deckOnly: true });
  if (!slides.length) return { reason: "no-slides" };
  const index = slides.findIndex(slide => slide.id === fromSlideId);
  if (index < 0) return { reason: "unknown-slide" };
  const from = slides[index], to = slides[index + 1];
  if (!to) return { reason: "no-next-slide" };
  const transition = resolve(graph.getNode(from.id));
  const duration = transition && transition.style !== "NONE" && transition.seconds > 0 ? transition.seconds : 0;
  const at = Math.min(time, duration);
  let drawn;
  if (at < duration) {
    const { from: outgoing, to: incoming, above } = frames(transition, at);
    const first = { id: from.id, frame: { ...outgoing } };
    const second = { id: to.id, frame: { ...incoming } };
    drawn = above === "to" ? [first, second] : [second, first];
  } else {
    drawn = [{ id: to.id, frame: { x: 0, y: 0, opacity: 1, dim: 0 } }];
  }
  return { fromSlideId, toSlideId: to.id, slideIndex: to.index, slideNumber: to.slideNumber, slideCount: slides.length,
    time: at, duration, slides: drawn };
}

export function createPresentationSession(graph, page, { sample, timeline } = {}) {
  const ordered = presentationSlides(graph, page, { timeline });
  let active = false, slideIndex = 0, time = 0;
  const slides = () => ordered.map(slide => ({ ...slide }));
  const state = () => ({
    active, slideIndex, slideNumber: active ? slideIndex + 1 : 0, slideCount: ordered.length, time,
    slide: active ? { ...ordered[slideIndex] } : null,
  });
  function goTo(index) {
    if (!active) return { reason: "inactive" };
    if (!Number.isFinite(index)) return { reason: "invalid" };
    slideIndex = Math.min(Math.max(0, Math.trunc(index)), ordered.length - 1);
    time = 0;
    return state();
  }
  return {
    slides,
    state,
    start(slideIndex = 0) {
      if (!ordered.length) return { reason: "no-slides" };
      if (!Number.isFinite(slideIndex)) return { reason: "invalid" };
      active = true;
      return goTo(slideIndex);
    },
    next: () => goTo(slideIndex + 1),
    prev: () => goTo(slideIndex - 1),
    goTo,
    seek(clock) {
      if (!active) return { reason: "inactive" };
      if (!Number.isFinite(clock)) return { reason: "invalid" };
      const slide = ordered[slideIndex];
      const at = Math.min(Math.max(0, clock), slide.duration);
      const result = sample?.(slide.id, at);
      if (result?.reason) return result;
      time = at;
      return { ...state(), sample: result ?? null };
    },
    close() {
      active = false;
      slideIndex = time = 0;
      return state();
    },
  };
}
