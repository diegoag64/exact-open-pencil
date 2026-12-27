import { animatedLayersAt, motionTimeline } from "@open-pencil/scene-graph/motion";
import { getTextMeasurer } from "../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { withMotionLayout } from "../node_modules/@open-pencil/core/dist/layout/motion.js";

// The animated fields for which Core lays a copy of the frame out again.
const layoutFields = ["width", "height", "itemSpacing", "counterAxisSpacing", "paddingLeft", "paddingTop",
  "paddingRight", "paddingBottom", "gridRowGap", "gridColumnGap"];

// A scrub of a top-level frame's timeline, as Core's playhead reads it: time is
// held to the timeline rather than looped, and the document is only read.
export function sampleMotion(graph, page, frameId, time, resizesText) {
  const frame = graph.getNode(frameId);
  if (frame?.parentId !== page) return { reason: "unknown-layer" };
  if (!Number.isFinite(time)) return { reason: "invalid" };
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
