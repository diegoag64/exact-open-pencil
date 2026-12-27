import { timelinePosition } from "@open-pencil/core/present";
import { animatedLayersAt, animatesUnder, motionTimeline } from "@open-pencil/scene-graph/motion";
import { layerAtRest, layerFrameAt, resolveSlideTransition, slideBuild, timedBuild, transitionFrames } from "@open-pencil/scene-graph/slides";
import { easingPosition, easingSeconds, resolveMotion } from "@open-pencil/scene-graph/variables";
import { getTextMeasurer } from "../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { withMotionLayout } from "../node_modules/@open-pencil/core/dist/layout/motion.js";
import { sampleDeckTransition } from "./presentation.mjs";

// The animated fields for which Core lays a copy of the frame out again.
const layoutFields = ["width", "height", "itemSpacing", "counterAxisSpacing", "paddingLeft", "paddingTop",
  "paddingRight", "paddingBottom", "gridRowGap", "gridColumnGap"];

// A scrub of a top-level frame's timeline, as Core's playhead reads it: time is
// held to the timeline rather than looped, and the document is only read.
export function sampleMotion(graph, page, frameId, time, resizesText) {
  const frame = graph.getNode(frameId);
  if (!frame || frame.parentId !== page) return { reason: "unknown-layer" };
  return sampleFrameMotion(graph, frame, time, resizesText);
}

export function sampleFrameMotion(graph, frame, time, resizesText) {
  if (!Number.isFinite(time)) return { reason: "invalid" };
  const frameId = frame.id;
  const { duration } = motionTimeline(frame);
  const at = Math.min(Math.max(time, 0), duration);
  const animated = animatedLayersAt(graph, frameId, at);
  if (!getTextMeasurer() && resizesText(frameId) &&
      [...animated.values()].some(layer => layoutFields.some(field => field in layer.fields))) {
    return { reason: "unmeasured-text" };
  }
  const layers = [...withMotionLayout(graph, [frameId], animated)].map(([id, layer]) => ({ id, ...layer }));
  return { frameId, time: at, duration, layers: structuredClone(layers) };
}

// The build clock starts when the slide enters or the last click starts its step.
export function sampleSlideBuild(graph, slideId, input) {
  const { clicks, time } = input ?? {};
  if (!Number.isSafeInteger(clicks) || clicks < 0 || !Number.isFinite(time)) return { reason: "invalid" };
  const steps = timedBuild(graph, slideId);
  const automatic = steps[0]?.onClick === false ? 1 : 0;
  const clickCount = steps.length - automatic;
  if (clicks > clickCount) return { reason: "invalid" };
  const current = clicks + automatic - 1;
  const at = Math.max(time, 0);
  const layers = steps.flatMap((step, index) => step.layers.map(({ id, step: { animation }, start, seconds }) => {
    const elapsed = at - start;
    let frame;
    if (index !== current || elapsed <= 0 || elapsed >= seconds) {
      frame = layerAtRest(animation, index < current || (index === current && elapsed > 0));
    } else {
      const { easing } = resolveMotion(graph, animation, id);
      frame = layerFrameAt(animation, easing, elapsed, seconds);
    }
    return { id, ...frame };
  }));
  return { clicks, clickCount, time: at, layers };
}

export function resolvePresentationTransition(graph, slide) {
  const transition = resolveSlideTransition(graph, slide);
  return transition && { ...transition, seconds: easingSeconds(transition.easing, transition.duration) };
}

// At departure, elapsed is time since the outgoing slide appeared and played
// counts settled build steps, including its automatic first step, if played.
export function sampleSlideTransition(graph, page, fromSlideId, time, resizesText, options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) return { reason: "invalid" };
  const { outgoingElapsed = 0, outgoingBuildPlayed, outgoingTimelineTime, outgoingTimelinePlaying = false } = options;
  if (!Number.isFinite(outgoingElapsed) || outgoingElapsed < 0 ||
      (outgoingTimelineTime !== undefined && (!Number.isFinite(outgoingTimelineTime) || outgoingTimelineTime < 0)) ||
      typeof outgoingTimelinePlaying !== "boolean" ||
      (outgoingBuildPlayed !== undefined && (!Number.isSafeInteger(outgoingBuildPlayed) || outgoingBuildPlayed < 0)))
    return { reason: "invalid" };
  const sample = sampleDeckTransition(graph, page, fromSlideId, time, {
    resolve: slide => resolvePresentationTransition(graph, slide),
    frames: ({ style, easing, duration }, at) => transitionFrames(style, easingPosition(easing, at, duration)),
  });
  if (sample.reason) return sample;
  const outgoingBuild = slideBuild(graph, fromSlideId);
  const played = outgoingBuildPlayed ?? outgoingBuild.length;
  if (played > outgoingBuild.length) return { reason: "invalid" };
  const motion = [], layers = [];
  function addOverlays(id, build, played, elapsed, timelineTime) {
    if (!Number.isFinite(elapsed)) return { reason: "invalid" };
    if (animatesUnder(graph, id)) {
      const frame = graph.getNode(id);
      const timeline = motionTimeline(frame);
      const at = timelineTime === undefined ? timelinePosition(timeline, elapsed) : outgoingTimelinePlaying
        ? timelinePosition({ ...timeline, autoplay: true }, timelineTime + sample.time) : timelineTime;
      const held = sampleFrameMotion(graph, frame, at, resizesText);
      if (held.reason) return held;
      for (const layer of held.layers) motion.push(layer);
    }
    for (const [index, step] of build.entries())
      for (const { id, animation } of step.layers) layers.push({ id, ...layerAtRest(animation, index < played) });
  }
  if (sample.time < sample.duration) {
    const outgoing = addOverlays(fromSlideId, outgoingBuild, played, outgoingElapsed + sample.time, outgoingTimelineTime);
    if (outgoing) return outgoing;
  }
  const incoming = addOverlays(sample.toSlideId, slideBuild(graph, sample.toSlideId), 0, 0);
  return incoming ?? { ...sample, motion, layers };
}
