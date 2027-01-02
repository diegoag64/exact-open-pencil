import assert from "node:assert/strict";
import { events } from "./workspace.mjs";

// Use the same distinct timestamps and failures in both recorders. Runtime
// messages can contain arbitrary strings even after credential scrubbing.
function failures({ reference, start, count }) {
  const now = Date.now;
  try {
    for (let i = start; i < start + count; i++) {
      Date.now = () => Date.UTC(2026, 9, 12, 12, 0, i);
      const error = Object.assign(new TypeError("PRIVATE_DOCUMENT_" + i), {
        stack: "PRIVATE_STACK", code: "PRIVATE_CODE",
      });
      if (reference) fixture.recordRuntimeError(error, "window");
      else dispatchEvent(new ErrorEvent("error", { error }));
    }
  } finally {
    Date.now = now;
  }
}

export async function checkReferenceReport(page) {
  await page.evaluate(failures, { reference: true, start: 0, count: 51 });
  const draft = await page.evaluate(() => fixture.preview());
  assert.equal(draft.empty, "");
  assert.equal(draft.activity, true);
  assert.equal(draft.attach, false);
  const { steps, ...body } = draft.preview;
  assert.deepEqual(steps.map(step => step.timestamp),
    Array.from({ length: 50 }, (_, i) => new Date(Date.UTC(2026, 9, 12, 12, 0, i + 1)).toISOString()));
  await page.evaluate(failures, { reference: true, start: 51, count: 1 });
  assert.deepEqual(await page.evaluate(() => fixture.prepare({ activity: false, attach: false })), body);
  assert.deepEqual(await page.evaluate(() => fixture.prepare({ activity: true, attach: false })), draft.preview);
  await page.evaluate(() => fixture.cancelReport());
  const fresh = await page.evaluate(() => fixture.preview());
  assert.equal(fresh.empty, "");
  assert.equal(fresh.preview.steps.at(-1).timestamp, "2026-10-12T12:00:51.000Z");
  return draft.preview;
}

export async function exerciseReport(context, origin, expect, reference, capture) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByTestId("welcome-skip").click();
  await page.evaluate(failures, { start: 0, count: 51 });
  await page.evaluate(() => navigator.locks.request("open-pencil-diagnostics", () => {}));
  await page.getByTestId("settings-open").click();
  const open = page.getByRole("button", { name: "Local report preview" });
  const dialog = page.getByRole("dialog", { name: "Local report preview" });
  const note = dialog.getByRole("textbox", { name: "What happened?" });
  const toggle = dialog.getByRole("button", { name: "Include recent activity" });
  const preview = page.getByTestId("report-preview");
  async function begin() {
    await open.click();
    await expect(note).toBeFocused();
    await expect(note).toHaveValue("");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(preview).toHaveCount(0);
  }
  async function check(expected) {
    await expect(preview).toBeVisible();
    await expect.poll(async () => JSON.parse(await preview.textContent())).toEqual(expected);
    assert.doesNotMatch(await dialog.textContent(), /PRIVATE_|appSession|installId/);
  }
  await begin();
  await note.fill("   ");
  await expect(preview).toHaveCount(0);
  await page.evaluate(failures, { start: 51, count: 1 });
  await note.fill("  Example problem  ");
  const { steps, ...body } = reference;
  body.version = "0.0.0-exact";
  const activity = steps.map(step => ({ ...step, attributes: { source: step.attributes.source } }));
  await check({ ...body, steps: activity });
  if (capture) await page.screenshot({ path: capture });
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await check(body);
  await toggle.click();
  await check({ ...body, steps: activity });
  await toggle.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(open).toBeFocused();
  await expect(preview).toHaveCount(0);
  await begin();
  await note.fill(body.note);
  const updated = { ...body, steps: [...activity.slice(1),
    { ...activity.at(-1), timestamp: "2026-10-12T12:00:51.000Z" }] };
  await check(updated);
  await note.press("Escape");
  await expect(open).toBeFocused();
  await expect(preview).toHaveCount(0);
  const log = await events(page);
  assert.equal(log.length, 52);
  assert(!JSON.stringify(log).includes(body.note));
  await page.getByTestId("settings-diagnostics").click();
  await page.evaluate(failures, { start: 52, count: 1 });
  await begin();
  await note.fill(body.note);
  await check(updated);
  await note.press("Escape");
  const other = await context.newPage();
  await other.goto(origin);
  await other.getByTestId("settings-open").click();
  await expect(other.getByTestId("diagnostics-stats")).toContainText("52 events");
  await other.getByTestId("settings-report").click();
  await other.getByTestId("report-note").fill(body.note);
  assert.deepEqual(JSON.parse(await other.getByTestId("report-preview").textContent()), body);
  await other.keyboard.press("Escape");
  await other.getByTestId("settings-clear-diagnostics").click();
  await other.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByTestId("diagnostics-stats")).toContainText("0 events");
  await other.close();
  await begin();
  await note.fill(body.note);
  await check(body);
  await note.press("Escape");
  await page.reload();
  await page.getByTestId("settings-open").click();
  await expect(page.getByTestId("settings-diagnostics")).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(failures, { start: 52, count: 1 });
  await begin();
  await note.fill(body.note);
  await check(body);
  assert.deepEqual(await events(page), []);
}
