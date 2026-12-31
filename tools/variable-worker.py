"""Compare variable and style text reflow in the FIG worker with pinned Core."""
import argparse
from pathlib import Path
import shutil
from shutil import copytree
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "parity"))
from run import LEDGER, ROOT, SOURCE, WORK, runtime
from file import bundle, bundle_web_helpers


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-range-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-removal-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-style-binding-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-rename-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-binding-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-formula-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-document-variable-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-easing-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-collection-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-mode-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-add-mode-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-duplicate-mode-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-default-mode-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-remove-mode-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-remove-collection-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-add-collection-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-add-variable-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-rename-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-remove-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-duplicate-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-reorder-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-group-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-group-filter-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-filtered-reorder-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-type-filter-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-description-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-publishing-visibility-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-scopes-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-css-name-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-unit-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-variable-expression-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-css-picker-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-css-completion-visual", type=Path, metavar="PNG")
    parser.add_argument("--write-css-pill-visual", type=Path, metavar="PNG")
    control = parser.add_mutually_exclusive_group()
    control.add_argument("--negative-control", action="store_true", help="keep the saved boxes instead of measuring")
    control.add_argument("--base-admission", action="store_true", help="admit variable/style intents without installing the measurer")
    control.add_argument("--modes", action="store_true", help="check selected-layer modes, raster and FIG round trip")
    control.add_argument("--bindings", action="store_true", help="check selected-layer bindings, raster, geometry and FIG round trip")
    control.add_argument("--values", action="store_true", help="edit variable values in the web workspace through undo and reopen")
    control.add_argument("--styles", action="store_true", help="edit shared styles in the web workspace through undo and reopen")
    args = parser.parse_args()
    if args.write_range_visual and not args.styles:
        parser.error("--write-range-visual requires --styles")
    if args.write_removal_visual and not args.styles:
        parser.error("--write-removal-visual requires --styles")
    if args.write_style_binding_visual and not args.styles:
        parser.error("--write-style-binding-visual requires --styles")
    if args.write_rename_visual and not args.styles:
        parser.error("--write-rename-visual requires --styles")
    if args.write_binding_visual and not args.styles:
        parser.error("--write-binding-visual requires --styles")
    if args.write_formula_visual and not args.values:
        parser.error("--write-formula-visual requires --values")
    if args.write_document_variable_visual and not args.values:
        parser.error("--write-document-variable-visual requires --values")
    if args.write_easing_visual and not args.values:
        parser.error("--write-easing-visual requires --values")
    if args.write_collection_visual and not args.values:
        parser.error("--write-collection-visual requires --values")
    if args.write_mode_visual and not args.values:
        parser.error("--write-mode-visual requires --values")
    if args.write_add_mode_visual and not args.values:
        parser.error("--write-add-mode-visual requires --values")
    if args.write_duplicate_mode_visual and not args.values:
        parser.error("--write-duplicate-mode-visual requires --values")
    if args.write_default_mode_visual and not args.values:
        parser.error("--write-default-mode-visual requires --values")
    if args.write_remove_mode_visual and not args.values:
        parser.error("--write-remove-mode-visual requires --values")
    if args.write_remove_collection_visual and not args.values:
        parser.error("--write-remove-collection-visual requires --values")
    if args.write_add_collection_visual and not args.values:
        parser.error("--write-add-collection-visual requires --values")
    if args.write_add_variable_visual and not args.values:
        parser.error("--write-add-variable-visual requires --values")
    if args.write_variable_rename_visual and not args.values:
        parser.error("--write-variable-rename-visual requires --values")
    if args.write_variable_remove_visual and not args.values:
        parser.error("--write-variable-remove-visual requires --values")
    if args.write_variable_duplicate_visual and not args.values:
        parser.error("--write-variable-duplicate-visual requires --values")
    if args.write_variable_reorder_visual and not args.values:
        parser.error("--write-variable-reorder-visual requires --values")
    if args.write_variable_group_visual and not args.values:
        parser.error("--write-variable-group-visual requires --values")
    if args.write_variable_group_filter_visual and not args.values:
        parser.error("--write-variable-group-filter-visual requires --values")
    if args.write_variable_filtered_reorder_visual and not args.values:
        parser.error("--write-variable-filtered-reorder-visual requires --values")
    if args.write_variable_type_filter_visual and not args.values:
        parser.error("--write-variable-type-filter-visual requires --values")
    if args.write_variable_description_visual and not args.values:
        parser.error("--write-variable-description-visual requires --values")
    if args.write_variable_publishing_visibility_visual and not args.values:
        parser.error("--write-variable-publishing-visibility-visual requires --values")
    if args.write_variable_scopes_visual and not args.values:
        parser.error("--write-variable-scopes-visual requires --values")
    if args.write_variable_css_name_visual and not args.values:
        parser.error("--write-variable-css-name-visual requires --values")
    if args.write_variable_unit_visual and not args.values:
        parser.error("--write-variable-unit-visual requires --values")
    if args.write_variable_expression_visual and not args.values:
        parser.error("--write-variable-expression-visual requires --values")
    if args.write_css_picker_visual and not args.values:
        parser.error("--write-css-picker-visual requires --values")
    if args.write_css_completion_visual and not args.values:
        parser.error("--write-css-completion-visual requires --values")
    if args.write_css_pill_visual and not args.values:
        parser.error("--write-css-pill-visual requires --values")
    bun = runtime()
    print("OpenPencil", LEDGER["source"], "· Bun", LEDGER["bun"], flush=True)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        work = Path(tmp)
        if args.base_admission or args.negative_control:
            from unittest.mock import patch

            def copy_engine(source, destination):
                copytree(source, destination)
                module = destination / "fig-document.mjs"
                script = module.read_text()
                if args.base_admission:
                    anchor = "await applyVariableOrStyleEdit(request)"
                    replacement = "view.apply(request)"
                else:
                    anchor = "const size = renderer.measureTextNode(node, width);"
                    replacement = "const size = { width: node.width, height: node.height };"
                if script.count(anchor) != 1:
                    raise ValueError("Missing measurement control target")
                module.write_text(script.replace(anchor, replacement))

            with patch("file.shutil.copytree", side_effect=copy_engine):
                bundle(work, work / "assets", False, "fig-worker.mjs", "worker.js")
        elif args.values or args.styles:
            copytree(ROOT / "app/modules/workspace/web", work / "site")
            bundle_web_helpers(work / "site")
            bundle(work, work / "site/engine", False, "fig-worker.mjs", "worker.js")
        else:
            bundle(work, work / "assets", False, "fig-worker.mjs", "worker.js")
        scripts = ROOT / "tools/session"
        reference = "binding-fixture.mjs" if args.bindings else "mode-fixture.mjs" if args.modes else "worker-reference.mjs"
        probe = "binding-worker.mjs" if args.bindings else "mode-worker.mjs" if args.modes else "variable-worker.mjs"
        if args.values:
            reference, probe = "value-fixture.mjs", "value-workspace.mjs"
        elif args.styles:
            reference, probe = "style-fixture.mjs", "style-workspace.mjs"
        subprocess.run([bun, "-e", (scripts / reference).read_text(), str(work)], cwd=SOURCE, check=True)
        command = ["node", scripts / probe, SOURCE, work]
        if args.write_visual:
            command.extend(["--write-visual", args.write_visual.resolve()])
        if args.write_range_visual:
            command.extend(["--write-range-visual", args.write_range_visual.resolve()])
        if args.write_removal_visual:
            command.extend(["--write-removal-visual", args.write_removal_visual.resolve()])
        if args.write_style_binding_visual:
            command.extend(["--write-style-binding-visual", args.write_style_binding_visual.resolve()])
        if args.write_rename_visual:
            command.extend(["--write-rename-visual", args.write_rename_visual.resolve()])
        if args.write_binding_visual:
            command.extend(["--write-binding-visual", args.write_binding_visual.resolve()])
        if args.write_formula_visual:
            command.extend(["--write-formula-visual", args.write_formula_visual.resolve()])
        if args.write_document_variable_visual:
            command.extend(["--write-document-variable-visual", args.write_document_variable_visual.resolve()])
        if args.write_easing_visual:
            command.extend(["--write-easing-visual", args.write_easing_visual.resolve()])
        if args.write_collection_visual:
            command.extend(["--write-collection-visual", args.write_collection_visual.resolve()])
        if args.write_mode_visual:
            command.extend(["--write-mode-visual", args.write_mode_visual.resolve()])
        if args.write_add_mode_visual:
            command.extend(["--write-add-mode-visual", args.write_add_mode_visual.resolve()])
        if args.write_duplicate_mode_visual:
            command.extend(["--write-duplicate-mode-visual", args.write_duplicate_mode_visual.resolve()])
        if args.write_default_mode_visual:
            command.extend(["--write-default-mode-visual", args.write_default_mode_visual.resolve()])
        if args.write_remove_mode_visual:
            command.extend(["--write-remove-mode-visual", args.write_remove_mode_visual.resolve()])
        if args.write_remove_collection_visual:
            command.extend(["--write-remove-collection-visual", args.write_remove_collection_visual.resolve()])
        if args.write_add_collection_visual:
            command.extend(["--write-add-collection-visual", args.write_add_collection_visual.resolve()])
        if args.write_add_variable_visual:
            command.extend(["--write-add-variable-visual", args.write_add_variable_visual.resolve()])
        if args.write_variable_rename_visual:
            command.extend(["--write-variable-rename-visual", args.write_variable_rename_visual.resolve()])
        if args.write_variable_remove_visual:
            command.extend(["--write-variable-remove-visual", args.write_variable_remove_visual.resolve()])
        if args.write_variable_duplicate_visual:
            command.extend(["--write-variable-duplicate-visual", args.write_variable_duplicate_visual.resolve()])
        if args.write_variable_reorder_visual:
            command.extend(["--write-variable-reorder-visual", args.write_variable_reorder_visual.resolve()])
        if args.write_variable_group_visual:
            command.extend(["--write-variable-group-visual", args.write_variable_group_visual.resolve()])
        if args.write_variable_group_filter_visual:
            command.extend(["--write-variable-group-filter-visual", args.write_variable_group_filter_visual.resolve()])
        if args.write_variable_filtered_reorder_visual:
            command.extend(["--write-variable-filtered-reorder-visual", args.write_variable_filtered_reorder_visual.resolve()])
        if args.write_variable_type_filter_visual:
            command.extend(["--write-variable-type-filter-visual", args.write_variable_type_filter_visual.resolve()])
        if args.write_variable_description_visual:
            command.extend(["--write-variable-description-visual", args.write_variable_description_visual.resolve()])
        if args.write_variable_publishing_visibility_visual:
            command.extend(["--write-variable-publishing-visibility-visual", args.write_variable_publishing_visibility_visual.resolve()])
        if args.write_variable_scopes_visual:
            command.extend(["--write-variable-scopes-visual", args.write_variable_scopes_visual.resolve()])
        if args.write_variable_css_name_visual:
            command.extend(["--write-variable-css-name-visual", args.write_variable_css_name_visual.resolve()])
        if args.write_variable_unit_visual:
            command.extend(["--write-variable-unit-visual", args.write_variable_unit_visual.resolve()])
        if args.write_variable_expression_visual:
            command.extend(["--write-variable-expression-visual", args.write_variable_expression_visual.resolve()])
        if args.write_css_picker_visual:
            command.extend(["--write-css-picker-visual", args.write_css_picker_visual.resolve()])
        if args.write_css_completion_visual:
            command.extend(["--write-css-completion-visual", args.write_css_completion_visual.resolve()])
        if args.write_css_pill_visual:
            command.extend(["--write-css-pill-visual", args.write_css_pill_visual.resolve()])
        if args.base_admission:
            command.append("--base-admission")
        if args.values or args.styles:
            fixtures = ("values.fig", "defaults.fig", "effects.fig", "remove-modes.fig", "remove-collections.fig",
                        "library-collections.fig", "add-variables.fig", "rename-variables.fig", "reorder-variables.fig",
                        "filter-variable-groups.fig", "reorder-filtered-variables.fig") \
                if args.values else ("styles.fig", "headings.fig")
            for name in fixtures:
                shutil.copyfile(work / name, work / "site" / name)
        subprocess.run(command, check=True)


if __name__ == "__main__":
    main()
