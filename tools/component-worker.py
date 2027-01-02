"""Exercise component commands through the bundled FIG worker."""
from pathlib import Path
import subprocess
import tempfile

from file import ROOT, SOURCE, WORK, bundle, runtime


bun = runtime()
with tempfile.TemporaryDirectory(dir=WORK) as tmp:
    work = Path(tmp)
    bundle(work, work / "assets", False, "fig-worker.mjs", "worker.js")
    subprocess.run([bun, "-e", (ROOT / "tools/session/library-swap.mjs").read_text(),
                    str(work / "assets/wide-consumer.fig"), str(work / "assets/wide-v2.fig"), "wide"],
                   cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-panes.mjs").read_text(),
                    str(work / "assets/panes.fig"),
                    str(work / "assets/swap-bounds.fig"),
                    str(work / "assets/swap-width.fig"),
                    str(work / "assets/swap-bind.fig"),
                    str(work / "assets/visibility-bind.fig"),
                    str(work / "assets/visibility-unbind.fig"),
                    str(work / "assets/visibility-move.fig"),
                    str(work / "assets/text-bind.fig"),
                    str(work / "assets/text-unbind.fig"),
                    str(work / "assets/text-move.fig")], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-library.mjs").read_text(),
                    str(work / "assets/library-consumer.fig"),
                    str(work / "assets/library-v2.fig"),
                    str(work / "assets/library-plain.fig")], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-text.mjs").read_text(),
                    str(work / "assets/text-property.fig"),
                    str(work / "assets/bound-text.fig")], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-variant.mjs").read_text(),
                    str(work / "assets/variants.fig"),
                    str(work / "assets/variants-unlisted.fig")], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-slot.mjs").read_text(),
                    str(work / "assets/slots.fig"),
                    str(work / "assets/slot-targets.json")], cwd=SOURCE, check=True)
    subprocess.run([bun, "-e", (ROOT / "tools/session/component-exposure.mjs").read_text(),
                    str(work / "assets/nested-exposure.fig")], cwd=SOURCE, check=True)
    subprocess.run(["node", ROOT / "tools/session/component-worker.mjs", SOURCE, work / "assets"], check=True)
    subprocess.run([bun, "-e", """
import assert from "node:assert/strict";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import { readPublishedLibraryRevision } from "@open-pencil/core/library";
const [folder] = process.argv.slice(1);
const expected = await Bun.file(folder + "/workspace-swap-id.json").json();
let previous = null;
for (const index of [1, 2]) {
    const bytes = await Bun.file(folder + "/workspace-swap-" + index + ".fig").bytes();
    const revision = await readPublishedLibraryRevision(await parseFigFile(bytes));
    const asset = revision.manifest.assets.find(asset => asset.name === "Card");
    const card = revision.graph.getNode(asset.sourceId);
    assert.equal(card.componentPropertyDefinitions[0].id, expected);
    assert.equal(revision.graph.getNode(card.componentPropertyDefinitions[0].defaultValue).name,
        index === 1 ? "Small" : "Medium");
    assert.equal(revision.manifest.previousRevisionId, previous);
    assert.equal(revision.manifest.assets.some(asset => asset.name === "Theme"), index === 2);
    previous = revision.manifest.revisionId;
}
console.log("Workspace dispatch keeps the unsaved Icon ID across FIG publications and the first collection");
""", work / "assets"], cwd=SOURCE, check=True)
