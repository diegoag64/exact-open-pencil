import {
  BOARD_TOOLS,
  BOARD_TOOL_SHORTCUTS,
  EDIT_VIEW,
  NO_HOST_RESTRICTIONS,
  TOOL_SHORTCUTS,
  createEditor,
  figJamToolbarKind,
  resolveEditorProfile,
} from "@open-pencil/core";
import { withTextMeasurer } from "../../node_modules/@open-pencil/core/dist/layout/text/measurement.js";
import { SceneGraph } from "@open-pencil/scene-graph";
import { createConnector, layoutConnector } from "@open-pencil/scene-graph/connectors";
import { figJamColor } from "@open-pencil/scene-graph/figjam";
import { boardProfile, selectionBoardToolbar, shortcutTool } from "../../engine/boards.mjs";
import { findDocumentReader, readDocument, writeDocument } from "../../engine/formats.mjs";
import { receive } from "../../engine/projection.mjs";
import { bindDocument, replay, selectedTextTarget } from "../../engine/session.mjs";

const undo = { kind: "undo" };
const redo = { kind: "redo" };
const round = n => Math.round(n * 100) / 100;
const roundColor = c => c ? { r: Math.fround(c.r), g: Math.fround(c.g), b: Math.fround(c.b), a: Math.fround(c.a) } : c;

function boardState(graph, normalizeIds = false) {
  const nodes = [];
  const visit = node => {
    nodes.push(node);
    graph.getChildren(node.id).forEach(visit);
  };
  graph.getPages().forEach(visit);
  const map = new Map(nodes.map((node, i) => [node.id, normalizeIds ? i : node.id]));
  const endpoint = end => end ? {
    nodeId: end.nodeId ? map.get(end.nodeId) : undefined,
    magnet: end.magnet,
    position: end.position ? { x: round(end.position.x), y: round(end.position.y) } : undefined,
  } : null;
  return {
    documentKind: graph.documentKind,
    nodes: nodes.map(node => ({
      id: map.get(node.id),
      parent: map.get(node.parentId),
      type: node.type,
      name: node.name,
      visible: node.visible,
      box: [round(node.x), round(node.y), round(node.width), round(node.height)],
      shapeWithTextType: node.shapeWithTextType,
      fills: node.fills.map(({ type, color, opacity, visible }) => ({ type, color: roundColor(color), opacity: Math.fround(opacity), visible })),
      strokes: node.strokes.map(({ type, color, opacity, visible, weight }) => ({ type, color: roundColor(color), opacity: Math.fround(opacity), visible, weight })),
      dashPattern: node.dashPattern,
      fontSize: node.fontSize,
      connectorLineType: node.connectorLineType,
      connectorStartCap: node.connectorStartCap,
      connectorEndCap: node.connectorEndCap,
      connectorStart: endpoint(node.connectorStart),
      connectorEnd: endpoint(node.connectorEnd),
    })),
  };
}

