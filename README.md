# OpenPencil on Exact

This repository contains the port audit, executable reference checks and implementation plans. The first web workspace can edit a rectangle in a supported FIG and save a local copy.

**Start with [the LLP map](llp/0000-port.explainer.md).** For the reasoning read [the source audit](llp/0001-audit.research.md), [the proposed architecture](llp/0002-architecture.rfc.md) and [Exact host findings](llp/0004-hosts.research.md). [Verification](llp/0003-parity.spec.md) defines what counts as done.

Build the first working path on web and test its native boundary on macOS immediately. Let Exact own the workspace, commands, panels and app lifecycle. Put the document and drawing loop behind one app-owned view. Reuse the OpenPencil engine where it runs, and require independent proof for every replacement. A static shell, an embedded copy of the complete app or an import-only demo would leave the main risks unresolved.

## Initial scope

Ship a local-first editor on web and desktop. Files, recovery and local libraries work without an account or network. Keep standalone embeds, local CLI/MCP, direct AI providers and account-free peer collaboration in scope. Network features are optional.

[Cloud and bucket storage](llp/0403-cloud.plan.md) are deferred. The initial release has no sign-in, hosted workspaces, server sync, Cloud sharing or remote storage setup. [The integration boundary](llp/0002-architecture.rfc.md#d5-keep-cloud-optional) explains how to add them later.

## First checkpoint

The first checkpoint is a file a second editor can read. Open `gold-preview.fig`, add a rectangle, move it, undo, redo, save a copy and reopen in both editors. The [measured reference](evidence/reference.json) includes the expected layer and all 19 format adapter capabilities.

## Up to four canvas views on web and macOS

Open a local design and choose **View → Split right** for side-by-side canvases or **View → Split down** for stacked canvases. With the drawing focused, use Cmd + Shift + Backslash on macOS or Ctrl + Shift + Backslash on other web platforms to split right. Repeat either command in the active view to open up to four views. The new view starts active with an empty selection. Click a layer in either canvas to activate that view and select the layer in one click. Click the view header to switch without changing its selection. Each view remembers its own selection. Edits, Undo and Save Copy belong to the document.

Drag a divider to resize the views on either side of it. On Mac, press Tab from the canvas to reach the dividers. After the last divider, Tab visits visible tools such as **Spec** in a design, then **Commands**. On either platform, focus a divider and use Left/Right for side-by-side views or Up/Down for stacked views. Each press moves the divider by five percentage points until it reaches a size limit. Use **×** to close one view. Closing the active view activates the first remaining view. The toolbar’s **Close** closes the document tab.

With the canvas focused, press Cmd+Z to undo and Cmd+Shift+Z or Cmd+Y to redo. Use Ctrl on other web platforms. Each design keeps its own history across tab switches. When a text field has focus, the field handles these keys.

Choose **Commands** in a local design to search File, Edit, View and Help. Commands shows up to 12 results. In English, search for `zoom` to find Zoom in and Zoom out, `split` to find the split commands or `keyboard` to find Keyboard shortcuts. **Select previous tab** and **Select next tab** follow the tab bar order, including Home and file pickers. Either direction takes you to Home when the design is the only tab besides Home. From Home or a picker, use the tab bar to return. Under Help, **OpenPencil documentation**, **Community on Discord** and **OpenPencil on GitHub** open the OpenPencil site, Discord invite and repository in your browser. They need a network connection. Under File, **New design** opens a blank design and **New tab** opens the local file picker. Both keep the current tab and its unsaved work open. **Open…** lets you choose a local FIG to open in another tab. Cancelling leaves your design open. **Save Copy** saves a new local copy of the active design and leaves it open. The original file stays unchanged. **Close tab** closes the active document. If you have unsaved edits, choose Cancel to keep working, Discard to drop the edits or Save to create a copy before closing. Seven commands show their primary canvas shortcut beside the label. Use Ctrl in place of Cmd on Windows and Linux. Keyboard shortcuts also lists the alternate Redo binding. The Edit group uses the same history as the toolbar. Switching tabs shows the active document’s available actions. On the web, press Cmd+K or Ctrl+K anywhere in the design. In the macOS app, press Cmd+K with the canvas focused. Escape returns focus to the Commands button. Type part of a command name. Search ranks matches within each group and tolerates some typos. For example, `zoom ot` puts Zoom out first. Use the arrow keys to highlight a result and press Enter to run it. Escape closes the palette. On the web, opening Commands from X or Y commits a valid position edit. Escape, Close and Done in the shortcut guide return focus to that field. Disabled results stay visible. Running Undo, Redo or a View command from the palette returns keyboard focus to the active canvas, even when Zoom out is already at its limit.

Search for the translated **Keyboard shortcuts** title. In English, search for **keyboard**, **help**, **hotkeys** or **keys** and choose **Keyboard shortcuts** for the offline guide. Press Tab from Done to scroll the list with the keyboard in a short browser window. Done or Escape closes the guide. Home, New tabs, General settings, the welcome dialog, command palette, keyboard guide and unsaved changes prompt follow the system’s light or dark appearance. The toolbar and View menu follow the same appearance. Blue marks the active tab or Home. In View, use the up and down arrows to move between available commands. On the web, Escape returns focus to View.

Use **View** to zoom the active canvas to 100%, fit the page, zoom in or zoom out. Press Escape to close the menu and return focus to View. At four panes you can still zoom while both split commands are disabled.

Choose **50%**, **100%** or **200%** in a split view’s header. With one canvas, the zoom menu is above Layers on web and below the coordinate fields on macOS. Choosing a level activates that view and keeps its center in place. With the canvas focused, press Cmd and the equals or minus key to zoom in or out on macOS. Shift+= and minus also work. Cmd+0 or Shift+0 sets 100%. Shift+1 or Cmd+1 returns to Zoom to fit. Use Ctrl in place of Cmd on other web platforms. **Zoom to fit** returns to automatic sizing and includes every visible top-level layer. On very large pages, automatic sizing can go below 2%. Zoom out leaves that view unchanged. Splitting copies an explicit zoom into the new view. Each view can then zoom independently.

## Home and local document tabs

Choose **Settings → Language** to translate the headings, FIG instructions and New design, Open, Settings and Take the tour buttons on Home and New tab, the search prompt, Clear button, no-results message, Recent files heading, empty state, location labels and removal action. The toolbar also translates Home, Open, Close, Rectangle, Undo, Redo, Save Copy, the new tab button label and open picker tabs. The Working… message and Mac filename warning follow the selected language. If the browser cannot open a FIG, the guidance follows your language and the technical details stay in their original wording. On Mac, Save Copy also translates the button, guidance and copy suffix in the suggested filename. You still need a new filename because Save Copy cannot replace an existing file. Canvas controls use the selected language, including the position of each nested view. The View menu, File commands and command group headings follow your language too. Commands and keyboard help translate the search prompt, empty results, controls and shortcut instructions. General settings, recent file limits and validation messages update immediately without replacing your draft. The unsaved changes prompt follows the selected language and keeps Cancel focused. Saved and Unsaved indicators update on every open tab, including inactive tabs. Revision and node counts use the selected language and number formatting. The web editor uses the translated Layers and Design headings. Document, page and layer names stay the same. The choice takes effect immediately and stays on this device, even if you close Settings with Escape. If the browser refuses to save the choice, it applies until you reload the page. Until you choose a language, the translated text follows your browser or macOS preferences and falls back to English. The rest of the workspace is still in English.

With Home or a tab button focused, press Left or Right to select the next tab in that direction. Selection wraps at either end and focus stays on the button. Home or Page Up selects Home. End or Page Down selects the last tab.

Use **+** to open a New tab. Choose **Clear** on Home or in a New tab to empty the search and type a replacement immediately. On desktop, search receives focus when you launch Home, dismiss Welcome, open a New tab, switch to Home from Commands or close the last design and return to Home. If a browser save closes the design behind Settings or Commands, search waits until you dismiss the dialog. If the selected tab button already has focus, focus stays there. On touch screens, tap search to start typing. Home and each New tab remember separate searches while open. Search by visible file name or detail. Creating a design replaces the active New tab.

Choose **New design** to start with an empty page. Add a rectangle and use **Save Copy** to keep it. Home shows up to 10 recent browser copies or local Mac files by default. **Remove from recent** hides an entry and keeps the file. Web copies live in this browser until site data is cleared. Choose a numbered copy and use **Download FIG** to keep it outside this site. On Home and New tab, long storage errors scroll above the copy controls. New browser copies use the language selected when you start saving. Changing the language keeps the same copy selected and preserves existing filenames. If the write fails, your edits stay open for retry. If the copy was saved but the list failed to refresh, reload to find it in the numbered copies. Save any other unsaved tabs before reloading.

With Arabic selected, the toolbar, tabs, Home, browser copy footer, Settings, Commands, keyboard help, View menu and welcome and unsaved changes dialogs arrange controls from right to left. Select **عكس اتجاه الواجهة** to turn mirroring off or back on. **إعادة التعيين إلى الافتراضي** restores mirroring. This preference stays on this device when you switch languages. Home, New tab and Commands search fields follow the selected reading direction. Editor panel text follows the alignment preference. The canvas, zoom and X/Y controls keep their original positions.

To change the number of recent files, choose **Settings…** in Commands while editing a design, or open **Settings** on Home or a New tab. Escape discards an unapplied custom value. Choose 10, 25, 50 or 100, or enter a whole number from 1 to 1000 and press **Apply** to keep editing or **Done** to save and close. Presets take effect immediately. A checkmark identifies the current preset. **Reset to 10** restores the default. Raising the limit can reveal hidden entries until you save, reopen or remove a recent file. Changing the list never deletes the files.

**Open…** adds a document beside Home. Switch tabs to return to a file’s selection and undo history. On macOS, opening the same path returns to its tab. Browser file input supplies no stable path, so each successful open creates a tab. If the document worker fails to load, your current tab stays editable and you can retry **Open…**. **Close** affects the active document. For unsaved changes, **Save Copy** closes the tab after successfully writing a new copy. **Don’t Save** drops the edits. **Cancel** keeps the tab open, as does cancelling the file picker or a failed write. See [workspace progress](evidence/0201.md) for current limits.

## First launch

The welcome dialog follows the saved language or your device preferences. Choose **Start designing** to go straight to Home or **Take the tour** for an offline introduction. Pressing Escape also dismisses the welcome. The app remembers that choice on this device. Opening the demo link first shows **Continue** while the tour loads. No account, credentials or provider setup is required.

## Offline demo

Choose **Take the tour** on Home or open [the demo](http://127.0.0.1:8080/demo/) on the local web server. **Next** and **Previous** cycle through eight chapters. The read-only indicator and navigation buttons follow your language. Chapter names and artwork stay in the original language. The port shows a read-only preview of the bundled OpenPencil design. The interactive instructions inside the artwork refer to features of the original editor. Close the tab to return to your work.

## Run the first web workspace

After [reference setup](tools/parity/README.md) and [Chromium setup](evidence/0101.md), run `python3 tools/file.py` to verify the exchange in a disposable browser. Install Playwright WebKit with `.parity/source/node_modules/.bin/playwright install webkit` to include the direct demo launch check. The runner reports a skip when WebKit is missing. Both build scripts bundle the pinned command search helper in a disposable app copy before running Exact checks. Running `exact check web` directly in `app/` lacks that generated module. To use the app locally, build into a new directory and serve it on loopback.

```sh
python3 tools/file.py --build .parity/pencil
python3 -m http.server 8080 --bind 127.0.0.1 --directory .parity/pencil
```

Open [the workspace](http://127.0.0.1:8080/), choose **Open…** and select `.parity/source/tests/fixtures/gold-preview.fig`. Use **+ Rectangle**, drag the selected rectangle or edit X and Y. **Save Copy** creates a new browser-local copy. Use **Download FIG** to keep the file independently of site storage. This early version supports the [first-frame workflow](evidence/0103/README.md). Use test files.

## Replay the first file cases

[LLP 0100](llp/0100-baseline.plan.md) has a working headless reference runner. Follow [setup](tools/parity/README.md) once, then run `python3 tools/parity/run.py verify`. Use the same scenario files to compare future Exact adapters.

## Try the macOS experiment

After the same preparation, run `python3 tools/native.py` on Apple Silicon with Xcode and rustup for the [offline exchange check](evidence/0104/README.md). The default runs in the background. It skips three checks that require an active macOS window. Use `python3 tools/native.py --foreground` to include Cmd+K, Settings priority and saving behind a dialog. This can interrupt typing.

Run `python3 tools/native.py --check-panel` to bring the test app to the foreground and automatically cancel real Open and Save panels. It exercises both commands by click and Enter, plus toolbar Save Copy and Close → Save. For the interactive build, choose a fresh output folder.

```sh
python3 tools/native.py --build .parity/pencil-mac
open .parity/pencil-mac/Pencil.app
```

Use a disposable FIG such as `.parity/source/tests/fixtures/gold-preview.fig`. Choose Open…, add a rectangle, drag it and choose Close → Save with a new filename. Discarded edits cannot be recovered. The app uses a temporary local WebKit engine behind the Exact toolbar and AppKit canvas. Launch the packaged app so it can find its engine resources.

## Verify FIG preservation

After reference preparation, run `python3 tools/archive.py --fetch` to hydrate missing FIGs in the disposable export and verify all six files. Subsequent runs can omit `--fetch`. See the [archive results](evidence/0200/README.md) for memory use, schema changes and thumbnail limits.

## Verify document sessions

After reference preparation and [Chromium setup](evidence/0101.md), run `python3 tools/session.py`. [LLP 0102](evidence/0102.md) compares the shared document engine with OpenPencil in Bun and a browser worker. The [web file exchange](evidence/0103/README.md) exercises the Exact workspace.

## Run the audit checks

From the repo root, run these separately. Python 3.9+, Git and a POSIX shell are enough for the record and fixture checks.

```sh
python3 tools/record.py
python3 tools/record.py --source ../open-pencil
sh tools/probe.sh
```

The first checks document structure and prints ready work. The second also checks the source revision, paths and census. The probe uses the built SDK under `~/.exact/sdk` or `EXACT_ROOT`. It checks a disposable widget and known refusals. For the OpenPencil build, tests and fixture recovery see [the reproduction steps](evidence/README.md).
