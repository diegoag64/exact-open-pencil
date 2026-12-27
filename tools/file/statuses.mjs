import assert from "node:assert/strict";

export async function checkStatuses(browser, origin, capture, engine, expect) {
  // WebKit stores Blobs in IndexedDB only in a persistent profile.
  const context = await browser.browserType().launchPersistentContext("", { viewport: { width: 1440, height: 900 },
    locale: "en-US", deviceScaleFactor: 1, acceptDownloads: true, hasTouch: true });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => {
      errors.push(error.message);
      console.error(error);
    });
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem("pencil.welcome.v1", "done");
      delete window.showSaveFilePicker;
    });
    await page.goto(origin);
    await page.locator("#open-fig-file").setInputFiles(capture + "/statuses.fig");
    const workspace = page.locator("[data-page][data-revision]");
    const idle = () => expect(workspace).toHaveAttribute("aria-busy", "false");
    await idle();
    const layer = name => page.locator(".layers button[data-layer]").filter({ hasText: new RegExp("^" + name + "$") });
    const labels = page.locator(".status-label");
    const panel = page.locator(".statuses");
    const select = panel.getByRole("combobox", { name: "Status" });
    const menu = page.getByRole("menu", { name: "Status" });
    const dialog = page.getByRole("dialog", { name: "Statuses" });
    const apply = dialog.getByRole("button", { name: "Apply" });
    const undo = async () => {
      await page.getByLabel("Drawing", { exact: true }).focus();
      await page.keyboard.press("ControlOrMeta+z");
    };

    // Imported statuses show on the canvas, and the document lists its states.
    await expect(labels).toHaveText(["Ready for dev", "Completed"]);
    await expect(panel.locator(".status-states li")).toHaveText(["Ready for dev", "Completed"]);

    // Scrolling over a label pans the canvas under it.
    const before = await labels.first().boundingBox();
    await labels.first().hover();
    await page.mouse.wheel(0, 40);
    await expect.poll(async () => (await labels.first().boundingBox()).y).toBeLessThan(before.y);
    await page.mouse.wheel(0, -40);
    await expect.poll(async () => Math.round((await labels.first().boundingBox()).y)).toBe(Math.round(before.y));

    await layer("Plain").click();
    await idle();
    await expect(panel).toBeHidden();

    await layer("Card").click();
    await expect(select).toHaveValue("");
    await select.selectOption("ready-for-dev");
    await expect(labels).toHaveText(["Ready for dev", "Ready for dev", "Completed"]);
    await idle();
    await undo();
    await expect(labels).toHaveText(["Ready for dev", "Completed"]);
    await idle();
    await select.selectOption("completed");
    await idle();
    await expect(select).toHaveValue("completed");

    // Remove with the keyboard.
    await panel.getByRole("button", { name: "Remove status" }).press("Enter");
    await expect(select).toHaveValue("");
    await idle();
    await select.selectOption("ready-for-dev");
    await idle();

    // Several layers: only the eligible ones take the status.
    await layer("Plain").click({ modifiers: ["Shift"] });
    await idle();
    await expect(select).toHaveValue("ready-for-dev");

    // A label selects its layer and offers the states by keyboard and touch.
    const inner = labels.filter({ hasText: "Completed" });
    await inner.press("Enter");
    await expect(select).toHaveValue("completed");
    await expect(menu.getByRole("menuitemradio", { name: "Completed" })).toBeFocused();
    await expect(menu.getByRole("menuitemradio", { name: "Completed" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await inner.tap();
    await menu.getByRole("menuitemradio", { name: "Ready for dev" }).tap();
    await expect(select).toHaveValue("ready-for-dev");
    await idle();
    await undo();
    await expect(select).toHaveValue("completed");
    await idle();

    // A section's status hides the one inside it.
    await layer("Group").click();
    await idle();
    await select.selectOption("ready-for-dev");
    await expect(labels.filter({ hasText: "Completed" })).toHaveCount(0);
    await idle();

    // The imported section status can be removed.
    await layer("Shipped").click();
    await idle();
    await panel.getByRole("button", { name: "Remove status" }).click();
    await expect(labels).toHaveCount(2);
    await idle();

    // Edit the workflow: rename, add, delete a used state with a destination, reorder.
    await panel.getByRole("button", { name: "Edit statuses…" }).click();
    await expect(dialog).toBeVisible();
    await expect(apply).toBeDisabled();
    // A rename commits without Enter: the first click elsewhere still lands.
    const name = dialog.locator('[data-state="completed"] input[aria-label="Name"]');
    await name.fill("Done");
    await expect(apply).toBeEnabled();
    await name.focus();
    await dialog.locator('[data-state="completed"]').getByRole("button", { name: "Move up" }).click();
    await expect(dialog.locator('.status-row input[aria-label="Name"]').first()).toHaveValue("Done");
    await dialog.locator('[data-state="completed"]').getByRole("button", { name: "Move down" }).click();
    const added = dialog.getByRole("textbox", { name: "New status" });
    await added.fill("Blocked");
    await added.press("Enter");
    await expect(dialog.locator(".status-row")).toHaveCount(3);
    await dialog.locator('[data-state="ready-for-dev"]').getByRole("button", { name: "Delete status" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Choose where the layers in each deleted status go");
    await expect(apply).toBeDisabled();
    await expect(dialog.locator(".status-removed")).toContainText("Ready for dev is on 3 layers. Move them to:");
    await dialog.getByRole("combobox", { name: "Move to" }).selectOption({ label: "Blocked" });
    // Inner is hidden by its section, so only shown labels count.
    await expect(dialog.locator(".status-impact li")).toHaveText(["3 layers: Ready for dev → Blocked"]);
    await dialog.locator('[data-state="completed"]').getByRole("button", { name: "Move down" }).click();
    await expect(dialog.locator('.status-row input[aria-label="Name"]').first()).toHaveValue("Blocked");

    // Closing a dirty draft asks first.
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("alertdialog")).toContainText("Discard changes to statuses?");
    await dialog.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("alertdialog")).toHaveCount(0);
    if (engine === "chromium") await page.screenshot({ path: capture + "/chromium-statuses-dialog.png" });
    await apply.click();
    await expect(dialog).toBeHidden();
    await idle();
    await expect(labels).toHaveText(["Blocked", "Blocked"]);

    // One undo step restores names, states and every moved layer.
    await undo();
    await expect(labels).toHaveText(["Ready for dev", "Ready for dev"]);
    await idle();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(labels).toHaveText(["Blocked", "Blocked"]);
    await idle();

    await layer("Card").click();
    await idle();
    await expect(select.locator("option:checked")).toHaveText("Blocked");
    await labels.first().click();
    await expect(menu).toBeVisible();
    await idle();
    if (engine === "chromium") await page.screenshot({ path: capture + "/chromium-statuses.png" });
    await page.keyboard.press("Escape");

    // Save, reopen the written file, and compare.
    await page.getByTestId("save").click();
    await page.getByText(/^Copy saved/).waitFor();
    const link = page.getByRole("link", { name: "Download FIG" });
    const pending = page.waitForEvent("download");
    await link.click();
    const copy = capture + "/" + engine + "-statuses-saved.fig";
    await (await pending).saveAs(copy);
    const reopened = await context.newPage();
    reopened.on("pageerror", error => errors.push(error.message));
    await reopened.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await reopened.goto(origin);
    await reopened.locator("#open-fig-file").setInputFiles(copy);
    await expect(reopened.locator("[data-page][data-revision]")).toHaveAttribute("aria-busy", "false");
    await expect(reopened.locator(".status-label")).toHaveText(["Blocked", "Blocked"]);
    await expect(reopened.locator(".status-states li")).toHaveText(["Blocked", "Done"]);
    await reopened.getByLabel("Drawing", { exact: true }).focus();
    await reopened.keyboard.press("PageDown");
    await expect(reopened.locator("#page")).toHaveText("Later");
    await expect(reopened.locator(".status-label")).toHaveText(["Blocked"]);

    // A label in an inactive pane opens its own layer's menu, even on another page.
    await reopened.getByTestId("view-menu").click();
    await reopened.getByTestId("split-right").click();
    await expect(reopened.locator("section:not([hidden]) > canvas")).toHaveCount(2);
    await reopened.locator("section.current > canvas").focus();
    await reopened.keyboard.press("PageUp");
    await expect(reopened.locator("#page")).toHaveText("Handoff");
    await reopened.locator("section:not(.current) .status-label").click();
    await expect(reopened.getByRole("menu", { name: "Status" })).toBeVisible();
    await expect(reopened.locator("#page")).toHaveText("Later");
    await expect(reopened.locator("#name")).toHaveText("Away");
    assert.deepEqual(errors, []);
    console.log("Passed statuses " + engine);
  } finally {
    await context.close();
  }
}
