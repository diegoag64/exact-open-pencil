import assert from "node:assert/strict";

export async function checkVariants(browser, engine, { origin, capture, expect, localOnly, errors }) {
  const profile = await browser.browserType().launchPersistentContext("", {
    locale: "en", viewport: { width: 1200, height: 920 },
  });
  try {
    const tab = profile.pages()[0] ?? await profile.newPage();
    tab.setDefaultTimeout(20000);
    await tab.route("**/*", localOnly);
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(origin);
    await tab.getByTestId("welcome-skip").click();
    const ready = revision => tab.locator(`[data-revision="${revision}"][aria-busy="false"]`).waitFor();
    const open = async file => {
      const chooser = tab.waitForEvent("filechooser");
      await tab.getByTestId("home-open").click();
      await (await chooser).setFiles(capture + "/" + file);
      await ready(0);
    };
    const select = async name => {
      const layer = tab.locator(".layers button[data-layer]").filter({ hasText: new RegExp("^" + name + "$") });
      await layer.click();
      await expect(layer).toHaveAttribute("aria-pressed", "true");
    };
    const visit = async direction => {
      await tab.getByTestId("view-menu").click();
      await tab.getByTestId(direction + "-page").click();
    };
    const panel = tab.getByRole("region", { name: "Variants" });
    const control = (role, name) => panel.getByRole(role, { name, exact: true });
    const box = name => control("textbox", name);
    const button = name => control("button", name);
    const menu = name => control("combobox", name);
    const checkInstances = async state => {
      const instances = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        return graph.getChildren(graph.getPages()[0].id).map(node => [
          graph.getNode(node.componentId).componentPropertyValues.State, graph.getChildren(node.id)[0].text,
        ]);
      });
      assert.deepEqual(instances, [["Default", "Button"], [state, "Custom"]]);
    };
    const checkSizes = async expected => {
      const sizes = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const [set] = graph.getChildren(graph.getPages()[1].id);
        return graph.getChildren(set.id).map(node => node.componentPropertyValues.Size ?? null);
      });
      assert.deepEqual(sizes, expected);
    };

    await open("variants-locked.fig");
    await visit("next");
    for (const layer of ["Button", "Locked member"]) {
      await select(layer);
      await expect(menu("State")).toBeDisabled();
      await expect(box("Property name")).toBeDisabled();
      await panel.locator("summary").filter({ hasText: "State" }).click();
      await expect(button("Delete property: State")).toBeDisabled();
    }
    await menu("Variant").selectOption({ label: "State=Hover" });
    await menu("State").selectOption("Pressed");
    await ready(1);
    await expect(menu("Variant").locator("option")).toHaveText(["State=Default", "State=Pressed"]);
    await expect(button("Delete property: State")).toBeDisabled();
    await tab.getByTestId("undo").click();
    await ready(2);
    await expect(menu("Variant").locator("option")).toHaveText(["State=Default", "State=Hover"]);
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="2"][aria-busy="false"]').waitFor();
    await tab.getByTestId("close").click();
    await open("variants-inferred.fig");
    await expect(panel).toBeHidden();
    await select("Overridden instance");
    await expect(menu("State")).toHaveValue("Default");
    await expect(button("Add variant property")).toHaveCount(0);
    await menu("State").selectOption("Hover");
    await ready(1);
    await checkInstances("Hover");
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkInstances("Default");
    await tab.getByTestId("redo").click();
    await ready(3);
    await checkInstances("Hover");
    await visit("next");
    await select("Button");
    await menu("State").selectOption("Hover");
    await tab.locator("output.error").waitFor();
    await ready(3);
    await expect(menu("State")).toHaveValue("Default");
    await box("Property name").fill("  ");
    await box("Initial value").fill("Small");
    await expect(button("Add variant property")).toBeDisabled();
    await box("Property name").fill("Scale");
    await button("Add variant property").click();
    await ready(4);
    await panel.locator("summary").filter({ hasText: "Scale" }).click();
    await box("Rename property: Scale").fill("Size");
    await box("Rename property: Scale").press("Enter");
    await ready(5);
    await checkSizes(["Small", "Small"]);
    await box("Add value: Size").fill("Big");
    await box("Add value: Size").press("Enter");
    await ready(6);
    await box("Rename value: Big").fill("Large");
    await button("Rename value: Big").click();
    await ready(7);
    await menu("Size").selectOption("Large");
    await ready(8);
    await checkSizes(["Large", "Small"]);
    await button("Remove value: Large").click();
    await expect(menu("Replacement: Large")).toBeFocused();
    await ready(8);
    await menu("Replacement: Large").selectOption("Small");
    await ready(9);
    await checkSizes(["Small", "Small"]);
    await expect(box("Rename value: Large")).toHaveCount(0);
    await tab.getByTestId("undo").click();
    await ready(10);
    await checkSizes(["Large", "Small"]);
    await button("Delete property: Size").press("Space");
    await ready(11);
    await checkSizes([null, null]);
    await tab.getByTestId("undo").click();
    await ready(12);
    await checkSizes(["Large", "Small"]);
    await visit("previous");
    await select("Overridden instance");
    await expect(menu("State").locator('option[value="Default"]')).toBeDisabled();
    await checkInstances("Hover");
    await tab.getByTestId("save").click();
    await tab.locator('[data-saved="12"][aria-busy="false"]').waitFor();
    const download = tab.waitForEvent("download");
    await tab.getByRole("link", { name: "Download FIG" }).click();
    const copy = engine + "-variants-copy.fig";
    await (await download).saveAs(capture + "/" + copy);
    await tab.getByTestId("close").click();
    await open(copy);
    await select("Overridden instance");
    await expect(menu("State")).toHaveValue("Hover");
    await expect(menu("Size")).toHaveValue("Small");
    await checkInstances("Hover");
    await visit("next");
    await select("Button");
    await checkSizes(["Large", "Small"]);
    await panel.locator("summary").filter({ hasText: "Size" }).click();
    await expect(box("Rename value: Large")).toBeVisible();
    if (engine === "chromium" && process.env.PENCIL_VARIANTS_PNG)
      await tab.screenshot({ path: process.env.PENCIL_VARIANTS_PNG });
    // Removing State leaves two Size=Small members. Edit the second one by its label.
    await menu("Size").selectOption("Small");
    await ready(1);
    await panel.locator("summary").filter({ hasText: "State" }).click();
    await button("Delete property: State").click();
    await ready(2);
    await expect(menu("Variant").locator("option")).toHaveText(["1 · Size=Small", "2 · Size=Small"]);
    await menu("Variant").selectOption({ label: "2 · Size=Small" });
    await menu("Size").selectOption("Large");
    await ready(3);
    await checkSizes(["Small", "Large"]);
    console.log("Passed workspace variant axes, values, switching, history and FIG reopen", engine, browser.version());
  } finally {
    await profile.close();
  }
}
