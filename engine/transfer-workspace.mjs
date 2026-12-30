import { BinaryHandleStore, DEFAULT_MAX_PAYLOAD_BYTES, TransferError, TransferSession,
  shouldBypassCanvasTransfer } from "./transfer.mjs";
import { malformed } from "./transfer-format.mjs";
import { acquireIcon, acquireStockPhoto, applyImageCrop, replaceImageAsset } from "./transfer-media.mjs";
import { encodeTransferDocument, eventFiles } from "./transfer-providers.mjs";

function selectedNodes(doc, pageId, selectionIds) {
  const nodes = doc.nodes.filter(node => node.id !== pageId && (node.pageId == null || node.pageId === pageId));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const children = new Map();
  const parent = new Map();
  for (const node of nodes) {
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node.id);
    if (byId.has(node.parentId)) parent.set(node.id, node.parentId);
    for (const childId of node.childIds ?? []) {
      if (!parent.has(childId)) parent.set(childId, node.id);
    }
  }
  const selected = new Set(selectionIds);
  const seen = new Set();
  const ordered = [];
  const visit = root => {
    const pending = [root.id];
    while (pending.length) {
      const id = pending.pop();
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      const node = byId.get(id);
      ordered.push(node);
      const ids = [...node.childIds ?? [], ...children.get(id) ?? []];
      for (let i = ids.length - 1; i >= 0; i--) pending.push(ids[i]);
    }
  };
  for (const node of nodes) {
    if (!selected.has(node.id)) continue;
    const ancestors = new Set([node.id]);
    let ancestor = parent.get(node.id);
    while (ancestor != null && !ancestors.has(ancestor) && !selected.has(ancestor)) {
      ancestors.add(ancestor);
      ancestor = parent.get(ancestor);
    }
    if (!selected.has(ancestor)) visit(node);
  }
  return ordered;
}

function ensureActive(signal) {
  if (signal.aborted) throw new TransferError("CANCELLED");
}

export class WorkspaceTransferController {
  #tabs = new Map();
  #disposed = false;

  constructor({ provider, maxBytes = DEFAULT_MAX_PAYLOAD_BYTES, allowPartialOnError = false }) {
    this.provider = provider;
    this.maxBytes = maxBytes;
    this.allowPartialOnError = allowPartialOnError;
  }

