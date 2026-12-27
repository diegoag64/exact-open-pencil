# LLP 0304: Import external documents and authored content

**Type:** Plan
**Status:** Active
**Source:** `packages/core/src/io/formats.ts`, `packages/pen/src`, `packages/sketch/src`, `packages/drawio/src`, `packages/mermaid/src`, `packages/pixso/src`, `packages/html-engine/crate`, `packages/core/tests/io/formats`, `tests/e2e/dom-css`
**Related:** LLP 0207, LLP 0208, LLP 0209
**Governs:** `engine/formats.mjs`, `engine/pixso.mjs`, `engine/authored-import.mjs`, `tools/formats.py`, `tools/formats/`

## Properties

| Id | Statement | Check | Status |
|---|---|---|---|
| `0304/formats` | Each supported reader yields equivalent editable layers and rejects malformed input without damaging the open file. (Step 3) | `python3 tools/parity/scratch.py run python3 tools/formats.py` | holds |

## Implementation

1. Implement dispatch from measured registry semantics including .pen, Sketch, draw.io and embedded diagram PNG/SVG, Mermaid and file-name collisions. Preserve the standalone Pixso archive API separately. Verify unsupported write directions.
2. Use Core orchestration for HTML, captured URLs, JSX and design assets. Keep browser capture and headless Blitz paths distinct. Resolve assets, CSS layout, fonts and outlines under explicit resource limits. Include SVG and raster placement via the proper UI entry.

## Verification

3. Compare hierarchy, positions, paints, symbol links and warnings with the source fixtures. Round-trip editable draw.io. Try malformed archives, missing fonts, a blocked URL and untrusted markup. Check no script execution, unexpected network request or partial insertion.

## Proof

[Step 1: Document dispatch and write directions](../evidence/0304.md). Core's
ordered registry routes local document reads and writes. An editable draw.io
PNG or SVG is a document by its compound name or draw.io MIME type; the
decoder then checks for the embedded diagram. Plain SVG and raster placement
are not registry document reads. Pixso remains a standalone archive codec.

[Step 2: Core orchestration for authored content and placement](../evidence/0304.md#step-2-core-orchestration-for-authored-content-and-placement).
Browser capture supplies computed styles and boxes to Core; raw HTML uses
headless Blitz and Core's bounded resource loader. Captured URLs use the
final web address as the HTML base and cannot read local assets. JSX and
design tokens use Core's rendering and import plans. Plain SVG and raster
go through a separate placement entry that takes an existing graph.

[Step 3: Fixture, round-trip, security and recovery verification](../evidence/0304.md#step-3-fixture-round-trip-security-and-recovery-verification).
The format checks compare editable layer structure and warnings on the
pinned fixtures, exercise an edited draw.io round trip, and verify that
malformed inputs leave the seeded graph intact. Raw HTML no longer loads
nested frame documents, and failed Design JSX insertion rolls back variable
definitions as well as layers.

Next: finish the 0207, 0208 and 0209 prerequisite plans before marking
this plan Complete and advancing to [LLP 0305](0305-exports.plan.md).
Rerun `exact check` on a host with the pinned SDK; this proof does not
cover Exact workspace or native import interactions.
