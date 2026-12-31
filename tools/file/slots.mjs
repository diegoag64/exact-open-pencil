import assert from "node:assert/strict";

export async function checkSlots(browser, engine, { origin, capture, expect, localOnly, errors }) {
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
    const panel = tab.getByRole("region", { name: "Slots" });
    const control = (role, name) => panel.getByRole(role, { name, exact: true });
    const check = name => control("checkbox", name);
    const button = name => control("button", name);
    const summary = name => panel.locator("summary").filter({ hasText: new RegExp("^" + name + "$") });
    const name = control("textbox", "Slot name");
    const description = control("textbox", "Description");
    const min = control("spinbutton", "Minimum layers");
    const max = control("spinbutton", "Maximum layers");
    const apply = button("Apply");
    const history = async (action, revision) => {
      await tab.getByTestId(action).click();
      await ready(revision);
    };
    const reopen = async revision => {
      await tab.getByTestId("save").click();
      await tab.locator(`[data-saved="${revision}"][aria-busy="false"]`).waitFor();
      const download = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      const copy = `${engine}-slots-${revision}.fig`;
      await (await download).saveAs(capture + "/" + copy);
      await tab.getByTestId("close").click();
      await open(copy);
    };
    const state = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const roots = graph.getChildren(graph.getPages()[0].id);
      const card = roots.find(node => node.name === "Card");
      const instance = roots.find(node => node.type === "INSTANCE");
      const children = parent => graph.getChildren(parent.id);
      const slots = card.componentPropertyDefinitions.map(def => {
        const frame = children(card).find(child => child.componentPropertyReferences.some(ref =>
          ref.field === "SLOT_CONTENT" && ref.propertyId === def.id));
        return [def.name, children(frame).map(node => node.name)];
      });
      return {
        slots,
        accent: children(children(instance).find(child => child.name === "Accent")).map(node => node.name),
        assigned: Object.keys(instance.componentPropertyAssignments).map(id =>
          card.componentPropertyDefinitions.find(def => def.id === id)?.name),
      };
    });

    await open("slots.fig");
    await select("Locked");
    await summary("Footer").click();
    await expect(name).toBeDisabled();
    await expect(button("Remove slot")).toBeDisabled();
    await select("Locked occurrence");
    await summary("Accent").click();
    await expect(control("combobox", "Add instances")).toBeDisabled();
    await expect(button("Delete contents")).toBeDisabled();
    await select("Card occurrence");
    await summary("Accent").click();
    await expect(button("Reset slot")).toBeEnabled();
    await expect(button("Remove slot")).toHaveCount(0);
    await expect(button("Create slot")).toHaveCount(0);
    await select("Card");
    await check("Body").check();
    await expect(check("Body / Body default")).toBeDisabled();
    await button("Create slot").click();
    await ready(1);
    const converted = {
      slots: [["Accent", ["Accent default"]], ["Body", ["Body default"]]],
      accent: ["Owned accent"], assigned: ["Accent"],
    };
    assert.deepEqual(await state(), converted);
    await check("A").check();
    await check("B").check();
    await button("Create slot").click();
    await ready(2);
    const wrapped = { ...converted, slots: [...converted.slots, ["Slot", ["A", "B"]]] };
    assert.deepEqual(await state(), wrapped);
    await summary("Slot").click();
    await expect(name).toHaveValue("Slot");
    await name.fill("Body");
    await expect(apply).toBeDisabled();
    await history("undo", 3);
    assert.deepEqual(await state(), converted);
    await history("redo", 4);
    assert.deepEqual(await state(), wrapped);

    await select("Card");
    await summary("Body").click();
    await name.fill("  ");
    await expect(apply).toBeDisabled();
    await name.fill(" Accent ");
    await expect(apply).toBeDisabled();
    await name.fill("Content");
    await description.fill("Card body");
    await min.fill("2");
    await max.fill("1");
    await expect(apply).toBeDisabled();
    await ready(4);
    await max.fill("4");
    await check("Badge").check();
    await check("Preferred instances only").check();
    await apply.click();
    await ready(5);
    await expect(summary("Content")).toBeVisible();
    await max.fill("");
    await apply.click();
    await ready(6);
    await expect(max).toHaveValue("");
    await history("undo", 7);
    await expect(max).toHaveValue("4");
    await summary("Content").click();
    await summary("Accent").click();
    const remove = async accept => {
      const dialog = tab.waitForEvent("dialog");
      const click = button("Remove slot").click();
      const prompt = await dialog;
      assert.equal(prompt.type(), "confirm");
      assert.match(prompt.message(), /All instances will lose their custom content/);
      if (accept) await prompt.accept();
      else await prompt.dismiss();
      await click;
    };
    await remove(false);
    await ready(7);
    const beforeRemoval = await state();
    assert.deepEqual(beforeRemoval.accent, ["Owned accent"]);
    assert.deepEqual(beforeRemoval.assigned, ["Accent"]);
    await remove(true);
    await ready(8);
    // Pinned Core restores the default and retains the instance's own layer after it.
    const removed = {
      slots: [["Content", ["Body default"]], ["Slot", ["A", "B"]]],
      accent: ["Accent default", "Owned accent"], assigned: [],
    };
    assert.deepEqual(await state(), removed);
    await history("undo", 9);
    assert.deepEqual(await state(), beforeRemoval);
    await history("redo", 10);
    assert.deepEqual(await state(), removed);
    await reopen(10);
    await select("Card");
    // FIG drops the unassigned layer when rebuilding the occurrence.
    assert.deepEqual(await state(), { ...removed, accent: ["Accent default"] });
    await summary("Content").click();
    await expect(name).toHaveValue("Content");
    await expect(description).toHaveValue("Card body");
    await expect(min).toHaveValue("2");
    await expect(max).toHaveValue("4");
    await expect(check("Badge")).toBeChecked();
    await expect(check("Preferred instances only")).toBeChecked();
    await expect(apply).toBeDisabled();
    await apply.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_SLOTS_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SLOTS_PNG });
    console.log("Passed workspace slot creation, settings, removal, history and FIG reopen", engine, browser.version());

    const content = () => tab.workers()[0].evaluate(() => {
      const graph = self.viewportTestGraph();
      const roots = graph.getChildren(graph.getPages()[0].id);
      const card = roots.find(node => node.name === "Card");
      const instance = roots.find(node => node.name === "Card occurrence");
      const layers = node => graph.getChildren(node.id).map(frame =>
        graph.getChildren(frame.id).map(child =>
          child.type === "INSTANCE" ? graph.getNode(child.componentId).name : child.name));
      return {
        definition: layers(card), occurrence: layers(instance),
        sibling: layers(roots.find(node => node.name === "Locked occurrence")),
        assigned: card.componentPropertyDefinitions.filter(def =>
          Object.hasOwn(instance.componentPropertyAssignments, def.id)).map(def => def.name),
      };
    });
    const definition = [["Body default"], ["Accent default"], ["A", "B"]];
    const verify = async (body, assigned) => assert.deepEqual(await content(), {
      definition, sibling: definition, occurrence: [body, ...definition.slice(1)], assigned,
    });
    const inspect = async () => {
      await select("Card occurrence");
      await summary("Content").click();
    };
    await inspect();
    const add = control("combobox", "Add instances");
    const confirm = button("Add instances");
    const clear = button("Delete contents");
    const reset = button("Reset slot");
    await expect(reset).toBeDisabled();
    await expect(panel.getByText("Default · 1", { exact: true })).toBeVisible();
    await expect(panel.getByText("⚠ Preferred instances only", { exact: true })).toBeVisible();
    await expect(add.locator("option")).toHaveText(["—", "Badge"]);
    await expect(confirm).toBeDisabled();
    await verify(["Body default"], []);
    await add.selectOption({ label: "Badge" });
    await expect(add.locator("option:checked")).toHaveText("Badge");
    await ready(0);
    await verify(["Body default"], []);
    await confirm.press("Enter");
    await ready(1);
    await verify(["Body default", "Badge"], ["Content"]);
    await history("undo", 2);
    await verify(["Body default"], []);
    await history("redo", 3);
    await verify(["Body default", "Badge"], ["Content"]);
    await inspect();
    await clear.click();
    await ready(4);
    await verify([], ["Content"]);
    await expect(clear).toBeDisabled();
    await expect(panel.getByText("Modified · 0", { exact: true })).toBeVisible();
    await expect(reset).toBeEnabled();
    await history("undo", 5);
    await verify(["Body default", "Badge"], ["Content"]);
    await history("redo", 6);
    await verify([], ["Content"]);
    await reopen(6);
    await inspect();
    await verify([], ["Content"]);
    await add.selectOption({ label: "Badge" });
    await confirm.click();
    await ready(1);
    await reopen(1);
    await inspect();
    await verify(["Badge"], ["Content"]);
    await expect(reset).toBeEnabled();
    await reset.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_INSTANCE_SLOTS_PNG)
      await tab.screenshot({ path: process.env.PENCIL_INSTANCE_SLOTS_PNG });
    await reset.focus();
    await reset.press("Enter");
    await ready(1);
    await verify(["Body default"], []);
    await expect(reset).toBeDisabled();
    await history("undo", 2);
    await verify(["Badge"], ["Content"]);
    await history("redo", 3);
    await verify(["Body default"], []);
    await reopen(3);
    await inspect();
    await verify(["Body default"], []);
    await expect(reset).toBeDisabled();
    console.log("Passed instance slot add, clear, reset, history and FIG reopen", engine, browser.version());
  } finally {
    await profile.close();
  }
}