export function boardCases(test, equal, ids, send, reject) {
  test("typed board shorthand converts the caret paragraph in its own undo and replay step", () => {
    const setup = () => {
      const graph = new SceneGraph(ids());
      graph.documentKind = "board";
      const page = graph.getPages()[0].id;
      const label = (text, props = {}) => graph.createNode("TEXT", page, {
        text, width: 240, height: 80, textAutoResize: "NONE", ...props,
      });
      const lines = ["-", "*", "1.", "[]", "[ ]", "[x]"].map(prefix => label("Intro\n" + prefix + "Done", {
        styleRuns: [{ start: 6 + prefix.length, length: 4, style: { italic: true } }],
      }));
      const bullet = label("[]", { textParagraphs: [{ listType: "UNORDERED", indentation: 2 }] });
      const literal = label("text ");
      const locked = label("- ", { locked: true });
      const offPage = graph.createNode("TEXT", graph.addPage("Other").id, { text: "- " });
      return { graph, lines, bullet, literal, locked, offPage };
    };
    const state = ({ text, textParagraphs, styleRuns }) => ({ text, textParagraphs, styleRuns });
    const { graph, lines, bullet, literal, locked, offPage } = setup();
    const session = bindDocument("list-shorthand", graph);
    try {
      const view = session.attach("writer");
      const shorthand = (node, caret) => ({ kind: "boardListShorthand", id: node.id, caret });
      const types = ["UNORDERED", "UNORDERED", "ORDERED", "CHECKLIST", "CHECKLIST", "CHECKLIST"];
      for (const [i, node] of lines.entries()) {
        const tail = node.text.indexOf("Done");
        const typed = { kind: "replaceText", id: node.id, start: tail, end: tail, text: " ",
          textSession: "editing", typing: "typing" };
        send(view, typed);
        const before = state(node);
        const request = view.request(shorthand(node, tail + 1));
        const reply = view.apply(request);
        equal([reply.reason, reply.caret, reply.undo], [undefined, 6, "Turn into list"]);
        equal(view.apply(request), reply);
        const expected = {
          text: "Intro\nDone",
          textParagraphs: [{ listType: "NONE", indentation: 0 },
            { listType: types[i], indentation: 1, ...(i === 5 && { checked: true }) }],
          styleRuns: [{ start: 6, length: 4, style: { italic: true } }],
        };
        equal(state(node), expected);
        if (i === 5) {
          const unchecked = structuredClone(state(node));
          delete unchecked.textParagraphs[1].checked;
          let caught = false;
          try {
            equal(unchecked, expected);
          } catch {
            caught = true;
          }
          equal(caught, true);
        }
        send(view, undo);
        equal(state(node), before);
        send(view, undo);
        equal(node.text, before.text.slice(0, tail) + before.text.slice(tail + 1));
        send(view, redo);
        send(view, redo);
        equal(state(node), expected);
      }
      send(view, { kind: "replaceText", id: bullet.id, start: 2, end: 2, text: " " });
      equal(send(view, shorthand(bullet, 3)).caret, 0);
      equal(state(bullet), { text: "", textParagraphs: [{ listType: "CHECKLIST", indentation: 2 }], styleRuns: [] });
      send(view, { kind: "replaceText", id: bullet.id, start: 0, end: 0, text: "First\nNext" });
      equal(bullet.textParagraphs, Array(2).fill({ listType: "CHECKLIST", indentation: 2 }));

      const before = view.snapshot();
      equal(send(view, shorthand(literal, literal.text.length)).caret, undefined);
      equal(view.snapshot(), before);
      reject(view, shorthand(literal, literal.text.length + 1), "invalid");
      reject(view, shorthand(locked, 2), "unknown-layer");
      reject(view, shorthand(offPage, 2), "unknown-layer");
      reject(session.attach("reader", "read"), shorthand(literal, 5), "forbidden");

      const fresh = setup();
      const result = replay("list-replayed", session.log(), undefined, fresh.graph);
      try {
        equal([...fresh.lines, fresh.bullet].map(state), [...lines, bullet].map(state));
      } finally {
        result.session.close();
      }
      const design = new SceneGraph(ids());
      const designLabel = design.createNode("TEXT", design.getPages()[0].id, { text: "- " });
      const designSession = bindDocument("not-a-board", design);
      try {
        const designView = designSession.attach("writer");
        equal(send(designView, shorthand(designLabel, 2)).caret, undefined);
        equal(designView.snapshot().revision, 0);
        equal(designLabel.text, "- ");
      } finally {
        designSession.close();
      }
    } finally {
      session.close();
    }
  });

  test("board and design document kinds switch shortcut meanings and tool visibility", () => {
    const designProfile = boardProfile("design");
    const jamProfile = boardProfile("board");
    const coreDesign = resolveEditorProfile({
      documentKind: "design", canvasView: EDIT_VIEW, hostRestrictions: NO_HOST_RESTRICTIONS,
    });
    const coreBoard = resolveEditorProfile({
      documentKind: "board", canvasView: EDIT_VIEW, hostRestrictions: NO_HOST_RESTRICTIONS,
    });
    equal(designProfile.tools, coreDesign.tools);
    equal(designProfile.tools, null);
    equal(jamProfile.tools, [...coreBoard.tools]);
    equal(jamProfile.tools, [...BOARD_TOOLS]);
    equal(designProfile.toolKeys, TOOL_SHORTCUTS);
    equal(jamProfile.toolKeys, BOARD_TOOL_SHORTCUTS);
    equal(designProfile.rulers, true);
    equal(jamProfile.rulers, false);
    equal(jamProfile.quickAddHandles, true);

    // Press R, S, X, F in design vs board.
    equal(shortcutTool("design", "R"), "RECTANGLE");
    equal(shortcutTool("board", "R"), "SHAPE_WITH_TEXT");
    equal(shortcutTool("design", "S"), null);
    equal(shortcutTool("board", "S"), "STICKY");
    equal(shortcutTool("design", "X"), null);
    equal(shortcutTool("board", "X"), "CONNECTOR");
    equal(shortcutTool("design", "F"), "FRAME");
    equal(shortcutTool("board", "F"), null);

    // Resulting node when pressing R in each document kind.
    const designGraph = new SceneGraph(ids());
    const boardGraph = new SceneGraph(ids());
    boardGraph.documentKind = "board";
    const designSession = bindDocument("mode-design", designGraph);
    const boardSession = bindDocument("mode-board", boardGraph);
    try {
      const designView = designSession.attach("v");
      const boardView = boardSession.attach("v");
      equal(designView.snapshot().documentKind, "design");
      equal(boardView.snapshot().documentKind, "board");

      const designTool = shortcutTool(designView.snapshot().documentKind, "R");
      const boardTool = shortcutTool(boardView.snapshot().documentKind, "R");
      const designCreated = send(designView, {
        kind: "create", shape: designTool, name: "From R", x: 10, y: 20, width: 120, height: 80,
      }).created;
      const boardCreated = send(boardView, {
        kind: boardTool === "SHAPE_WITH_TEXT" ? "shapeWithTextCreate" : "create",
        x: 10, y: 20, width: 120, height: 80, name: "From R",
      }).created;

      equal(designGraph.getNode(designCreated).type, "RECTANGLE");
      equal(boardGraph.getNode(boardCreated).type, "SHAPE_WITH_TEXT");
      equal(boardGraph.getChildren(boardCreated).length > 0, true);
    } finally {
      designSession.close();
      boardSession.close();
    }
  });

  test("board drawing targets generated labels across undo and fresh-ID replay", () => {
    const portGraph = new SceneGraph(ids());
    portGraph.documentKind = "board";
    const session = bindDocument("drawing", portGraph);
    const view = session.attach("writer");
    try {
      // Scaled sticky drag (single undo step) + invalid scale/position rejection
      reject(view, { kind: "stickyCreate", x: 216, y: 424, scale: 0, position: { x: 96, y: 304 } }, "invalid");
      reject(view, { kind: "stickyCreate", x: 216, y: 424, scale: 0.5 }, "invalid");
      const scaledSticky = send(view, {
        kind: "stickyCreate", x: 216, y: 424, scale: 128 / 240, position: { x: 96, y: 304 },
      }).created;
      const scaledNode = portGraph.getNode(scaledSticky);
      equal([round(scaledNode.x), round(scaledNode.y), round(scaledNode.width), round(scaledNode.height)],
        [96, 304, 128, 128]);
      const stickyLabelId = selectedTextTarget(portGraph, view.snapshot().selection, view.snapshot().page);
      equal(Boolean(stickyLabelId), true);
      const measured = run => withTextMeasurer(node => ({ width: node.width, height: node.height }), run);
      measured(() => send(view, { kind: "replaceText", id: stickyLabelId, start: 0, end: 0, text: "sx" }));
      equal(portGraph.getNode(stickyLabelId).text, "sx");
      measured(() => send(view, undo));
      equal(portGraph.getNode(stickyLabelId).text, "");
      send(view, undo);
      equal(portGraph.getNode(scaledSticky), undefined);

      const shape = send(view, { kind: "shapeWithTextCreate", x: 96, y: 80, width: 128, height: 64 }).created;
      const shapeLabelId = selectedTextTarget(portGraph, [shape], view.snapshot().page);
      equal(Boolean(shapeLabelId), true);
      measured(() => send(view, { kind: "replaceText", id: shapeLabelId, start: 0, end: 0, text: "rs" }));
      equal(portGraph.getNode(shapeLabelId).text, "rs");
      measured(() => send(view, undo));
      equal(portGraph.getNode(shapeLabelId).text, "");

      measured(() => send(view, redo));
      const graph = new SceneGraph(ids(9900));
      graph.documentKind = "board";
      const result = measured(() => replay("drawing", session.log(), ids(9900), graph));
      try {
        const { selection, page } = result.views.get("writer").snapshot();
        equal(graph.getNode(selectedTextTarget(graph, selection, page)).text, "rs");
        equal(boardState(graph, true), boardState(portGraph, true));
      } finally {
        result.session.close();
      }
    } finally {
      session.close();
    }
  });

  test("board palette, sticky notes, shapes with text, and sections match Core with undo, redo, and replay", () => {
    const portGraph = new SceneGraph(ids());
    portGraph.documentKind = "board";
    const coreGraph = new SceneGraph(ids());
    coreGraph.documentKind = "board";
    const source = createEditor({ graph: coreGraph });
    const session = bindDocument("board-edit", portGraph);
    const view = session.attach("writer");
    try {
      // Sticky note
      const sticky = send(view, { kind: "stickyCreate", x: 140, y: 120 }).created;
      send(view, { kind: "stickyColor", ids: [sticky], color: "green" });
      send(view, { kind: "stickyTextSize", ids: [sticky], size: "large" });
      send(view, { kind: "stickyAuthor", ids: [sticky], visible: false });
      send(view, { kind: "stickyWide", id: sticky, wide: true });

      const corePage = coreGraph.getPages()[0].id;
      const coreSticky = source.createStickyNote(corePage, { x: 140, y: 120 }).id;
      source.setStickyColor([coreSticky], figJamColor("green"));
      source.setStickyTextSize([coreSticky], "large");
      source.setStickyAuthorVisible([coreSticky], false);
      source.setStickyWide(coreSticky, true);

      // Shape with text
      const shape = send(view, {
        kind: "shapeWithTextCreate", x: 400, y: 80, width: 160, height: 100, shapeType: "ROUNDED_RECTANGLE",
      }).created;
      send(view, { kind: "shapeWithTextKind", ids: [shape], shapeType: "DIAMOND" });
      send(view, { kind: "shapeWithTextColor", ids: [shape], color: "blue" });
      send(view, { kind: "shapeWithTextFillMode", ids: [shape], mode: "transparent" });
      send(view, { kind: "shapeWithTextLineStyle", ids: [shape], style: "dashed" });
      send(view, { kind: "shapeWithTextLineColor", ids: [shape], color: "violet" });
      send(view, { kind: "shapeWithTextTextSize", ids: [shape], size: "medium" });

      source.setShapeWithTextKind("ROUNDED_RECTANGLE");
      const coreShape = source.createShape("SHAPE_WITH_TEXT", 400, 80, 160, 100, corePage);
      source.runLayoutForNode(coreShape);
      source.changeShapesWithTextKind([coreShape], "DIAMOND");
      source.setShapesWithTextColor([coreShape], "blue");
      source.setShapesWithTextFillMode([coreShape], "transparent");
      source.setShapesWithTextLineStyle([coreShape], "dashed");
      source.setShapesWithTextLineColor([coreShape], "violet");
      source.setShapesWithTextTextSize([coreShape], "medium");

      // Section with FigJam palette and outline
      const section = send(view, {
        kind: "create", shape: "SECTION", name: "Group A", x: 20, y: 280, width: 320, height: 180,
      }).created;
      send(view, { kind: "boardColor", ids: [section], color: "yellow" });
      send(view, { kind: "sectionLineStyle", ids: [section], style: "dashed" });
      send(view, { kind: "sectionLineColor", ids: [section], color: "red" });

      const coreSection = source.createShape("SECTION", 20, 280, 320, 180, corePage, "Group A");
      source.setFigJamColor([coreSection], "yellow");
      source.setSectionLineStyle([coreSection], "dashed");
      source.setSectionLineColor([coreSection], "red");

      // Toolbar classification matches Core's figJamToolbarKind
      equal(selectionBoardToolbar(portGraph, [sticky]), figJamToolbarKind([coreGraph.getNode(coreSticky)]));
      equal(selectionBoardToolbar(portGraph, [shape]), "shape");
      equal(selectionBoardToolbar(portGraph, [section]), "section");
      equal(selectionBoardToolbar(portGraph, [sticky, shape]), "mixed");

      // Rejections for malformed / mismatched board intents
      reject(view, { kind: "stickyColor", ids: [shape], color: "green" }, "invalid");
      reject(view, { kind: "shapeWithTextColor", ids: [shape], color: "not-a-color" }, "invalid");
      reject(view, { kind: "sectionLineStyle", ids: [sticky], style: "dashed" }, "invalid");
      reject(view, { kind: "connectorStyle", ids: [shape] }, "invalid");

      // Full parity with Core
      equal(boardState(portGraph, true), boardState(coreGraph, true));

      // Undo and redo parity
      send(view, undo);
      source.undo.undo();
      equal(boardState(portGraph, true), boardState(coreGraph, true));
      send(view, redo);
      source.undo.redo();
      equal(boardState(portGraph, true), boardState(coreGraph, true));

      // Replay parity with fresh IDs
      const replayGraph = new SceneGraph(ids(9900));
      replayGraph.documentKind = "board";
      const replayed = replay("board-replay", session.log(), ids(9900), replayGraph);
      try {
        equal(boardState(replayGraph, true), boardState(portGraph, true));
      } finally {
        replayed.session.close();
      }
    } finally {
      session.close();
      source.dispose();
      source.releaseGraphResources();
    }
  });

  test("connected shape move, delete, and undo reroute connectors synchronously with delta and negative control", () => {
    const portGraph = new SceneGraph(ids());
    portGraph.documentKind = "board";
    const page2 = portGraph.addPage("Board Page 2");
    const coreGraph = new SceneGraph(ids());
    coreGraph.documentKind = "board";
    coreGraph.addPage("Board Page 2");
    const source = createEditor({ graph: coreGraph });
    const session = bindDocument("board-connectors", portGraph);
    const view = session.attach("writer");
    const peer = session.attach("peer");
    try {
      const a = send(view, { kind: "shapeWithTextCreate", x: 0, y: 0, width: 120, height: 80 }).created;
      const b = send(view, { kind: "shapeWithTextCreate", x: 300, y: 0, width: 120, height: 80 }).created;
      const conn = send(view, {
        kind: "connectorCreate", clearSelection: true,
        start: { nodeId: a, magnet: "RIGHT" },
        end: { nodeId: b, magnet: "LEFT" },
        lineType: "ELBOWED",
        endCap: "ARROW_LINES",
      }).created;
      equal(view.snapshot().selection, []);
      send(view, {
        kind: "connectorStyle",
        ids: [conn],
        color: "blue",
        thick: true,
        dashed: true,
        endCap: "ARROW_EQUILATERAL",
      });

      const corePage = coreGraph.getPages()[0].id;
      const coreA = source.createShape("SHAPE_WITH_TEXT", 0, 0, 120, 80, corePage);
      const coreB = source.createShape("SHAPE_WITH_TEXT", 300, 0, 120, 80, corePage);
      const coreConn = createConnector(coreGraph, corePage, {
        start: { nodeId: coreA, magnet: "RIGHT" },
        end: { nodeId: coreB, magnet: "LEFT" },
        lineType: "ELBOWED",
        endCap: "ARROW_LINES",
      }).id;
      source.setConnectorColor([coreConn], "blue");
      source.setConnectorThick([coreConn], true);
      source.setConnectorDashed([coreConn], true);
      source.setConnectorCap([coreConn], "end", "ARROW_EQUILATERAL");

      const beforePeer = peer.snapshot();
      const beforeBox = beforePeer.rows.find(r => r.id === conn);
      equal(round(beforeBox.width) > 0, true);

      // Move connected shape b -> connector must reroute synchronously in the same revision and delta.
      send(view, { kind: "move", id: b, x: 520, y: 160 });
      coreGraph.updateNode(coreB, { x: 520, y: 160 });
      layoutConnector(coreGraph, coreGraph.getNode(coreConn));

      const reply = peer.sync(beforePeer.revision, beforePeer.visit);
      equal(Boolean(reply.delta), true);
      const syncedConn = reply.delta.changed.find(r => r.id === conn);
      equal(Boolean(syncedConn), true);
      const afterPeer = receive(beforePeer, reply);
      equal(afterPeer, peer.snapshot());

      const movedBox = afterPeer.rows.find(r => r.id === conn);
      const expectedConn = coreGraph.getNode(coreConn);
      equal([round(movedBox.x), round(movedBox.y), round(movedBox.width), round(movedBox.height)],
        [round(expectedConn.x), round(expectedConn.y), round(expectedConn.width), round(expectedConn.height)]);
      equal(movedBox.height > beforeBox.height, true);

      // Negative control: dropping the rerouted connector from the delta leaves stale bounds that fail comparison.
      const stale = {
        ...reply,
        delta: { ...reply.delta, changed: reply.delta.changed.filter(r => r.id !== conn) },
      };
      const staleRow = receive(beforePeer, stale).rows.find(r => r.id === conn);
      equal(round(staleRow.height) === round(movedBox.height), false);

      // Free-endpoint connector with explicit nodeId: null and rejection of connector-to-connector attachment
      const freeConn = send(view, {
        kind: "connectorCreate",
        start: { nodeId: null, magnet: "NONE", position: { x: 10, y: 200 } },
        end: { nodeId: a, magnet: "BOTTOM" },
      }).created;
      equal(portGraph.getNode(freeConn).connectorStart.nodeId, null);
      reject(view, {
        kind: "connectorCreate",
        start: { nodeId: conn, magnet: "AUTO" },
        end: { position: { x: 50, y: 50 } },
      }, "invalid");
      send(view, undo);

      // Delete connected shape b: Core removes attached connectors with it, as FigJam does,
      // and undo restores both shape b and the connector with its exact route and bindings.
      const preDeleteConn = structuredClone(portGraph.getNode(conn));
      send(view, { kind: "delete", id: b });
      equal(portGraph.getNode(b), undefined);
      equal(portGraph.getNode(conn), undefined);

      send(view, undo);
      equal(Boolean(portGraph.getNode(b)), true);
      const restored = portGraph.getNode(conn);
      equal(restored.connectorStart, preDeleteConn.connectorStart);
      equal(restored.connectorEnd, preDeleteConn.connectorEnd);
      equal([round(restored.x), round(restored.y), round(restored.width), round(restored.height)],
        [round(preDeleteConn.x), round(preDeleteConn.y), round(preDeleteConn.width), round(preDeleteConn.height)]);

      // Cross-page undo: moving shape b on page 1, switching view to page 2, and undoing from
      // page 2 must synchronously reroute page 1's connector before peer.sync() publishes it.
      send(view, { kind: "move", id: b, x: 420, y: 360 });
      peer.sync();
      const beforeCrossUndo = peer.snapshot();
      send(view, { kind: "page", id: page2.id });
      send(view, undo);
      const crossSync = peer.sync(beforeCrossUndo.revision, beforeCrossUndo.visit);
      const peerAfterCrossUndo = receive(beforeCrossUndo, crossSync);
      const peerCrossRow = peerAfterCrossUndo.rows.find(r => r.id === conn);
      equal([round(peerCrossRow.x), round(peerCrossRow.y), round(peerCrossRow.width), round(peerCrossRow.height)],
        [round(preDeleteConn.x), round(preDeleteConn.y), round(preDeleteConn.width), round(preDeleteConn.height)]);

      // Unrelated edit on page 2 must NOT overwrite a saved/custom connector route on page 1.
      const savedConnNode = portGraph.getNode(conn);
      Object.assign(savedConnNode, { x: 123, y: 45, width: 77, height: 33 });
      const customBox = [123, 45, 77, 33];
      send(view, { kind: "stickyCreate", x: 10, y: 10 });
      const untouched = portGraph.getNode(conn);
      equal([untouched.x, untouched.y, untouched.width, untouched.height], customBox);
    } finally {
      session.close();
      source.dispose();
      source.releaseGraphResources();
    }
  });
}

