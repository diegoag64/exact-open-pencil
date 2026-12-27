// Dev statuses on layers and the document's status workflow. Core owns the rules
// and the undo steps; this validates intents and projects what the panels show.
import {
  cachedStatusWorkflow, effectiveStatus, findStatusState, shownStatusState, STATUS_NODE_TYPES,
  STATUS_WORKFLOW_PRESETS, statusPlacement, statusWorkflowImpact, statusWorkflowSchema,
} from "@open-pencil/scene-graph/statuses";
import { isEqual } from "es-toolkit/predicate";
import { safeParse } from "valibot";

export const statusEdits = new Set(["setStatus", "statusWorkflow"]);

function onPage(graph, page, node) {
  for (let current = node; current && !current.internalOnly; current = graph.getNode(current.parentId))
    if (current.parentId === page) return true;
  return false;
}

const record = value => !!value && typeof value === "object" && !Array.isArray(value);

function proposal(graph, workflow, moves) {
  const parsed = safeParse(statusWorkflowSchema, workflow);
  if (!parsed.success || !record(moves)) return null;
  const next = parsed.output;
  const kept = new Set(next.states.map(state => state.id));
  for (const [from, to] of Object.entries(moves))
    if (kept.has(from) || (to !== null && !kept.has(to))) return null;
  return next;
}

// The states a new workflow drops that layers still use and `moves` gives no destination.
function unresolved(graph, next, moves) {
  const kept = new Set(next.states.map(state => state.id));
  const dropped = new Set(cachedStatusWorkflow(graph).states.map(state => state.id)
    .filter(id => !kept.has(id) && !Object.hasOwn(moves, id)));
  if (dropped.size)
    for (const node of graph.getAllNodes()) if (dropped.has(node.status)) return true;
  return false;
}

export function statusError(graph, page, intent) {
  if (intent.kind === "setStatus") {
    const { ids, state } = intent;
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) return "invalid";
    if (state !== null && (typeof state !== "string" ||
        !cachedStatusWorkflow(graph).states.some(entry => entry.id === state))) return "invalid";
    return ids.every(id => typeof id === "string" && onPage(graph, page, graph.getNode(id))) ? null : "unknown-layer";
  }
  const next = proposal(graph, intent.workflow, intent.moves);
  return next && !unresolved(graph, next, intent.moves) ? null : "invalid";
}

export function unchangedStatus(graph, intent) {
  if (intent.kind === "setStatus") return intent.ids.every(id => {
    const node = graph.getNode(id);
    return intent.state === null ? !node.status
      : node.status === intent.state || statusPlacement(graph, node) !== "ok";
  });
  if (intent.kind !== "statusWorkflow") return false;
  return isEqual(cachedStatusWorkflow(graph), safeParse(statusWorkflowSchema, intent.workflow).output) &&
    !Object.keys(intent.moves).length;
}

export function editStatus(editor, intent) {
  if (intent.kind === "setStatus") editor.setStatus(intent.ids, intent.state);
  else editor.setStatusWorkflow(safeParse(statusWorkflowSchema, intent.workflow).output, intent.moves);
}

// What a draft of the Statuses dialog would do. Every page must be loaded.
export function statusReview(graph, workflow, moves) {
  const next = proposal(graph, workflow, moves);
  if (!next) return null;
  const usage = {};
  for (const node of graph.getAllNodes())
    if (node.status) usage[node.status] = (usage[node.status] ?? 0) + 1;
  return {
    usage,
    impact: statusWorkflowImpact(graph, cachedStatusWorkflow(graph), next, moves),
    presets: structuredClone(STATUS_WORKFLOW_PRESETS),
  };
}

// Only a page child or a layer in plain sections can show a status, so the walk
// never leaves sections.
function labels(graph, page, selectable) {
  const found = [];
  const queue = [...graph.getNode(page).childIds];
  for (let i = 0; i < queue.length; i++) {
    const node = graph.getNode(queue[i]);
    if (!node?.visible || node.internalOnly) continue;
    const state = shownStatusState(graph, node);
    if (state) {
      const { x, y } = graph.getAbsolutePosition(node.id);
      found.push({ id: node.id, selectable: selectable(page, node.id), state: state.id, name: state.name, color: state.color, x, y, width: node.width });
    }
    if (node.type === "SECTION") queue.push(...node.childIds);
  }
  return found;
}

function hiddenStatus(graph, node) {
  const workflow = cachedStatusWorkflow(graph);
  let inside = graph.getNode(node.parentId);
  if (statusPlacement(graph, node) === "ancestor")
    while (inside && effectiveStatus(graph, inside) === null) inside = graph.getNode(inside.parentId);
  const state = findStatusState(workflow, node.status);
  return state && inside ? { state: state.name, inside: inside.name } : null;
}

export function projectStatuses(graph, page, selection, selectable) {
  const targets = selection.map(id => graph.getNode(id)).filter(node => node && STATUS_NODE_TYPES.has(node.type));
  const eligible = targets.filter(node => statusPlacement(graph, node) === "ok").map(node => node.id);
  const shown = targets.map(node => effectiveStatus(graph, node)).filter(Boolean);
  const stateId = shown.length === targets.length && new Set(shown).size === 1 ? shown[0] : "";
  const single = targets.length === 1 ? targets[0] : null;
  return {
    statusWorkflow: structuredClone(cachedStatusWorkflow(graph)),
    statusLabels: labels(graph, page, selectable),
    statusSelection: {
      targets: targets.map(node => node.id),
      eligible,
      state: stateId,
      mixed: !!shown.length && !stateId,
      hidden: single?.status && !shown.length ? hiddenStatus(graph, single) : null,
    },
  };
}
