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
  function take() {
    if (taking || (!waiting && !activated) || !prepareReload(true)) return;
    if (activated) return location.reload();
    taking = waiting;
    reload.disabled = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
  }
  reload.onclick = take;
  dismiss.onclick = () => { prompt.hidden = true; };

  navigator.serviceWorker.addEventListener("message", event => {
    if (!taking || event.source !== taking || event.data?.type !== "OTHER_EDITORS") return;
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
        }
        if (worker.state !== "activated" && worker.state !== "redundant") return;
        worker.removeEventListener("statechange", changed);
        const requested = taking === worker;
        if (requested) {
          taking = null;
          reload.disabled = false;
        }
        if (waiting !== worker) return;
        waiting = null;
        activated = worker.state === "activated";
        prompt.hidden = !activated;
        // Edits and overlays can arrive during activation. Only the page
        // that requested this update can reload, and only if still safe.
        if (requested && activated && prepareReload(false)) location.reload();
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
      if (document.hidden) return;
      if (waiting || activated) offer();
      check();
    }, { signal });
  });
  return { translate, take, unsentComments: () => showMessage(4), destroy: () => lifetime.abort() };
}
