import assert from "node:assert/strict";

export async function checkFind(browser, origin, capture, engine, expect) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => {
      errors.push(error.message);
      console.error(error);
    });
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem("pencil.welcome.v1", "done"));
    await page.goto(origin);
    await page.locator("#open-fig-file").setInputFiles(capture + "/find.fig");
    const workspace = page.locator("[data-page][data-revision]");
    await expect(workspace).toHaveAttribute("aria-busy", "false");
    await page.keyboard.press("ControlOrMeta+f");
    const panel = page.getByRole("search", { name: "Find" });
    const field = panel.getByRole("searchbox");
    const current = panel.locator('[aria-current="true"]');
    const status = panel.getByRole("status");
    const canvas = page.getByLabel("Drawing", { exact: true });
    const layer = name => page.locator(".layers button[data-layer]").filter({ hasText: new RegExp("^" + name + "$") });
    const mark = () => canvas.evaluate(canvas => {
      const { width, height } = canvas;
      const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
      let left = width, right = -1, top = height, bottom = -1;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 240 || pixels[i + 1] < 140 || pixels[i + 1] > 215 || pixels[i + 2] > 60) continue;
        const x = (i / 4) % width, y = Math.floor(i / 4 / width);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      return { left, right, top, bottom, width, height };
    });
    await expect(field).toBeFocused();
    await field.fill("pencil");
    await expect(status).toHaveText("1 of 2");
    await expect(layer("Repeats")).toHaveAttribute("aria-pressed", "true");
    await expect(current.locator("mark")).toHaveText("Pencil");
    const first = await mark();
    assert(first.left > 0 && first.right < first.width - 1 && first.right - first.left > 30 &&
      Math.abs((first.top + first.bottom) / 2 - first.height / 2) < 90, "first occurrence is framed and painted");
    await field.press("Enter");
    await expect(status).toHaveText("2 of 2");
    await expect(current.locator("mark")).toHaveText("pencil");
    const second = await mark();
    assert(second.left > first.right && second.right - second.left > 30 &&
      second.right < second.width - 1, "second occurrence paints a different range in the same layer");
    await field.press("Shift+Enter");
    await expect(status).toHaveText("1 of 2");
    await panel.getByRole("combobox").selectOption("document");
    await expect(status).toHaveText("1 of 4");
    await panel.getByRole("button", { name: "A PENCIL" }).click();
    await expect(page.locator("#page")).toHaveText("Find Destination");
    await expect(layer("Locked label")).toHaveAttribute("aria-pressed", "true");
    await expect(current.locator("mark")).toHaveText("PENCIL");
    await expect(status).toHaveText("3 of 4");
    const destination = await mark();
    assert(destination.right - destination.left > 30, "a locked layer gets an occurrence overlay without entering text edit");
    assert.equal(await page.locator("textarea:visible").count(), 0);
    if (engine === "chromium") await page.screenshot({ path: capture + "/chromium-find.png" });
    await panel.getByRole("button", { name: "Pencil card" }).click();
    await expect(layer("Pencil card")).toHaveAttribute("aria-pressed", "true");
    await expect(status).toHaveText("4 of 4");
    assert.equal((await mark()).right, -1, "name match leaves no text occurrence overlay");
    await panel.getByRole("button", { name: "Next match" }).click();
    await expect(page.locator("#page")).toHaveText("Find Source");
    await expect(layer("Repeats")).toHaveAttribute("aria-pressed", "true");
    await expect(status).toHaveText("1 of 4");
    await panel.getByRole("checkbox", { name: "Match case" }).check();
    await expect(status).toHaveText("1 of 1");
    await expect(current.locator("mark")).toHaveText("pencil");
    await panel.getByRole("checkbox", { name: "Match case" }).uncheck();
    await field.fill("pen");
    await panel.getByRole("checkbox", { name: "Whole word" }).check();
    await expect(status).toHaveText("No matches");
    await panel.getByRole("checkbox", { name: "Whole word" }).uncheck();
    await field.fill("Blocked");
    await panel.getByRole("button", { name: "Blocked layer" }).click();
    await expect(status).toHaveText("This page has unsupported layers.");
    await expect(page.locator("#page")).toHaveText("Find Source");
    await expect(layer("Repeats")).toHaveAttribute("aria-pressed", "true");
    await field.fill("no such match");
    await expect(status).toHaveText("No matches");
    await expect(panel.getByRole("button", { name: "Next match" })).toBeDisabled();
    assert.equal((await mark()).right, -1);
    await field.fill("");
    await expect(status).toBeEmpty();
    await field.press("Escape");
    await expect(panel).toBeHidden();
    await expect(canvas).toBeFocused();
    for (const [key, value] of [["data-revision", "0"], ["data-dirty", "false"], ["data-undo", ""], ["data-redo", ""]])
      await expect(workspace).toHaveAttribute(key, value);
    assert.deepEqual(errors, []);
    console.log(`Passed workspace Find: page, layer, occurrence pixels, wrap, locked text, name, options, unsupported destination, empty and unchanged history (${engine} ${browser.version()})`);
  } finally {
    await context.close();
  }
}
