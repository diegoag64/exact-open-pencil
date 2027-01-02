export const style = `
* { box-sizing:border-box }
.shell {position:relative}
.update-prompt:not([hidden]) {
  position:fixed; bottom:24px; left:50%; transform:translateX(-50%); z-index:10;
  display:flex; align-items:center; gap:8px; width:max-content; max-width:calc(100% - 24px);
  background:var(--panel); border:1px solid var(--border); border-radius:12px;
  box-shadow:0 4px 20px #0002; padding:8px 8px 8px 16px; font-size:14px
}
.update-prompt span {overflow-wrap:anywhere}
.update-prompt button {flex-shrink:0}
.update-prompt button:first-of-type {background:var(--primary);color:var(--panel);padding:8px 14px;font-weight:600}
.update-prompt button:last-child {font-size:20px;line-height:1;background:transparent}
.room-controls {
  position:absolute; inset-block-start:8px; inset-inline-end:8px; z-index:2;
  display:flex; gap:4px; padding:4px; font-size:13px; background:var(--panel);
  border:1px solid var(--border); border-radius:8px
}
.shell:not(.compact,.home,.tour,.collapsed) .room-controls {grid-area:1/2}
.compact:not(.home,.tour,.drawer-full,.short) .room-controls {inset-block-start:54px}
.room-share:not(:disabled) {background:var(--primary); color:var(--panel)}
.room-panel {
  position:fixed; inset:var(--room-panel-top,48px) clamp(8px,var(--room-panel-right,8px),max(8px,100vw - 20rem - 8px)) auto auto;
  margin:0;
  width:min(20rem,calc(100vw - 16px)); max-height:calc(100dvh - 64px); overflow:auto;
  padding:12px; font-size:13px; color:var(--surface); background:var(--panel);
  border:1px solid var(--border); border-radius:10px; box-shadow:0 8px 28px #0003
}
.room-panel h2 {font-size:1rem; margin:0 0 8px}
.room-panel p {margin:6px 0}
.room-panel p:empty {display:none}
.room-panel label {display:block; margin:8px 0}
.room-panel input {display:block; width:100%; margin-block-start:3px}
.room-panel .room-error {color:var(--error)}
.comment-delete {
  width:min(26rem,calc(100% - 24px)); padding:16px; color:var(--surface); background:var(--panel);
  border:1px solid var(--border); border-radius:12px;
}
.room-peers {list-style:none; padding:0; margin:6px 0}
.room-peers li {display:flex; justify-content:space-between; align-items:center; gap:8px; margin:4px 0}
.room-peers bdi {overflow-wrap:anywhere; min-width:0}
.room-comments {margin-top:12px; padding-top:12px; border-top:1px solid var(--border)}
.room-list-heading {display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:8px}
.room-list-heading h3 {margin:0}
.room-list-heading select {width:auto; padding:5px}
.room-comments .room-filter {display:flex; align-items:center; gap:6px}
.room-filter input {width:auto; margin:0; accent-color:var(--primary)}
.room-comments ol {list-style:none; padding:0; margin:0; max-height:24dvh; overflow:auto}
.room-comments li {display:flow-root; overflow-wrap:anywhere; margin-bottom:10px}
.room-comments li > div {display:flex; align-items:flex-start; flex-wrap:wrap; gap:6px}
.room-comments li button {color:var(--primary)}
.room-comments button[data-action=open] {flex:1 0 5em; text-align:start; color:var(--surface); overflow-wrap:anywhere}
.room-comments button[data-action=open] small {display:block; color:var(--muted); overflow:hidden; white-space:nowrap; text-overflow:ellipsis; margin-bottom:4px}
.room-comments button[data-action=open] span {display:block; white-space:pre-wrap; margin-top:4px}
:is(.room-comments,.thread-card) article {margin:6px 0; margin-inline-start:8px; border-inline-start:2px solid var(--border); padding-inline-start:8px}
#room-reply-target {overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-bottom:6px; color:var(--muted)}
:is(.room-comments,.thread-card) bdi {color:var(--muted); font-weight:600}
:is(.room-comments,.thread-card) p {white-space:pre-wrap; margin:2px 0 0}
:is(.room-comments,.thread-card) textarea {
  display:block; width:100%; resize:vertical; margin-bottom:6px; padding:8px; border:0; border-radius:6px;
  font:inherit; color:inherit; background:var(--field)
}
:is(.room-comments,.thread-card) button[type=submit]:not(:disabled) {background:var(--primary); color:var(--panel)}
.thread-card:popover-open {display:flex; flex-direction:column; inset:auto; max-height:min(28rem,70dvh,var(--thread-space,100dvh)); overflow-wrap:anywhere}
.thread-card header {display:flex; align-items:center; gap:6px}
.thread-card header bdi {flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--surface)}
.thread-card header button {color:var(--primary)}
.thread-card .thread-messages {overflow:auto; min-height:4lh; margin:8px 0}
.thread-card article {display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center}
.thread-card article p {grid-column:1/-1}
.thread-card article button {
  display:grid; place-items:center; inline-size:24px; block-size:1lh; padding:0; color:var(--error); opacity:0
}
.thread-card article:is(:hover,:focus-within) button {opacity:1}
@media (hover: none), (pointer: coarse) {.thread-card article button {opacity:1}}
.thread-card > form {border-top:1px solid var(--border); padding-top:10px}
.thread-card textarea {resize:none}
.comment-delete h2 {font-size:1rem; margin:0 0 8px}
.room-controls .comment-delete p {margin:0 0 16px}
.comment-delete form > div {display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px}
.room-controls .comment-delete button[type=submit] {color:var(--error); background:var(--field)}
.comment-menu button[data-action=delete] {color:var(--error)}
.comment-menu hr {border:0; border-top:1px solid var(--border); margin:4px 0}
.mode-tools {
  position:absolute; inset:auto 50% 16px auto; transform:translateX(50%); z-index:1;
  display:flex; flex-wrap:wrap; justify-content:center; gap:4px; width:max-content; max-width:calc(100% - 16px);
  padding:4px; border:1px solid var(--border); border-radius:10px; background:var(--panel)
}
.mode-tools button[aria-pressed=true] {background:var(--primary); color:var(--panel)}
.spec-source {
  width:min(40rem,calc(100% - 24px)); padding:16px; color:var(--surface); background:var(--panel);
  border:1px solid var(--border); border-radius:12px
}
.spec-source h2 {font-size:1rem; margin:0 0 8px}
.spec-source textarea {
  display:block; width:100%; min-height:min(40vh,20rem); margin-bottom:8px; resize:vertical;
  font:inherit; font-family:monospace; color:var(--surface); background:var(--field)
}
.spec-source [role=alert] {color:var(--error)}
.spec-source button {margin-inline-end:4px}
.label-input { position:fixed; top:0; left:0; width:1px; height:1px; opacity:0; pointer-events:none; font-size:16px }
.label-input[aria-invalid] {
  left:50%; top:50%; transform:translate(-50%,-50%); width:min(28rem,90vw); height:min(10rem,50vh);
  padding:12px; border:2px solid var(--error); border-radius:8px; z-index:10;
  opacity:1; pointer-events:auto; background:var(--panel); color:var(--surface)
}
:host {
  --panel:light-dark(#ffffff,#2a2a2a);
  --surface:light-dark(#1f2328,#f0f0f0);
  --muted:light-dark(#5f6673,#a6a6a6);
  --field:light-dark(#f0f1f3,#383838);
  --hover:light-dark(#eef1f5,#353535);
  --border:light-dark(#d8dce3,#3a3a3a);
  --selected:light-dark(#e5e7eb,#353b46);
  --primary:light-dark(#1d4ed8,#60a5fa);
  --canvas:light-dark(#f3f4f6,#1e1e1e);
  --error:light-dark(#b91c1c,#fa8585);
  --secondary:light-dark(#f7f8fa,#242424);
  display:block; font-family:system-ui,sans-serif;line-height:1.45; color:var(--surface) }
/* The left default is a share of the workspace, the right follows the font.
   Keep the unscaled share when typed CSS division is unavailable. */
.shell {
  --left:18%; --right:clamp(10%,16em,30%);
  --minimum:10%; --maximum:30%;
  display:grid;grid-template-columns:
    clamp(var(--minimum),var(--saved-left,var(--left)),var(--maximum))
    minmax(0,1fr)
    clamp(var(--minimum),var(--saved-right,var(--right)),var(--maximum));
  height:100%;background:var(--panel)
}
@supports (width:calc(18% * (1em / 16px))) {
  .shell {--left:clamp(10%,calc(18% * (1em / 16px)),30%)}
}
.shell.scaled {
  --minimum:min(35%,15em); --maximum:35%;
}
.restore-panels,.sidebar-handle {display:none}
.collapsed:not(.compact) {grid-template-columns:minmax(0,1fr)}
.collapsed:not(.compact) :is(aside,.pane-bar) {display:none}
.collapsed:not(.compact) .restore-panels {
  display:flex;align-items:center;gap:8px;position:absolute;left:12px;top:12px;
  padding:6px 8px;max-width:calc(100% - 24px);background:var(--panel);border:1px solid var(--border);
  border-radius:10px;z-index:1;font-size:13px
}
.mirrored.collapsed:not(.compact) .restore-panels {left:auto;right:12px;direction:rtl}
.restore-panels bdi {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.restore-panels button {flex-shrink:0;overflow-wrap:anywhere}
.collapsed:not(.compact) #design-panel:has(output.error,output.saved) {
  display:block;position:absolute;bottom:0;max-height:35%;max-width:100%;background:var(--panel);z-index:1
}
.collapsed:not(.compact) #design-panel > :not(output) {display:none}
.shell:not(.compact,.home,.tour) {position:relative}
.shell:not(.compact,.home,.tour,.collapsed) .sidebar-handle {
  display:block;position:absolute;grid-row:1;top:0;bottom:0;width:8px;
  cursor:col-resize;touch-action:none;user-select:none;z-index:1;outline-offset:-2px
}
.sidebar-handle.left {grid-column:1/2;right:-4px}
.sidebar-handle.right {grid-column:3/4;left:-4px}
.sidebar-handle::before {content:"";display:block;width:1px;height:100%;margin:auto;background:var(--border)}
.sidebar-handle:is(:hover,:focus-visible) {background:var(--selected)}
.sidebar-handle:is(:hover,:focus-visible)::before {background:var(--primary)}
aside { min-width:0;padding:18px 14px;overflow:auto }
.shell:not(.home,.tour) aside {font-size:.8125em;padding:calc(18em / 13) calc(14em / 13)}
.shell:not(.home,.tour) aside :is(small,label,output) {font-size:calc(12em / 13)}
.shell:not(.home,.tour) aside :is(button,select) {padding-block:calc(8em / 13)}
.shell:not(.home,.tour) aside input {padding-block:calc(8em / 12)}
header { font-weight:650; margin:0 0 12px }
h3 {font-size:calc(11em / 13);font-weight:650;letter-spacing:1px;text-transform:uppercase;color:var(--muted);margin:24px 0 9px}
main,.home aside,.drawer,.mobile-history {font-size:13px}
main { min-width:0;min-height:0;background-color:var(--canvas);background-image:radial-gradient(var(--border) 0.8px,transparent 0.8px);background-size:16px 16px;position:relative;overflow:hidden }
.notices:not(:has(> :not([hidden]))),.collapsed:not(.compact) .notices {display:none}
.shell:not(.collapsed:not(.compact)) main:has(.notices > :not([hidden])) {grid-template-rows:fit-content(35%) minmax(0,1fr)}
.notices {overflow:auto;overflow-wrap:anywhere}
.gamut {display:flex;align-items:safe center;gap:12px;background:var(--selected);color:var(--surface);
  padding:8px 12px;border-bottom:1px solid var(--border)}
.gamut a {color:light-dark(#1d4ed8,#93c5fd);display:inline;margin:0}
.gamut button {margin-inline-start:auto;flex-shrink:0;max-width:36%;text-align:center;background:var(--panel)}
.arabic .notices {direction:rtl}
.fonts {display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:6px 12px;font-size:12px;
  background:var(--selected);color:var(--surface);border-bottom:1px solid var(--border)}
.fonts.warning {background:light-dark(#fef3c7,#3b2f12);color:light-dark(#78350f,#fde68a)}
.fonts p {margin:0;flex:1 1 180px;min-width:0}
.fonts > div {display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.fonts button {width:auto;margin:0;padding:4px 8px;border:0;background:transparent;color:inherit;font:inherit;font-weight:600}
.fonts button:hover {background:color-mix(in srgb,currentColor 14%,transparent)}
.fonts button[aria-disabled=true] {opacity:.6}
.fonts svg {display:block;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2}
.fonts [aria-expanded=true] svg {transform:rotate(180deg)}
.fonts ul {flex-basis:100%;margin:0;padding:6px 0 0;list-style:none;border-top:1px solid color-mix(in srgb,currentColor 30%,transparent)}
.fonts strong {display:inline}
.fonts small {color:inherit}
.fonts li {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 12px;padding:2px 0}
main {display:grid;overflow:auto;grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr)}
.pair {display:grid;min-width:0;min-height:0;grid-template-rows:minmax(0,1fr);grid-template-columns:var(--tracks)}
.pair.stacked {grid-template-columns:minmax(0,1fr);grid-template-rows:var(--tracks)}
.stacked > .divider {cursor:row-resize}
section {position:relative;overflow:hidden;min-width:0;min-height:0;display:flex;flex-direction:column}
.pair > section {min-width:160px;min-height:86px}
section > canvas {flex:1;min-height:0}
.comment-layer,.room-cursors,.room-selections {position:absolute;inset:auto 0 0;height:0;overflow:clip;pointer-events:none;user-select:none;direction:ltr}
.room-selections {width:100%;fill:none;stroke-opacity:0.6;stroke-width:1.5px}
.room-selections path {vector-effect:non-scaling-stroke}
.room-cursors > div {position:absolute;top:0;left:0;width:10px;height:15px;color:var(--peer-color);filter:drop-shadow(0 0 1px white)}
.room-cursors > div::before {content:"";position:absolute;width:10px;height:15px;background:currentColor;clip-path:polygon(0 0,0 90%,38% 67%,72% 100%,92% 92%,58% 59%,100% 55%)}
.room-cursors bdi {position:absolute;left:10px;width:max-content;max-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:4px;padding:0 4px;font:500 11px/16px system-ui;background:var(--peer-color);color:white}
/* Keep all bubble backgrounds behind the counts in the translated pins
   layer. A transform on each cluster would isolate its stacking order. */
button[data-slot=comment-cluster] {position:absolute;display:grid;place-items:center;margin:-32px 0 0 -32px;width:64px;height:64px;border-radius:50%;background:transparent;color:var(--surface);font:500 14px system-ui;pointer-events:auto;touch-action:none}
[data-slot=comment-cluster] span {z-index:1}
[data-slot=comment-cluster]:focus-visible,[data-slot=comment-pin]:focus-visible {outline:2px solid var(--primary);outline-offset:2px}
[data-slot=comment-cluster]::before {content:"";inset:0;z-index:-1;border-radius:50%}
[data-slot=comment-pin],[data-slot=comment-cluster]::before {position:absolute;background:var(--panel);box-shadow:0 0 0 1px #0002,0 2px 6px #0002}
button[data-slot=comment-pin] {transform:translateY(-100%);padding:4px;border-radius:16px 16px 16px 0;pointer-events:auto;touch-action:none}
[data-slot=comment-pin][aria-expanded=true] {outline:2px solid var(--primary);z-index:2}
[data-slot=comment-pin][data-dragging] {cursor:grabbing;z-index:3;box-shadow:0 4px 12px #0004}
[data-slot=comment-pin][data-resolved] {filter:grayscale(1)}
[data-slot=comment-pin] bdi {display:grid;place-items:center;width:24px;height:24px;border-radius:50%;color:white;font:600 10px system-ui}
.canvas-spacing-editor {position:absolute;z-index:1;transform:translate(-50%,-100%);width:76px;margin:0;padding:5px 8px;border:1px solid var(--primary);border-radius:6px;background:var(--panel);color:var(--surface);font:inherit;font-variant-numeric:tabular-nums;direction:ltr;box-shadow:0 2px 6px #0002}
.canvas-spacing-editor[data-scrub] {cursor:ew-resize;touch-action:none}
.minimap {position:absolute;inset-inline-end:12px;bottom:12px;overflow:hidden;border-radius:8px;touch-action:none;cursor:pointer;background:var(--canvas);box-shadow:0 0 0 1px #0002,0 2px 6px #0001}
.mirrored .minimap {left:20px;right:auto}
:is(.map-menu,.vectorize-menu,.comment-menu) {position:fixed;inset:auto;margin:0;padding:4px;min-width:160px;max-width:90vw;background:var(--panel);border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 24px #18244126}
:is(.map-menu,.vectorize-menu,.comment-menu) button {width:100%;background:var(--panel);color:var(--surface);text-align:start}
:is(.map-menu,.vectorize-menu,.comment-menu) button:is(:focus,:hover) {background:var(--selected)}
.minimap > div {position:absolute;left:0;top:0;border:2px solid var(--primary);background:color-mix(in srgb,var(--primary) 10%,transparent);border-radius:3px}
canvas[data-guide-axis=x] {cursor:ew-resize}
canvas[data-guide-axis=y] {cursor:ns-resize}
canvas:focus-visible + .rulers {outline:2px solid var(--primary);outline-offset:-3px}
.guides,.rulers {position:absolute;bottom:0;left:0;width:100%;pointer-events:none;fill:var(--muted);font:10px system-ui;direction:ltr}
.divider {cursor:col-resize;touch-action:none;background:var(--border)}
.divider:hover,.divider:focus-visible {background:var(--primary)}
.pane-bar {display:flex;align-items:center;padding:4px 8px;gap:4px;background:var(--secondary);border-bottom:2px solid var(--border)}
.pane-bar button {background:transparent;padding:4px 8px}
.pane-bar .activate {flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.pane-bar .close-pane {font-size:18px;line-height:20px}
.current .pane-bar {background:var(--selected);color:var(--surface);border-color:var(--primary)}
.zoom {font-variant-numeric:tabular-nums;cursor:pointer}
.single-zoom {margin-bottom:8px}
.pane-bar .zoom {width:78px;flex:none;padding:4px;background:transparent;font-size:12px}
canvas {width:100%;height:100%;display:block;touch-action:none;outline-offset:-3px }
.shell.tour {grid-template-columns:minmax(0,1fr)}
.tour aside {display:none}
.tour aside:last-child:has(output.error) {display:block;position:absolute;bottom:0}
.tour aside:last-child > :not(output) {display:none}
/* Text follows the interface without reversing the canvas or X/Y fields. */
.arabic:not(.home) aside :is(header,h3,small,output,.copies,a) {direction:rtl;text-align:left}
.arabic:not(.home) aside :is(#page,#name,.layers [data-layer]) {unicode-bidi:plaintext;text-align:left}
.mirrored:not(.home) aside :is(#page,#name,header,h3,small,output,.copies,a,.layers [data-layer]) {text-align:right}
.arabic:not(.home,.tour) .copies-hint {display:block}
.mirrored:not(.home,.tour) .inspector a {display:block;width:fit-content;margin-left:auto}
/* Reserve a separate icon column so bidirectional names cannot reorder the marker. */
.arabic .layers [data-layer] {position:relative;padding-left:calc(30em / 13)}
.arabic .layers [data-layer]::before {position:absolute;left:8px;width:calc(14em / 13);text-align:center;margin:0}
.mirrored .layers [data-layer] {padding-left:8px;padding-right:calc(30em / 13)}
.mirrored .layers [data-layer]::before {left:auto;right:8px}
/* The drawing module owns the Home footer outside the Contract tree. */
.home {display:block;background:var(--canvas);color:var(--surface)}
.home main,.home aside:first-child,.home aside > :is(header,strong,h3,small,.fields){display:none}
.home aside {display:flex;height:100%;align-items:center;gap:16px;padding:0 6%;justify-content:flex-end}
.home.mirrored .inspector {flex-direction:row-reverse}
.home.arabic .inspector :is(output,select,a) {direction:rtl}
.asset-export {border:0;padding:0;margin:8px 0;min-width:0}
.asset-export:not([hidden]) {display:grid;gap:4px}
.export-rows,.export-row {display:flex;flex-wrap:wrap;gap:4px}
.export-row {width:100%}
.export-row :is(select,input) {width:auto;min-width:0;max-width:100%}
.export-row input {width:4em}
.arabic .asset-export {direction:rtl}
.arabic .cancel-export {direction:rtl}
.home.arabic:not(.mirrored) output {text-align:left}
.home output {flex:1;color:var(--muted)}
.home aside:has(output.error) {flex-wrap:wrap;align-content:center;gap:6px 12px}
.home output.error {flex:0 0 100%;min-width:0;max-height:68px;overflow:auto;margin:0;color:var(--error)}
.home select {background:var(--panel);width:auto;max-width:35%}
.home a {margin:0;color:var(--primary);white-space:nowrap}
button,input,select {font:inherit;color:inherit;background:var(--field);border:0;border-radius:6px;padding:8px;min-width:0;max-width:100%}
button {cursor:pointer;text-align:left}
button:hover {background:var(--hover)}
button:disabled {cursor:default;color:var(--muted)}
.behaviour-overlay {position:absolute;overflow:hidden;z-index:2;touch-action:none;outline:none}
.behaviour-overlay > button,.behaviour-overlay > button:hover {position:absolute;background:transparent;border-radius:0;padding:0;max-width:none}
.behaviour-overlay [role=option] {position:absolute}
.behaviour-overlay > button:focus-visible,.behaviour-overlay [role=option]:focus-visible {outline:2px solid var(--primary);outline-offset:-2px}
.find-toggle {width:100%;margin-bottom:8px}
#workspace-find {display:grid;gap:6px;margin-bottom:12px}
.mirrored #workspace-find {direction:rtl}
#workspace-find label {display:flex;align-items:center;gap:4px}
#workspace-find input[type=checkbox] {width:auto;margin:0}
.find-kind {inline-size:100%;text-overflow:ellipsis}
.find-navigation {display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:4px;text-align:center}
.find-replace-controls {display:grid;gap:4px}
.find-replace-controls[hidden] {display:none}
.find-replace-actions {display:grid;grid-template-columns:1fr 1fr;gap:4px}
.find-results {max-block-size:12em;overflow:auto;overscroll-behavior:contain}
.find-results button {display:grid;width:100%;gap:2px;margin-bottom:2px;text-align:start}
.find-results button[aria-current=true] {background:var(--selected)}
.find-results bdi {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.find-page {color:var(--muted);font-size:.85em}
.find-results mark {color:#261300;background:#ffcf75}
.layer-row {display:grid;grid-template-columns:auto minmax(0,1fr);padding-inline-start:calc(var(--depth,0) * 14px)}
.mirrored .layer-row {direction:rtl}
.layer-row button {background:var(--panel)}
.layer-row button:hover {background:var(--hover)}
.layer-row [data-layer] {grid-area:1 / 2;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.layer-row button[aria-pressed=true]{background:var(--selected);color:var(--surface)}
.layer-row [data-layer]::before {content:"□";margin-right:8px}
.layer-row [data-layer].frame::before {content:"#"}
.layer-disclosure {grid-area:1 / 1;padding:0;width:1.5em;text-align:center}
.layer-disclosure::before {content:"▸"}
.mirrored .layer-disclosure::before {content:"◂"}
.layer-disclosure[aria-expanded=true]::before {content:"▾"}
.layers button[data-drop="into"] {outline:2px solid var(--primary);outline-offset:-2px}
.layers button[data-drop="before"] {box-shadow:inset 0 2px 0 0 var(--primary)}
.layers button[data-drop="after"] {box-shadow:inset 0 -2px 0 0 var(--primary)}
.decorations {display:flex;gap:4px;margin-top:8px}
.decorations button {width:32px;height:32px;text-align:center;font-weight:600}
.decorations button[aria-pressed=true] {background:var(--selected);color:var(--surface)}
.paint-picker {position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;color:var(--surface);font-size:12px}
.paint-picker-surface {position:relative;z-index:0;max-height:calc(100vh - 8px);overflow:auto;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--panel);box-shadow:0 6px 24px #18244126}
.paint-picker [data-test-id="color-eyedropper"] {float:right;display:grid;place-items:center;height:22px;width:26px;padding:0;margin-top:-4px}
.paint-picker [data-test-id="color-eyedropper"][aria-pressed=true] {background:var(--surface);color:var(--panel)}
.sample-target {position:fixed;z-index:-1;cursor:crosshair;touch-action:none}
.sample-loupe {pointer-events:none;position:fixed;z-index:2;top:0;left:0;padding:6px;border-radius:8px;background:var(--panel);box-shadow:0 0 0 1px var(--border),0 8px 30px #0006}
.sample-loupe canvas {display:block;width:72px;height:72px;image-rendering:pixelated;border-radius:6px}
.sample-loupe i {position:absolute;top:6px;left:6px;width:72px;height:72px;background:linear-gradient(to right,#0002 1px,transparent 1px),linear-gradient(to bottom,#0002 1px,transparent 1px);background-size:8px 8px}
.sample-loupe i::after {content:"";position:absolute;top:32px;left:32px;width:8px;height:8px;box-shadow:0 0 0 1px black,0 0 0 2px white}
.sample-loupe span {display:flex;align-items:center;gap:6px;margin-top:6px;font:11px/16px monospace}
.sample-loupe span::before {content:"";width:12px;height:12px;background:var(--sample);border-radius:2px;box-shadow:inset 0 0 0 1px #0002}
.paint-picker-surface > div {display:flex;gap:4px;margin-top:8px}
.paint-picker input[type="range"] {appearance:none;display:block;width:100%;height:12px;padding:0;margin:14px 0;touch-action:none;cursor:pointer;border-radius:8px;background:var(--fade,linear-gradient(to right,transparent,var(--paint))),repeating-conic-gradient(#ccc 0 25%,white 0 50%) 0/8px 8px}
.paint-picker input[data-test-id="color-slider-hue"] {background:linear-gradient(to right,red,#ff0,#0f0,#0ff,blue,#f0f,red)}
.paint-picker input[type="range"]::-webkit-slider-thumb {appearance:none;width:16px;height:16px;border:2px solid white;background:transparent;box-shadow:0 0 0 1px #0005;border-radius:50%}
.paint-picker button.paint-area {position:relative;display:block;width:100%;height:auto;aspect-ratio:1;padding:0;margin-top:10px;overflow:hidden;touch-action:none;cursor:crosshair;background:linear-gradient(transparent,black),linear-gradient(to right,white,hsl(var(--hue) 100% 50%))}
.paint-area canvas {pointer-events:none;position:absolute;inset:0}
.paint-area i {z-index:1;position:absolute;pointer-events:none;transform:translate(-50%,-50%);width:11px;height:11px;border-radius:50%;border:2px solid white;box-shadow:0 0 2px #0009}
.paint-picker select {align-self:end;width:62px;padding:3px}
.paint-picker label {display:grid;text-align:center;gap:4px}
.paint-picker .paint-tracks {display:grid;gap:10px;margin-top:14px;width:250px}
.paint-picker .paint-tracks label {grid-template-columns:40% 1fr;align-items:center;text-align:start}
.paint-picker .paint-tracks input {margin:0}
.paint-tracks small {font-size:11px;color:var(--muted)}
.paint-picker input {width:43px;min-width:0;text-align:center;padding:4px}
.decoration-color button.paint-trigger {width:22px;padding:3px;margin:0;background:transparent}
.decoration-color {margin-top:8px;font-size:12px}
.decoration-color div {display:flex;align-items:center;gap:6px;margin-top:4px}
.decoration-color input {min-width:0;flex:1;font-family:monospace}
.decoration-color i {display:block;width:16px;height:16px;border-radius:3px;box-shadow:0 0 0 1px var(--muted)}
.decoration-color button {margin-inline-start:auto;text-align:center;width:28px;height:28px}
.font-features, .named-features, .underline-options {display:grid;gap:6px;margin-top:8px}
.named-features button {overflow-wrap:anywhere;height:auto;min-height:24px;white-space:normal}
.font-features .more-features::after {display:none}
.font-features select, .underline-options select {margin-top:4px;color:var(--surface)}
.underline-length {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;gap:4px}
.paint-picker [data-channel]:is(:not(:focus), [data-scrub]), .truncation input:not(:focus), .font-size input:not(:focus), .font-axes input:not(:focus), .text-lengths input:not(:focus), .paragraph-lengths input:not(:focus), .underline-length input:not(:focus) {cursor:ew-resize;touch-action:none}
.underline-length span {overflow-wrap:anywhere}
:is(.font-features,.underline-options) button {display:flex;align-items:center;justify-content:space-between;font-size:12px}
:is(.font-features,.underline-options) button::after {content:"";flex:none;width:20px;height:12px;border-radius:6px;background:var(--muted);box-shadow:inset 8px 0 var(--surface)}
:is(.font-features,.underline-options) button[aria-checked=true]::after {background:var(--primary);box-shadow:inset -8px 0 var(--surface)}
.text-box-options {margin-top:12px}
.text-box-options label {min-width:0}
.text-box-options select {display:block;margin-top:4px;color:var(--surface);text-overflow:ellipsis}
.paragraph-lengths {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px;align-items:end}
.paragraph-lengths label {min-width:0;overflow-wrap:anywhere}
.text-buttons {display:flex;gap:8px;margin-top:12px}
.mirrored .text-alignment {direction:rtl}
.text-lists {direction:ltr}
.text-buttons div {display:flex;flex:4;min-width:0}
.text-buttons div+div {flex:3}
.text-buttons button {display:grid;place-items:center;flex:1;min-width:0;padding:0;height:28px}
.text-buttons button[aria-pressed=true] {background:var(--selected);color:var(--surface)}
.font-axes, .text-lengths {margin-top:8px;align-items:end}
.height-mode {grid-column:1/-1;display:flex;align-items:center;gap:6px}
.height-mode select {min-width:0;width:50%;margin-inline-start:auto;color:var(--surface)}
.font-axes label, .text-lengths label {min-width:0;overflow-wrap:anywhere}
.text-case {display:block;margin-top:12px}
.font-face {margin-top:12px;align-items:end}
.font-face .font-family, .truncation .text-resize {grid-column:1/-1}
.font-face label {min-width:0;overflow-wrap:anywhere}
.font-face select {width:100%;min-width:0;color:var(--surface)}
.text-case select {display:block;margin-top:4px;color:var(--surface)}
.text-link {display:flex;align-items:end;gap:6px;margin-top:12px}
.text-link label {min-width:0;flex:1}
.text-link input[aria-invalid] {outline:2px solid var(--error)}
.text-link button {display:grid;place-items:center}
.fields {display:grid;grid-template-columns:1fr 1fr;gap:8px}
.vector-inspector {margin-block:8px;grid-template-columns:minmax(0,1fr)}
.vector-inspector select {display:block;width:100%;margin-top:4px;text-overflow:ellipsis}
.vector-inspector button {white-space:normal}
#icon-picker {margin-block:8px 12px}
#icon-picker input {box-sizing:border-box;width:100%}
#icon-picker p {margin-block:8px 0}
#icon-picker > div {display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:4px;margin-top:8px;max-height:176px;overflow:auto}
#icon-picker > div button {display:grid;place-items:center;height:36px;padding:0;background:#fff}
#icon-picker img {width:24px;height:24px}
#photo-picker {margin-block:8px 12px}
#photo-picker label {display:block;margin-block:6px}
#photo-picker :is(input,select) {box-sizing:border-box;width:100%}
#photo-picker p {margin-block:8px 0}
#photo-picker > div {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:8px;max-height:220px;overflow:auto}
#photo-picker > div button {display:block;width:100%;height:64px;padding:0;overflow:hidden}
#photo-picker img {display:block;width:100%;height:100%;object-fit:cover}
#photo-picker a {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#image-crop {margin-block:8px 12px}
#image-crop label {min-width:0}
:is([data-layout-field=gridColumnGap],[data-layout-field=gridRowGap]) {min-width:0;overflow-wrap:anywhere}
.layout-sizing {margin-top:8px;grid-template-columns:repeat(2,minmax(0,1fr))}
.layout-sizing [data-layout-field] {min-width:0;font-size:12px}
.layout-sizing [data-layout-field] select {background:transparent;margin-top:0;padding:2px 0}
.layout-mode {display:block;margin-top:8px}
.layout-mode select {width:100%}
.grid-track-heading {display:flex;align-items:center;justify-content:space-between;margin-block:8px 4px}
.grid-track-list {display:grid;gap:4px}
.grid-track {display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,1.5fr) auto;align-items:center;gap:4px}
.grid-track select {grid-column:3;text-overflow:ellipsis}
.grid-track select:enabled {color:var(--surface)}
:is(.layout-mode,.layout-sizing) select {display:block;margin-top:4px;text-overflow:ellipsis}
:is(.layout-mode,.layout-sizing) select:enabled {color:var(--surface)}
.flex-alignment {display:flex;flex-wrap:wrap;margin:12px 0 8px;align-items:start}
.flex-alignment > :last-child {flex:1 1 7em;min-width:0;overflow-wrap:anywhere}
.flex-align-grid {display:grid;flex:0 1 76px;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
.flex-align-grid button {display:grid;place-items:center;padding:0;min-height:24px}
.flex-align-grid button::after {content:"";width:4px;height:4px;border-radius:100%;background:currentColor}
.flex-alignment > :last-child > [data-layout-field] + [data-layout-field] {margin-top:6px}
.auto-gap,.layout-wrap {margin-top:4px;font-size:12px}
.layout-wrap {margin-top:6px}
.flex-align-grid button[aria-pressed=true],.auto-gap[aria-pressed=true],.layout-wrap[aria-pressed=true] {background:var(--selected);color:var(--surface);box-shadow:inset 0 0 0 1px var(--primary)}
.padding-toggle {grid-column:1/-1;justify-self:start;font-size:12px}
.padding-toggle[aria-pressed=true] {background:var(--selected);color:var(--surface)}
input:enabled {color:var(--surface)}
input {display:block;width:100%;margin-top:4px;font-variant-numeric:tabular-nums}
.variable-collection-add {margin-block-start:12px;max-inline-size:100%;overflow-wrap:anywhere}
.variable-collections {margin-block:12px;grid-template-columns:minmax(0,1fr);gap:12px}
.variable-collections .fields {align-items:end}
.variable-collections label {min-width:0;overflow-wrap:anywhere}
.collection-name {grid-column:1/-1;display:flex;align-items:end;gap:8px}
.collection-name label {flex:1}
.collection-name button {max-width:50%;overflow-wrap:anywhere;text-align:center}
.collection-heading,.collection-mode {display:grid;grid-template-columns:1fr 1fr;align-items:stretch;row-gap:5px}
.collection-heading label,.collection-mode label {grid-column:1/-1}
.collection-heading select {display:block;max-inline-size:100%;margin-top:4px}
.collection-heading button,.collection-mode button {max-width:100%;padding-inline:4px}
.collection-heading button:last-child,.collection-mode button:last-child {grid-column:1/-1}
.collection-mode > span {place-self:center;padding:3px 8px;border-radius:6px;background:var(--selected);color:var(--surface);overflow-wrap:anywhere}
.variable-browser {margin-block:12px}
.variable-browser label,.variable-browser select {display:block}
.variable-browser label + label,.variable-browser select {margin-top:4px}
.variable-browser select {text-overflow:ellipsis}
.variable-css-name {position:relative}
.variable-css-name [aria-hidden] {position:absolute;left:8px;bottom:8px;font:13px monospace;direction:ltr;pointer-events:none}
.variable-css-name input {font:13px monospace;padding-left:26px}
.variable-css-name input[aria-invalid=true] {outline:2px solid var(--error)}
#variable-css-error {color:var(--error)}
#variable-css-error,#variable-css-hint {display:block;margin-block-start:4px;overflow-wrap:anywhere}
.variable-description textarea {box-sizing:border-box;display:block;width:100%;margin-top:4px;resize:vertical;font:inherit;color:var(--surface);background:var(--field);border:0;border-radius:6px;padding:8px}
.variable-scopes {border:0;padding:0;margin:8px 0;min-inline-size:0;overflow-wrap:anywhere}
.variable-scopes legend {padding:0;margin-block-end:4px}
.variable-scopes label {display:flex;align-items:center;gap:6px;min-height:22px}
.variable-scopes input {width:auto;margin:0;flex:none;accent-color:var(--primary)}
.variable-publishing-visibility {margin-block:8px;overflow-wrap:anywhere}
.variable-publishing-visibility label {display:flex;align-items:center;gap:6px}
.variable-publishing-visibility input {width:auto;margin:0;flex:none;accent-color:var(--primary)}
.variable-duplicate,.variable-remove {display:block;max-width:100%;margin-top:4px;overflow-wrap:anywhere}
.variable-group {margin-top:8px}
.variable-group button {margin-top:4px;max-inline-size:100%;overflow-wrap:anywhere}
.variable-type-filter {margin-block:8px;overflow-wrap:anywhere}
.variable-type-filter summary {cursor:pointer}
.variable-type-filter fieldset {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;margin:4px 0 0;padding:4px;border:0}
.variable-type-filter button {grid-column:1/-1;justify-self:start}
.variable-type-filter fieldset label {display:flex;align-items:center;gap:4px;margin:0}
.variable-type-filter input {width:auto;margin:0;flex:none}
.variable-order {margin-top:8px}
.variable-order > .variable-group-filter {margin-block:4px}
.variable-order ol {max-block-size:12rem;overflow:auto;margin-block:4px;padding-inline-start:1.5em}
.variable-order li {padding-block:2px;overflow-wrap:anywhere}
.variable-order li > label {display:flex;align-items:baseline;gap:4px}
.variable-order li > label input {width:auto;margin:0}
.variable-order li[aria-current=true] > label {font-weight:600}
.variable-order button {max-inline-size:100%;margin-inline-end:4px;overflow-wrap:anywhere}
.variable-alias,.variable-expression {min-width:0;overflow-wrap:anywhere;color:var(--muted);font-size:12px}
.variable-expression label {display:block}
.variable-easing {grid-column:1/-1}
.variable-easing select {display:block;width:100%;margin:4px 0;color:var(--surface)}
.variable-alias select,.variable-alias button {display:block;margin-top:4px}
.variable-alias select {text-overflow:ellipsis}
.variable-alias button {max-width:100%;font-size:inherit;overflow-wrap:anywhere}
.variable-formula-menu {display:block;margin-top:8px;text-overflow:ellipsis}
.variable-values textarea {display:block;width:100%;margin-top:4px;resize:vertical;font:inherit;color:var(--surface);background:var(--field);border:0;border-radius:6px;padding:8px}
.variable-values input[type=checkbox] {width:auto}
.variable-values > :has(.variable-css-expression) {grid-column:1/-1}
.variable-css-expression button {margin-top:4px;max-width:100%;font-size:12px;overflow-wrap:anywhere}
.variable-css-expression [role=status] {display:inline-block;margin-inline-start:6px;color:var(--muted);font-size:12px}
.variable-css-field {position:relative;margin-top:4px;border-radius:6px;background:var(--field)}
.variable-css-field .variable-css-source,.variable-css-pills {font:12px/1.5 monospace;box-sizing:border-box;padding:8px;white-space:pre-wrap;overflow-wrap:break-word}
.variable-css-field .variable-css-source {position:relative;margin:0;background:transparent}
.variable-css-pills {position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none;color:transparent}
.variable-css-pills [data-reference] {background:color-mix(in srgb,var(--primary) 17%,var(--field));border-radius:5px;outline:1px solid color-mix(in srgb,var(--primary) 48%,transparent);box-decoration-break:clone}
.variable-css-source[aria-invalid=true] {outline:2px solid var(--error)}
.variable-css-expression small {display:block;margin-top:4px;color:var(--error)}
.variable-css-editor button {color:var(--primary)}
.variable-css-picker {margin-block:6px;padding:6px;border:1px solid var(--border);border-radius:8px}
.variable-css-picker input {width:100%;box-sizing:border-box;color:var(--surface)}
.variable-css-picker [role=listbox] {max-height:200px;overflow:auto}
.variable-css-picker [role=group] {padding:6px 2px 0}
.variable-css-picker [role=option] {display:flex;justify-content:space-between;gap:6px;padding:5px 6px;border-radius:4px;cursor:pointer;color:var(--surface)}
.variable-css-picker [role=option] bdi:last-child {color:var(--muted);font-variant-numeric:tabular-nums}
.variable-css-picker [aria-selected=true] {background:var(--selected)}
.variable-css-picker [role=option]:hover {background:var(--hover)}
.statuses {margin-block:12px}
.statuses small {display:block;margin-top:4px;color:var(--muted)}
.status-heading {display:flex;align-items:center;gap:4px;margin:12px 0 9px}
.status-heading h3 {flex:1;margin:0}
.status-choice {display:flex;align-items:center;gap:6px}
.status-states {list-style:none;margin:0;padding:0}
.status-states li {display:flex;align-items:center;gap:6px;padding-block:2px}
.status-dot {display:inline-block;flex:none;width:10px;height:10px;border-radius:50%}
.status-labels {position:absolute;overflow:hidden;pointer-events:none}
.status-label {
  position:absolute;transform:translateY(calc(-100% - 3px));display:flex;align-items:center;gap:4px;
  padding:1px 6px;font-size:11px;white-space:nowrap;pointer-events:auto;border:1px solid var(--border);border-radius:8px
}
.status-label span {overflow:hidden;text-overflow:ellipsis}
.status-menu {position:fixed;box-sizing:border-box;max-height:calc(100dvh - 8px);overflow:auto;inset:auto;margin:0;padding:4px;min-width:180px;max-width:90vw;background:var(--panel);border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 24px #18244126}
.status-menu button {display:flex;align-items:center;gap:6px;width:100%;background:var(--panel);color:var(--surface);text-align:start}
.status-menu button:disabled {color:var(--muted)}
.status-menu button:is(:focus,:hover) {background:var(--selected)}
.status-menu [aria-checked=true]::after {content:"✓";margin-inline-start:auto}
.statuses-dialog {
  width:min(30rem,calc(100% - 24px));max-height:calc(100% - 24px);padding:16px;color:var(--surface);
  background:var(--panel);border:1px solid var(--border);border-radius:12px
}
.statuses-dialog h2 {font-size:1rem;margin:0 0 8px}
.statuses-dialog h3 {font-size:.875rem;margin:8px 0 4px}
.statuses-dialog ul {list-style:none;margin:8px 0;padding:0}
.status-row, .status-new {display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-bottom:4px}
.status-row input:not([type=color]), .status-new input {flex:1;width:auto;margin:0}
.status-row input[type=color] {width:32px;height:32px;margin:0;padding:4px}
.status-row small {flex-basis:100%;color:var(--muted)}
.status-removed {margin-block:8px}
.status-removed label {display:block;margin-block:4px}
.statuses-dialog [role=alert] {color:var(--error)}
.status-actions {display:flex;justify-content:flex-end;gap:4px;margin-top:12px}
.shared-styles {margin-block:12px}
.shared-styles > div {margin-block:8px}
.shared-styles select {display:block;margin-top:4px;text-overflow:ellipsis}
.shared-styles form {display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.shared-styles form input {margin-top:0}
.shared-styles button {font-size:12px;overflow-wrap:anywhere;max-width:100%}
.shared-styles details {margin-block:8px;overflow-wrap:anywhere}
.shared-styles summary {cursor:pointer;font-weight:500}
.shared-styles details label {display:block;margin-top:8px}
small,label,output {color:var(--muted);font-size:12px}
output {display:block;margin:14px 0}
output.error {overflow-wrap:anywhere;color:var(--error)}
strong,header {display:block;overflow-wrap:anywhere}
select {width:100%}
a {display:inline-block;margin:10px 0;color:var(--primary)}
[hidden] {display:none!important}
.presentation-notes {white-space:pre-wrap;overflow-wrap:anywhere}
.presentation-speaker {margin-block-start:4px}
.slide-filmstrip-header {display:flex;align-items:center;justify-content:space-between;gap:8px;margin-block-start:8px}
.slide-filmstrip {display:grid;gap:8px;max-block-size:14rem;overflow:auto;margin-block:8px;padding:4px}
.slide-filmstrip [role=group] {display:grid;gap:4px;min-width:0}
.slide-filmstrip [role=group] > span,.slide-filmstrip-skipped {font-size:.85em}
.slide-filmstrip-disclosure {justify-self:start;text-align:start;font-size:.85em}
.slide-filmstrip-disclosure::before {content:"▸";display:inline-block;margin-inline-end:.4em}
.slide-filmstrip-disclosure:dir(rtl)::before {transform:scaleX(-1)}
.slide-filmstrip-disclosure[aria-expanded=true]::before {content:"▾";transform:none}
.slide-filmstrip-disclosure:focus-visible {outline:2px solid var(--primary);outline-offset:-2px}
.slide-filmstrip [role=option] {display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:start;user-select:none}
.slide-filmstrip [data-drop="before"] {box-shadow:inset 0 2px 0 0 var(--primary)}
.slide-filmstrip [data-drop="after"] {box-shadow:inset 0 -2px 0 0 var(--primary)}
.slide-filmstrip [role=option] bdi {flex:1;overflow-wrap:anywhere;min-width:0}
.slide-filmstrip-thumbnail {order:-1;flex:none;width:64px;height:36px;border-radius:3px;background:var(--selected);pointer-events:none}
.slide-filmstrip [aria-selected=true] {color:var(--primary);background:var(--selected)}
.slide-filmstrip [role=option]:focus-visible {outline:2px solid var(--primary);outline-offset:-2px}
.slide-notes-editor {display:grid;gap:6px;margin-block:8px}
.slide-notes-editor label {display:grid;gap:4px}
.slide-moves:not([hidden]) {display:flex;flex-wrap:wrap;gap:6px}
.slide-moves button {flex:auto}
.slide-moves select,.slide-size-preset {width:100%;min-width:0}
.slide-notes-editor textarea {box-sizing:border-box;width:100%;min-width:0;resize:vertical;font:inherit}
.slide-resize-editor {display:grid;gap:6px;margin-block:8px}
.slide-resize-editor .slide-size {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.slide-size label {display:grid;gap:4px}
.slide-size input {box-sizing:border-box;width:100%;min-width:0}
.slide-scale-content {display:flex;align-items:center;gap:6px}
.slide-scale-content input {width:auto;margin:0;accent-color:var(--primary)}
.drawer,.mobile-history {display:none}

  .compact:not(.home,.tour,.drawer-full,.short) .mobile-history {
    grid-area:1/1;align-self:start;display:flex;gap:6px;padding:2px 8px;background:var(--canvas)
  }
  .compact.mirrored .mobile-history {flex-direction:row-reverse}
  .compact:not(.home,.tour,.drawer-full,.short) main {margin-top:48px}
.mobile-history > button {width:44px;height:44px;padding:0;text-align:center;display:grid;place-items:center;background:var(--panel)}
.mobile-file {margin-left:auto}
.mirrored .mobile-file {margin:0 auto 0 0}
#mobile-files {position:fixed;inset:108px 8px auto auto;margin:0;width:min(224px,95vw);max-height:calc(100vh - 120px);padding:6px;color:var(--surface);background:var(--panel);border:1px solid var(--border);border-radius:12px;box-shadow:0 6px 24px #18244126}
.mirrored #mobile-files {inset:108px auto auto 8px}
#mobile-files button {width:100%;min-height:44px;background:var(--panel);overflow-wrap:anywhere}
#mobile-files button:is(:focus,:hover) {background:var(--selected);color:var(--surface)}
.arabic #mobile-files button {direction:rtl}
.mirrored #mobile-files button {text-align:right}
.mobile-history button[aria-disabled=true] {color:var(--muted);cursor:default}
.mobile-history button[aria-disabled=false]:hover {background:var(--selected)}
.mobile-history button[data-action=redo] svg,.mirrored .mobile-history button[data-action=undo] svg {transform:scaleX(-1)}
.mirrored .mobile-history button[data-action=redo] svg {transform:none}
.compact:not(.home,.tour) {grid-template-columns:minmax(0,1fr);--drawer-size:0px;--drawer-bar:64px;
 grid-template-rows:minmax(0,1fr) var(--drawer-bar) clamp(0px,calc(var(--drawer-height,var(--drawer-size)) - var(--drawer-bar)),calc(100% - var(--drawer-bar) - 36px))}
.compact:not(.home,.tour):not([data-drawer=""]) {--drawer-size:calc(300vh / 7)}
.compact:not(.home,.tour) main {grid-area:1/1}
.compact:not(.home,.tour) .drawer {grid-area:2/1;display:flex;gap:4px;position:relative;padding:24px 4px 4px;border-top:1px solid var(--border)}
.compact.drawer-full:not(.home,.tour):not([data-drawer=""]) {--drawer-size:calc(100vh - 94px)}
.drawer-grip {position:absolute;inset:0 0 auto;height:24px;display:grid;place-items:center;touch-action:none;cursor:ns-resize;outline-offset:-3px}
.drawer-grip::before {content:"";width:36px;height:4px;border-radius:2px;background:var(--muted)}
@media(pointer:coarse){.compact:not(.home,.tour){--drawer-bar:74px}}
.compact.mirrored .drawer {flex-direction:row-reverse}
.drawer button {flex:1;text-align:center;background:var(--panel);font-weight:600;overflow-wrap:anywhere}
.drawer button[aria-expanded=true] {color:var(--surface);background:var(--selected)}
@media(pointer:coarse){.drawer button,.compact .layers button {min-height:44px}}
.compact:not(.home,.tour) aside {grid-area:3/1;display:none}
.compact:not(.home,.tour)[data-drawer="layer-panel"] #layer-panel,
.compact:not(.home,.tour)[data-drawer="design-panel"] #design-panel {display:block}
.compact:not(.home,.tour):not([data-drawer="design-panel"]) #design-panel:has(output.error,output.saved) {
  display:block;grid-area:1/1;align-self:end;max-height:40%;padding:6px 12px;background:var(--panel);z-index:1
}
.compact:not(.home,.tour):not([data-drawer="design-panel"]) #design-panel:has(output.saved) {
  pointer-events:none;justify-self:center;border-radius:8px;margin-bottom:6px
}
.compact:not(.home,.tour):not([data-drawer="design-panel"]) output.saved {margin:0;overflow-wrap:anywhere}
.compact:not(.home,.tour):not([data-drawer="design-panel"]) #design-panel > :not(output) {display:none}
/* At full height the canvas strip cannot fit even one status line. */
.compact.drawer-full:not(.home,.tour)[data-drawer="layer-panel"]:has(output.error,output.saved) {
  grid-template-rows:clamp(36px,calc(100% - var(--drawer-height,var(--drawer-size))),100%) var(--drawer-bar) minmax(0,1fr) auto
}
.compact.drawer-full:not(.home,.tour)[data-drawer="layer-panel"] #design-panel:has(output.error,output.saved) {
  grid-area:4/1;max-height:30vh;max-width:100%;margin:0
}
.compact.drawer-full[data-drawer="layer-panel"] output {margin:0}
.component-properties,.library-panel {margin-top:12px}
#variant-properties fieldset,#slot-properties fieldset,#instance-swap-properties fieldset,.property-definition fieldset,.exposed-instances fieldset {border:0;padding:0;margin:0;min-width:0}
#slot-properties fieldset,#slot-properties form {display:grid;gap:8px;min-width:0}
#slot-properties summary {cursor:pointer;font-weight:600;overflow-wrap:anywhere}
#slot-properties details {border-block-start:1px solid var(--border);padding-block:6px;min-width:0}
#slot-properties form,#slot-properties .slot-content {margin-top:8px}
#slot-properties select {width:100%;min-width:0;text-overflow:ellipsis}
#slot-properties label {display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
#slot-properties input,#slot-properties textarea {inline-size:100%;min-width:0}
#slot-properties textarea {resize:vertical;font:inherit;color:inherit;background:var(--field);border:1px solid var(--border);border-radius:4px;padding:4px}
#slot-properties .slot-toggle {display:flex;align-items:center;gap:6px}
#slot-properties input[type=checkbox] {inline-size:auto;flex:none}
.slot-limits {display:grid;grid-template-columns:1fr 1fr;gap:6px}
.slot-choices {display:grid;gap:4px;max-height:128px;overflow:auto;padding:4px}
.slot-actions {display:flex;flex-wrap:wrap;gap:6px}
#variant-properties fieldset,#variant-properties details[open] > div {display:grid;gap:8px}
#variant-properties summary {cursor:pointer;font-weight:600;overflow-wrap:anywhere}
#variant-properties label {display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
#variant-properties select {width:100%;text-overflow:ellipsis}
#variant-properties details {border-block-start:1px solid var(--border);padding-top:8px;min-width:0}
#variant-properties details[open] > div {margin-top:8px}
#variant-properties .property-management + .property-management {padding-top:8px;border-block-start:1px solid var(--border)}
.property-values:not(:empty),.property-create:not([hidden]) {display:grid;gap:6px;margin-bottom:8px}
.property-values > label,.property-values > form,.property-definition {padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--field);overflow-wrap:anywhere}
.property-values > label,.property-definition > label {display:flex;align-items:center;gap:8px}
.property-values > label input,.property-definition > label input {flex:none;inline-size:auto}
.property-values > form,.property-definition,.property-definition > form:not(.property-management) {display:grid;gap:6px;min-width:0}
.property-values > form button,.property-definition > form button {justify-self:start}
.property-management {display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.property-binding {display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.property-binding button {flex:none;max-inline-size:56%;font-size:12px;text-align:center;white-space:normal;overflow-wrap:anywhere}
.property-binding button:focus-visible {outline:2px solid var(--primary);outline-offset:1px}
.property-management input,.property-management button,.property-binding button {background:var(--panel);border:1px solid var(--border)}
.property-management input {inline-size:100%;min-width:0}
.property-values small {display:block;color:var(--muted)}
.exposed-instances h4 {margin:8px 0 4px;overflow-wrap:anywhere}
.property-create label,.property-values form label {display:grid;gap:4px;min-width:0}
.property-create input,.property-create select,.property-values textarea {inline-size:100%;min-width:0}
.property-values textarea {resize:vertical;font:inherit;color:inherit;background:var(--panel);border:1px solid var(--border);border-radius:4px;padding:4px}
.library-list,.library-assets,.library-changes {display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.library-assets-heading {margin:8px 0 4px}
.library-row {display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--field)}
.library-row small {color:var(--muted)}
.library-preview {margin-top:8px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--secondary)}
.library-preview-status {color:var(--muted);margin-bottom:6px}
.library-change {display:flex;flex-direction:column;gap:4px;padding:6px;border:1px solid var(--border);border-radius:4px;background:var(--panel)}
.library-change label {display:flex;align-items:center;gap:6px}
.library-thumbs {display:grid;grid-template-columns:1fr 1fr;gap:6px}
.library-thumbs figure {margin:0;display:flex;flex-direction:column;gap:2px}
.library-thumbs figcaption {font-size:11px;color:var(--muted)}
.library-thumbs img {width:100%;height:auto;max-height:72px;object-fit:contain;border:1px solid var(--border);border-radius:4px;background:var(--canvas)}
.library-actions {display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
`;
