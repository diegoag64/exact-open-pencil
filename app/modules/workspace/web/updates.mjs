import { updateLabels } from "./locale.mjs";

// Only the static workspace installs the offline shell. Preview and test
// hosts may share an origin with a registration they don't own.
export function watchUpdates(root, prepareReload) {
  if (!document.querySelector("script[data-pencil-offline]") || !navigator.serviceWorker) return;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const prompt = document.createElement("div");
  prompt.className = "update-prompt";
  prompt.hidden = true;
  prompt.innerHTML = '<span role="status"></span><button></button><button>×</button>';
  const message = prompt.querySelector("span");
  const [reload, dismiss] = prompt.querySelectorAll("button");
  root.append(prompt);
  let labels = updateLabels.en;
  let waiting, taking, activated = false;
  let pendingDrafts = 0;
  let messageIndex = 0;

  function showMessage(index) {
    messageIndex = index;
    message.textContent = labels[index];
  }
  function translate(code) {
    labels = updateLabels[code] ?? updateLabels.en;
    showMessage(messageIndex);
    reload.textContent = labels[1];
    dismiss.setAttribute("aria-label", labels[2]);
  }
  function offer() {
    prompt.hidden = false;
  }
  function take(confirm = true) {
    if (signal.aborted || taking || (!waiting && !activated) || !prepareReload(confirm)) return;
    if (activated) {
      activated = false;
      return location.reload();
    }
    taking = { worker: waiting, confirm };
    reload.disabled = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
  }
  function background() {
    if (document.hidden && !pendingDrafts) take(false);
  }
  // Activation can switch the unversioned engine URL before the editor
  // reloads. Existing tabs can keep editing with their original workers.
  function requireCurrentEngine() {
    if (!taking && !activated) return;
    showMessage(0);
    offer();
    throw new Error(labels[0]);
  }
  // A clean tab can still be clearing its recovery copy after Save or Undo.
  function defer(promise) {
    if (!promise) return;
    pendingDrafts++;
    promise.then(ok => {
      // Failed cleanup leaves a stale draft. Require an explicit reload
      // for the rest of this session rather than restoring it on hide.
      if (ok === false) return;
      pendingDrafts--;
      background();
    });
  }
  reload.onclick = () => take();
  dismiss.onclick = () => { prompt.hidden = true; };

  navigator.serviceWorker.addEventListener("message", event => {
    if (!taking || event.source !== taking.worker || event.data?.type !== "OTHER_EDITORS") return;
    taking = null;
    reload.disabled = false;
    showMessage(3);
  }, { signal });

  navigator.serviceWorker.ready.then(registration => {
    if (signal.aborted) return;
    function follow(worker) {
      if (!worker) return;
      function changed() {
        if (worker.state === "installed" && registration.active) {
          waiting = worker;
          showMessage(0);
          offer();
          background();
        }
        if (worker.state !== "activated" && worker.state !== "redundant") return;
        worker.removeEventListener("statechange", changed);
        const requested = taking?.worker === worker;
        const confirmed = requested && taking.confirm;
        if (requested) {
          taking = null;
          reload.disabled = false;
        }
        if (waiting !== worker) return background();
        waiting = null;
        if (worker.state === "activated") activated = true;
        prompt.hidden = !activated;
        // A return to the foreground cancels automatic reload. Recheck
        // edits and overlays even after an explicit request.
        if (confirmed) take(false);
        else background();
      }
      worker.addEventListener("statechange", changed, { signal });
      changed();
    }
    follow(registration.waiting);
    follow(registration.installing);
    registration.addEventListener("updatefound", () => follow(registration.installing), { signal });
    const check = () => registration.update().catch(() => {}); // Retry on return or next hour.
    const timer = setInterval(check, 60 * 60 * 1000);
    signal.addEventListener("abort", () => clearInterval(timer));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return background();
      if (waiting || activated) offer();
      check();
    }, { signal });
    // Dialogs and popovers can close in either the shell or the editor.
    for (const scope of [document, root]) {
      scope.addEventListener("close", background, { capture: true, signal });
      scope.addEventListener("toggle", background, { capture: true, signal });
    }
    root.addEventListener("focusout", () => {
      // Let focus transfer and any blur commit finish first.
      if (document.hidden && (waiting || activated)) setTimeout(background, 0);
    }, { signal });
  });
  return {
    translate, take, background, defer, requireCurrentEngine,
    unsentComments: () => showMessage(4), destroy: () => lifetime.abort(),
  };
}
