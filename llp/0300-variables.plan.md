# LLP 0300: Resolve styles, variables, formulas and tokens

**Type:** Plan
**Status:** Planned
**Source:** `packages/scene-graph/src/variables`, `packages/core/src/editor/variables`, `packages/core/src/editor/design-tokens.ts`, `packages/fig/tests/crate/variables.test.ts`, `tests/e2e/variables`
**Related:** LLP 0200, LLP 0207

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0300/variables` | Mode and alias changes propagate to the correct bound fields and survive export and undo. (Step 3) | — | unmeasured |

## Implementation

1. Port collection and mode editing, inherited mode selection, typed values, aliases, composed colors, formulas, binding controls and shared styles. Include timing and easing and unresolved diagnostics. Compare TS and Rust where supported.
2. Connect changes to layout and rendering. Import and export design tokens and CSS as supported. Preserve external references and variable identity across copies. Make cycle and missing-target behavior explicit.

## Verification

3. Use variable-override-precedence.fig and gold-preview.fig. Switch nested modes and modify an alias twice. Compare computed values, affected layers and style links after undo and reopen. Exercise a cycle and deleted collection without hangs or silent flattening.
