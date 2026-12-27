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

export function presentationSlides(graph, page, { timeline, deckOnly = false } = {}) {
  const children = id => (graph.getNode?.(id)?.childIds?.map(child => graph.getNode(child)) ??
    graph.getChildren?.(id) ?? []).filter(Boolean);
  const layers = children(page);
  const grid = layers.find(node => node.type === "SLIDE_GRID");
  const slides = grid ? children(grid.id).filter(row => row.type === "SLIDE_ROW")
    .flatMap(row => children(row.id).filter(node => node.type === "SLIDE" && node.slide?.skipped !== true))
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