  #tab(docId) {
    if (this.#disposed) throw new TransferError("CANCELLED");
    if (!this.#tabs.has(docId)) {
      this.#tabs.set(docId, {
        abort: new AbortController(),
        handleStore: new BinaryHandleStore({ maxBytes: this.maxBytes }),
      });
    }
    return this.#tabs.get(docId);
  }

  getHandleStore(docId) {
    return this.#tab(docId).handleStore;
  }

  closeTab(docId) {
    const tab = this.#tabs.get(docId);
    if (!tab) return;
    this.#tabs.delete(docId);
    tab.abort.abort();
    tab.handleStore.dispose();
  }

  dispose() {
    this.#disposed = true;
    for (const docId of this.#tabs.keys()) this.closeTab(docId);
  }

  #scope(doc, signal) {
    const { abort, handleStore } = this.#tab(doc.id);
    return {
      handleStore,
      signal: signal ? AbortSignal.any([abort.signal, signal]) : abort.signal,
      maxBytes: this.maxBytes,
    };
  }

  #operation(doc, signal, provider = this.provider) {
    const scope = this.#scope(doc, signal);
    return {
      ...scope,
      session: new TransferSession({ provider, handleStore: scope.handleStore, maxBytes: scope.maxBytes,
        allowPartialOnError: this.allowPartialOnError }),
    };
  }

  async #writeSelection({ doc, pageId, selectionIds, focusTarget, signal }, cut) {
    if (shouldBypassCanvasTransfer(focusTarget)) return { bypassed: true };
    const operation = this.#operation(doc, signal);
    ensureActive(operation.signal);
    const nodes = selectedNodes(doc, pageId, selectionIds);
    const copied = nodes.map(node => node.id);
    let undoGroupId = null;
    if (copied.length) {
      if (cut) doc.validateRemove?.(copied);
      const parents = nodes.map(node => node.parentId);
      const encode = nodes => encodeTransferDocument({ sourceDocId: doc.id, sourcePageId: pageId, nodes }, {
        handleStore: operation.handleStore, maxBytes: this.maxBytes,
      });
      const options = { maxBytes: this.maxBytes };
      const portable = nodes => {
        const ids = new Set(nodes.map(node => node.id));
        const byId = new Map(doc.nodes.map(node => [node.id, node]));
        return nodes.map(node => {
          if (node.parentId == null || ids.has(node.parentId)) return node;
          let { x, y, parentId } = node;
          const seen = new Set([node.id]);
          while (parentId != null && parentId !== pageId && !ids.has(parentId)) {
            if (seen.has(parentId)) throw malformed();
            seen.add(parentId);
            const parent = byId.get(parentId);
            if (!parent) break;
            x += parent.x;
            y += parent.y;
            parentId = parent.parentId;
          }
          return { ...node, parentId: pageId, x, y };
        });
      };
      const selection = portable(nodes);
      const figmaHtml = doc.encodeClipboard ? await doc.encodeClipboard(selection, options) : encode(selection);
      ensureActive(operation.signal);
      const plainText = nodes.map(node => node.text || node.name).filter(Boolean).join("\n");
      await this.provider.writeTransfer({ figmaHtml, plainText }, { signal: operation.signal });
      ensureActive(operation.signal);
      if (cut) {
        const current = selectedNodes(doc, pageId, copied);
        if (current.length !== copied.length || current.some((node, index) =>
          node.id !== copied[index] || node.parentId !== parents[index])) throw new TransferError("CANCELLED");
        const currentSelection = portable(current);
        let unchanged;
        if (doc.encodeClipboard) {
          const currentHtml = await doc.encodeClipboard(currentSelection, options);
          unchanged = doc.sameClipboard
            ? await doc.sameClipboard(figmaHtml, currentHtml) : figmaHtml === currentHtml;
        } else {
          unchanged = figmaHtml === encode(currentSelection);
        }
        ensureActive(operation.signal);
        if (!unchanged) throw new TransferError("CANCELLED");
        undoGroupId = doc.removeBatch("Cut", copied);
      }
    }
    return { bypassed: false, copied, undoGroupId };
  }

  copy(options) {
    return this.#writeSelection(options, false);
  }

  cut(options) {
    return this.#writeSelection(options, true);
  }

  acquireStockPhoto(options) {
    return acquireStockPhoto({ ...options, ...this.#scope(options.doc, options.signal) });
  }

  acquireIcon(options) {
    return acquireIcon({ ...options, ...this.#scope(options.doc, options.signal) });
  }

  applyImageCrop(options) {
    return applyImageCrop({ ...options, ...this.#scope(options.doc, options.signal) });
  }

  replaceImageAsset(options) {
    return replaceImageAsset({ ...options, ...this.#scope(options.doc, options.signal) });
  }

  async paste({ doc, pageId, pasteInPlace = false, focusTarget, signal, clipboardData }) {
    if (shouldBypassCanvasTransfer(focusTarget)) return { bypassed: true, inserted: [] };
    const provider = clipboardData ? this.provider.withClipboardData?.(clipboardData) : this.provider;
    const operation = this.#operation(doc, signal, provider);
    return operation.session.paste({ targetDoc: doc, targetPageId: pageId, pasteInPlace, signal: operation.signal });
  }

  async drop({ doc, pageId, dataTransfer, files = [], focusTarget, signal, point }) {
    if (shouldBypassCanvasTransfer(focusTarget)) return { bypassed: true, inserted: [], deferredDocuments: [] };
    const operation = this.#operation(doc, signal);
    ensureActive(operation.signal);
    if (dataTransfer) files = eventFiles(dataTransfer);
    if (!Array.isArray(files)) throw malformed();
    const deferredDocuments = [], media = [];
    for (const file of files) {
      if (/\.(fig|pen|deck)$/i.test(file?.name)) deferredDocuments.push(file);
      else media.push(file);
    }
    const mediaFiles = dataTransfer && media.length
      ? await this.provider.extractDropFiles({ files: media }, { signal: operation.signal }) : media;
    ensureActive(operation.signal);
    const result = await operation.session.dropFiles({
      targetDoc: doc, targetPageId: pageId, files: mediaFiles, signal: operation.signal, point,
    });
    return { bypassed: false, ...result, deferredDocuments };
  }
}

export function bindWebWorkspace({ target, getActiveState, controller, onResult, onError }) {
  const listeners = new Map();
  for (const type of ["copy", "cut", "paste", "dragover", "drop", "keydown"]) {
    const listener = async event => {
      if (event.defaultPrevented || shouldBypassCanvasTransfer(event.target) ||
          event.composedPath?.().some(shouldBypassCanvasTransfer)) return;
      const pasteInPlace = type === "keydown";
      if (pasteInPlace && (event.isComposing || !event.shiftKey || event.altKey ||
          !!event.metaKey === !!event.ctrlKey || event.key?.toLowerCase() !== "v")) return;
      const action = pasteInPlace ? "paste" : type;
      if ((action === "dragover" || action === "drop") && !event.dataTransfer?.types.includes("Files")) return;
      try {
        const state = getActiveState(event, action);
        if (!state?.doc || ((action === "copy" || action === "cut") && !state.selectionIds?.size &&
          !state.selectionIds?.length)) return;
        event.preventDefault();
        if (pasteInPlace && event.repeat) return;
        if (action === "dragover") {
          event.dataTransfer.dropEffect = "copy";
          return;
        }
        const result = await controller[action]({
          ...state, focusTarget: event.target, clipboardData: event.clipboardData, dataTransfer: event.dataTransfer,
          pasteInPlace,
        });
        onResult?.(result, action);
      } catch (error) {
        if (onError) onError(error, action);
        else throw error;
      }
    };
    listeners.set(type, listener);
    target.addEventListener(type, listener);
  }
  return {
    dispose() {
      for (const [action, listener] of listeners) target.removeEventListener(action, listener);
      listeners.clear();
    },
  };
}