export async function boardArchiveCase(equal, ids, send) {
  equal(findDocumentReader("board.jam"), "fig");
  const graph = new SceneGraph(ids());
  graph.documentKind = "board";
  const list = graph.createNode("TEXT", graph.getPages()[0].id, {
    text: "[x] Pack", width: 160, height: 40, textAutoResize: "NONE",
  });
  const session = bindDocument("board-jam", graph);
  const view = session.attach("writer");
  try {
    send(view, { kind: "boardListShorthand", id: list.id, caret: 4 });
    const sticky = send(view, { kind: "stickyCreate", x: 140, y: 120 }).created;
    send(view, { kind: "stickyColor", ids: [sticky], color: "yellow" });
    send(view, { kind: "stickyAuthor", ids: [sticky], visible: false });

    const a = send(view, { kind: "shapeWithTextCreate", x: 60, y: 300, width: 140, height: 90, shapeType: "DIAMOND" }).created;
    send(view, { kind: "shapeWithTextColor", ids: [a], color: "blue" });
    const b = send(view, { kind: "shapeWithTextCreate", x: 380, y: 340, width: 140, height: 90 }).created;
    const conn = send(view, {
      kind: "connectorCreate",
      start: { nodeId: a, magnet: "RIGHT" },
      end: { nodeId: b, magnet: "LEFT" },
      lineType: "ELBOWED",
      endCap: "ARROW_EQUILATERAL",
    }).created;
    const section = send(view, {
      kind: "create", shape: "SECTION", name: "Flow", x: 20, y: 260, width: 540, height: 220,
    }).created;
    send(view, { kind: "boardColor", ids: [section], color: "green" });

    const written = await writeDocument("fig", graph);
    const reopened = await readDocument({ name: "board.jam", data: written.data });
    equal(reopened.graph.documentKind, "board");
    const reopenedList = reopened.graph.getChildren(reopened.graph.getPages()[0].id).find(node => node.type === "TEXT");
    equal([reopenedList.text, reopenedList.textParagraphs],
      ["Pack", [{ listType: "CHECKLIST", indentation: 1, checked: true }]]);

    const savedState = boardState(graph, true);
    const reopenedState = boardState(reopened.graph, true);
    const byType = (state, type) => state.nodes.filter(n => n.type === type);
    equal(byType(reopenedState, "STICKY").length, 1);
    equal(byType(reopenedState, "SHAPE_WITH_TEXT").map(n => n.shapeWithTextType),
      byType(savedState, "SHAPE_WITH_TEXT").map(n => n.shapeWithTextType));
    equal(byType(reopenedState, "SECTION").map(n => n.fills),
      byType(savedState, "SECTION").map(n => n.fills));

    const [savedConn] = byType(savedState, "CONNECTOR");
    const [reopenedConn] = byType(reopenedState, "CONNECTOR");
    equal(reopenedConn.connectorLineType, savedConn.connectorLineType);
    equal(reopenedConn.connectorEndCap, savedConn.connectorEndCap);
    equal(reopenedConn.connectorStart.magnet, savedConn.connectorStart.magnet);
    equal(reopenedConn.connectorEnd.magnet, savedConn.connectorEnd.magnet);
    equal(Boolean(reopenedConn.connectorStart.nodeId), true);
    equal(Boolean(reopenedConn.connectorEnd.nodeId), true);
    equal(reopenedConn.box, savedConn.box);

    // Moving a connected shape in a reopened JAM must mark the rerouted connector's
    // box as edited so a subsequent JAM save/reopen preserves the updated bounds.
    const reopenedSession = bindDocument("board-jam-reopened", reopened.graph);
    try {
      const reopenedView = reopenedSession.attach("writer");
      const reopenedEndId = reopened.graph.getAllNodes().find(n => n.type === "CONNECTOR").connectorEnd.nodeId;
      send(reopenedView, { kind: "move", id: reopenedEndId, x: 380, y: 560 });
      const movedState = boardState(reopened.graph, true);
      const [movedConn] = byType(movedState, "CONNECTOR");
      equal(movedConn.box[3] > reopenedConn.box[3], true);

      const resaved = await writeDocument("fig", reopened.graph);
      const reopenedAgain = await readDocument({ name: "board-moved.jam", data: resaved.data });
      const [movedAgainConn] = byType(boardState(reopenedAgain.graph, true), "CONNECTOR");
      equal(movedAgainConn.box, movedConn.box);
    } finally {
      reopenedSession.close();
    }
  } finally {
    session.close();
  }
}
