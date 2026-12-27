export function presentationSlides(graph, page, { timeline } = {}) {
  const children = id => (graph.getNode?.(id)?.childIds?.map(child => graph.getNode(child)) ??
    graph.getChildren?.(id) ?? []).filter(Boolean);
  const layers = children(page);
  const grid = layers.find(node => node.type === "SLIDE_GRID");
  const slides = grid ? children(grid.id).filter(row => row.type === "SLIDE_ROW")
    .flatMap(row => children(row.id).filter(node => node.type === "SLIDE" && node.slide?.skipped !== true))
    : layers.filter(node => (node.type === "FRAME" || node.type === "SLIDE") &&
      !node.skipped && !node.slideSkipped && !node.slide?.skipped && node.visible !== false);
  return slides.map((node, index) => {
    const { duration, autoplay = true, loop = true } = (timeline ? timeline(node) : node.timeline) ?? {};
    return { id: node.id, name: node.name, index, slideNumber: index + 1,
      duration: Number.isFinite(duration) ? Math.max(0, duration) : 0, autoplay, loop };
  });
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
