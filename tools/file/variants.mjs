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
    const copyName = name => engine + "-" + name + "-copy.fig";
    const save = async revision => {
      await tab.getByTestId("save").click();
      await tab.locator(`[data-saved="${revision}"][aria-busy="false"]`).waitFor();
    };
    const downloadCopy = async name => {
      const download = tab.waitForEvent("download");
      await tab.getByRole("link", { name: "Download FIG" }).click();
      await (await download).saveAs(capture + "/" + copyName(name));
    };
    const saveCopy = async (revision, name) => {
      await save(revision);
      await downloadCopy(name);
    };
    const reopen = async (revision, name) => {
      await saveCopy(revision, name);
      await tab.getByTestId("close").click();
      await open(copyName(name));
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

    const nested = tab.getByRole("region", { name: "Nested instances" });
    const axis = (name, property) => nested.getByRole("group", { name, exact: true })
      .getByRole("combobox", { name: property, exact: true });
    const action = axis("Action", "State");
    const badge = name => nested.getByRole("group", { name, exact: true })
      .getByRole("combobox", { name: /^Badge/ });
    const checkBadges = async swapped => {
      const cards = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const roots = graph.getChildren(graph.getPages()[0].id);
        const theme = graph.getLiveCollections().find(collection => collection.name === "Theme");
        const property = roots.find(node => node.name === "Button").componentPropertyDefinitions[0];
        return ["Card", "Locked card", "Editable card"].map(name => {
          const card = roots.find(node => node.name === name);
          return graph.getChildren(card.id).map(button => {
            const [badge] = graph.getChildren(button.id);
            const [label, body] = graph.getChildren(badge.id);
            const mode = theme.modes.find(item => item.modeId === badge.variableModes[theme.id]);
            const assigned = button.componentPropertyAssignments[property.id];
            return [graph.getNode(badge.componentId).name, assigned ? graph.getNode(assigned).name : null,
              label.text, mode?.name ?? null, graph.getChildren(body.id).map(mark => [mark.name, mark.opacity])];
          });
        });
      });
      const original = ["Basic", null, "Basic", null, [["Mark", 1]]];
      const custom = [swapped ? "Premium" : "Basic", swapped ? "Premium" : null, "Custom", "Dark", [["Mark", 0.5]]];
      assert.deepEqual(cards, [[original, original], [original, original], [custom, original]]);
    };
    await open("component-swap.fig");
    await visit("next");
    await select("Premium");
    await visit("previous");
    await select("Locked card");
    await expect(badge("Action")).toBeDisabled();
    await select("Editable card");
    const picker = badge("Action");
    await expect(picker).toHaveAccessibleName("Badge Inherited");
    await expect(picker.locator("option")).toHaveText(["Premium", "Basic"]);
    await expect(picker.locator("option:checked")).toHaveText("Basic");
    await checkBadges(false);
    await picker.selectOption({ label: "Premium" });
    await ready(1);
    await expect(picker).toHaveAccessibleName("Badge Override");
    await checkBadges(true);
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkBadges(false);
    await tab.getByTestId("redo").click();
    await ready(3);
    await checkBadges(true);
    await reopen(3, "nested-swap");
    await select("Editable card");
    await expect(picker.locator("option:checked")).toHaveText("Premium");
    await expect(badge("Secondary").locator("option:checked")).toHaveText("Basic");
    await checkBadges(true);
    await nested.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_NESTED_SWAP_PNG)
      await tab.screenshot({ path: process.env.PENCIL_NESTED_SWAP_PNG });
    await tab.getByTestId("close").click();
    console.log("Passed exposed badge swap, compatible overrides, history and FIG reopen", engine, browser.version());

    const swaps = tab.getByRole("region", { name: "Instance swap properties" });
    const source = swaps.getByRole("combobox", { name: "Layer", exact: true });
    const choice = swaps.getByRole("combobox", { name: /^Accessory / });
    const checkAccessory = async (bound, override, defaultName = "Button") => {
      const state = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const roots = graph.getChildren(graph.getPages()[0].id);
        const card = roots.find(node => node.name === "Card");
        const property = card.componentPropertyDefinitions[0];
        const [, secondary] = graph.getChildren(card.id);
        return {
          definitions: card.componentPropertyDefinitions.map(def =>
            [def.name, def.type, graph.getNode(def.defaultValue)?.name]),
          bindings: secondary.componentPropertyReferences.map(ref => [ref.field, ref.propertyId === property?.id]),
          instances: ["Card", "Locked card", "Editable card"].map(name => {
            const root = roots.find(node => node.name === name);
            const children = graph.getChildren(root.id).map(child => graph.getNode(child.componentId).name);
            const assignments = Object.entries(root.componentPropertyAssignments)
              .map(([id, value]) => [id === property?.id, graph.getNode(value)?.name]);
            return [children, assignments];
          }),
        };
      });
      const inherited = [["Button", defaultName], []];
      assert.deepEqual(state, {
        definitions: bound ? [["Accessory", "INSTANCE_SWAP", defaultName]] : [],
        bindings: bound ? [["INSTANCE_SWAP", true]] : [],
        instances: [inherited, inherited, override ? [["Button", override], [[true, override]]] : inherited],
      });
    };
    await open("component-swap.fig");
    await visit("next");
    await select("Premium");
    await visit("previous");
    await select("Card");
    await checkAccessory(false);
    await expect(source.locator("option")).toHaveText(["Choose a layer", "Action", "Secondary"]);
    await source.selectOption({ label: "Secondary" });
    const create = swaps.getByRole("button", { name: "Create swap property" });
    const name = swaps.getByRole("textbox", { name: "Property name", exact: true });
    await name.fill("  ");
    await expect(create).toBeDisabled();
    await name.fill(" Accessory ");
    await name.press("Enter");
    await ready(1);
    await checkAccessory(true);
    await expect(source.locator("option")).toHaveText(["Choose a layer", "Action"]);
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkAccessory(false);
    await tab.getByTestId("redo").click();
    await ready(3);
    await checkAccessory(true);
    await select("Locked card");
    await expect(choice).toBeDisabled();
    await select("Editable card");
    await expect(choice).toHaveAccessibleName("Accessory Inherited");
    await expect(choice.locator("option")).toHaveText(["Basic", "Button", "Premium"]);
    await expect(choice.locator("option:checked")).toHaveText("Button");
    await choice.selectOption({ label: "Premium" });
    await ready(4);
    await expect(choice).toHaveAccessibleName("Accessory Override");
    await checkAccessory(true, "Premium");
    await tab.getByTestId("undo").click();
    await ready(5);
    await checkAccessory(true);
    await tab.getByTestId("redo").click();
    await ready(6);
    await checkAccessory(true, "Premium");
    await reopen(6, "page-swap");
    await select("Editable card");
    await expect(choice.locator("option:checked")).toHaveText("Premium");
    await checkAccessory(true, "Premium");
    await swaps.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_PAGE_SWAP_PNG)
      await tab.screenshot({ path: process.env.PENCIL_PAGE_SWAP_PNG });
    await choice.selectOption({ label: "Basic" });
    await ready(1);
    await checkAccessory(true, "Basic");
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkAccessory(true, "Premium");
    await expect(choice.locator("option:checked")).toHaveText("Premium");
    console.log("Passed swap creation, page instance override, history and FIG reopen", engine, browser.version());

    await tab.getByTestId("redo").click();
    await ready(3);
    await checkAccessory(true, "Basic");
    await visit("next");
    await select("Premium");
    await visit("previous");
    await select("Card");
    await expect(choice).toHaveAccessibleName("Accessory Default");
    await expect(choice.locator("option")).toHaveText(["Basic", "Button", "Premium"]);
    await expect(choice.locator("option:checked")).toHaveText("Button");
    await choice.selectOption({ label: "Premium" });
    await ready(4);
    await checkAccessory(true, "Basic", "Premium");
    await tab.getByTestId("undo").click();
    await ready(5);
    await checkAccessory(true, "Basic");
    await tab.getByTestId("redo").click();
    await ready(6);
    await checkAccessory(true, "Basic", "Premium");
    await reopen(6, "swap-default");
    await select("Locked card");
    await expect(choice).toHaveAccessibleName("Accessory Inherited");
    await expect(choice.locator("option:checked")).toHaveText("Premium");
    await expect(choice).toBeDisabled();
    await select("Editable card");
    await expect(choice).toHaveAccessibleName("Accessory Override");
    await expect(choice.locator("option:checked")).toHaveText("Basic");
    await select("Card");
    await expect(choice).toHaveAccessibleName("Accessory Default");
    await expect(choice.locator("option:checked")).toHaveText("Premium");
    await checkAccessory(true, "Basic", "Premium");
    await swaps.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_SWAP_DEFAULT_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SWAP_DEFAULT_PNG });
    await tab.getByTestId("close").click();
    console.log("Passed swap default, inheritance, override, history and FIG reopen", engine, browser.version());

    const shared = swaps.getByRole("combobox", { name: /^Badge / });
    const link = swaps.getByRole("combobox", { name: "Link layer: Badge", exact: true });
    const checkShared = async (linked, value, overrides = [], extraLinked = false, switched = {}, detached = false) => {
      const result = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const roots = graph.getChildren(graph.getPages()[0].id);
        const cards = roots.find(node => node.name === "Cards");
        const def = cards.componentPropertyDefinitions.find(item => item.type === "INSTANCE_SWAP");
        const members = graph.getChildren(cards.id);
        const plain = members.find(node => node.componentPropertyValues.State === "Plain");
        const name = id => graph.getNode(id).name;
        return {
          property: [def.name, name(def.defaultValue)],
          plain: graph.getChildren(plain.id).map(layer => layer.type),
          rows: members.filter(member => member !== plain).map(member => {
            const state = member.componentPropertyValues.State;
            const badges = graph.getChildren(member.id).slice(1);
            const instances = ["inherited", "explicit"].map(role =>
              roots.find(node => node.name === state + " " + role));
            return {
              state, bindings: badges.map(badge => badge.componentPropertyReferences
                .map(ref => [ref.field, ref.propertyId === def.id])),
              members: instances.map(node => graph.getNode(node.componentId).componentPropertyValues.State),
              children: [member, ...instances].map(node =>
                graph.getChildren(node.id).slice(1).map(child => name(child.componentId))),
              assignments: instances.map(node => Object.entries(node.componentPropertyAssignments)
                .map(([id, value]) => [id === def.id, name(value)])),
            };
          }),
        };
      });
      assert.deepEqual(result, {
        property: ["Badge", value],
        plain: ["TEXT"],
        rows: ["Light", "Dark"].map((state, index) => {
          const bound = !index || linked;
          const members = ["inherited", "explicit"].map(role => switched[state + " " + role] ?? state);
          const badges = (member, override) => {
            const choice = override ?? (member === "Dark" && !linked ? "Custom" : value);
            if (member === "Dark") return [choice];
            if (detached) return [choice, override ?? "Premium"];
            return [choice, extraLinked ? choice : "Basic"];
          };
          const binding = [["INSTANCE_SWAP", true]];
          return {
            state, bindings: index ? [bound ? binding : []] : [binding, extraLinked ? binding : []],
            members,
            children: [badges(state), badges(members[0]), badges(members[1], overrides[index])],
            assignments: [[], overrides[index] ? [[true, overrides[index]]] : []],
          };
        }),
      });
    };
    await open("shared-swap.fig");
    await select("Cards");
    await checkShared(false, "Basic");
    await expect(shared.locator("option")).toHaveText(["Basic", "Custom", "Premium"]);
    await expect(link.locator("option")).toHaveText(["Choose a layer", "State=Light / Second", "State=Dark / Badge"]);
    await link.selectOption({ label: "State=Dark / Badge" });
    await ready(1);
    await checkShared(true, "Basic");
    await expect(link.locator("option")).toHaveText(["Choose a layer", "State=Light / Second"]);
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkShared(false, "Basic");
    await tab.getByTestId("redo").click();
    await ready(3);
    await checkShared(true, "Basic");
    const overrides = ["Custom", "Custom"];
    for (const [i, state] of ["Light", "Dark"].entries()) {
      await select(state + " explicit");
      await expect(shared).toHaveAccessibleName("Badge Inherited");
      await shared.selectOption({ label: overrides[i] });
      await ready(4 + i);
      await checkShared(true, "Basic", overrides.slice(0, i + 1));
    }
    await select("Cards");
    await expect(shared).toHaveAccessibleName("Badge Default");
    await shared.selectOption({ label: "Premium" });
    await ready(6);
    await checkShared(true, "Premium", overrides);
    await tab.getByTestId("undo").click();
    await ready(7);
    await checkShared(true, "Basic", overrides);
    await tab.getByTestId("redo").click();
    await ready(8);
    await checkShared(true, "Premium", overrides);
    await link.selectOption({ label: "State=Light / Second" });
    await ready(9);
    await checkShared(true, "Premium", overrides, true);
    await expect(link).toHaveCount(0);
    await tab.getByTestId("undo").click();
    await ready(10);
    await checkShared(true, "Premium", overrides);
    await tab.getByTestId("redo").click();
    await ready(11);
    await checkShared(true, "Premium", overrides, true);
    await reopen(11, "shared-swap");
    await checkShared(true, "Premium", overrides, true);
    for (const state of ["Light", "Dark"]) {
      await select(state + " inherited");
      await expect(shared).toHaveAccessibleName("Badge Inherited");
      await expect(shared.locator("option:checked")).toHaveText("Premium");
      await select(state + " explicit");
      await expect(shared).toHaveAccessibleName("Badge Override");
      await expect(shared.locator("option:checked")).toHaveText("Custom");
    }
    await select("Cards");
    await expect(shared.locator("option:checked")).toHaveText("Premium");
    await swaps.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_SHARED_SWAP_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SHARED_SWAP_PNG });
    console.log("Passed shared swap binding, defaults, overrides, history and FIG reopen", engine, browser.version());

    const detach = layer => swaps.getByRole("button", { name: "Detach property: State=Light / " + layer, exact: true });
    const detached = async value => {
      await checkShared(true, value, overrides, false, {}, true);
      await expect(detach("Badge")).toBeEnabled();
      await expect(detach("Second")).toHaveCount(0);
      await expect(link.locator("option")).toHaveText(["Choose a layer", "State=Light / Second"]);
    };
    await detach("Badge").press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await expect(detach("Second")).toBeFocused();
    await detach("Second").press("Enter");
    await ready(1);
    await detached("Premium");
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkShared(true, "Premium", overrides, true);
    await expect(detach("Second")).toBeEnabled();
    await tab.getByTestId("redo").click();
    await ready(3);
    await detached("Premium");
    await shared.selectOption({ label: "Basic" });
    await ready(4);
    await detached("Basic");
    await reopen(4, "detached-swap");
    await select("Cards");
    await detached("Basic");
    await swaps.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_DETACHED_SWAP_PNG)
      await tab.screenshot({ path: process.env.PENCIL_DETACHED_SWAP_PNG });
    await tab.getByTestId("close").click();
    console.log("Passed shared swap detach, earlier assignments, default change, history and FIG reopen", engine, browser.version());

    await open("shared-swap.fig");
    await select("Cards");
    await link.selectOption({ label: "State=Light / Second" });
    await ready(1);
    await source.selectOption({ label: "State=Dark / Badge" });
    await name.fill("Other");
    await name.press("Enter");
    await ready(2);
    await swaps.getByRole("combobox", { name: "Other Default" }).selectOption({ label: "Premium" });
    await ready(3);
    await select("Light explicit");
    await shared.selectOption({ label: "Custom" });
    await ready(4);
    await save(4);
    await downloadCopy("before-move");
    await select("Cards");
    const binding = property => swaps.getByRole("combobox", {
      name: "Link layer: State=Light / Second (" + property + ")", exact: true,
    });
    const cardNames = ["Light inherited", "Light explicit", "Dark inherited", "Dark explicit"];
    const checkMove = async (moved, card) => {
      const { state = "Light", other, badges = ["Custom", "Custom"], otherDefault = "Premium", darkOverride } = card ?? {};
      const { nameOverrides, swapOverrides, ...result } = await tab.workers()[0].evaluate(names => {
        const graph = self.viewportTestGraph();
        const roots = graph.getChildren(graph.getPages()[0].id);
        const cards = roots.find(node => node.name === "Cards");
        const defs = cards.componentPropertyDefinitions.filter(def => def.type === "INSTANCE_SWAP");
        const property = id => defs.find(def => def.id === id)?.name;
        const name = id => graph.getNode(id).name;
        const [light, dark] = graph.getChildren(cards.id);
        const instances = names.map(name => roots.find(node => node.name === name));
        return {
          nameOverrides: instances.map(node => node.instanceOverrides.self.has("name")),
          swapOverrides: instances.map(node => [...node.instanceOverrides.layers.values()]
            .filter(fields => fields.has("componentId")).map(fields => name(fields.get("componentId"))).sort()),
          defaults: defs.map(def => [def.name, name(def.defaultValue)]),
          links: [light, dark].flatMap(node => graph.getChildren(node.id).slice(1)
            .map(layer => layer.componentPropertyReferences.map(ref => property(ref.propertyId)))),
          states: instances.map(node => graph.getNode(node.componentId).componentPropertyValues.State),
          assignments: instances.map(node => Object.entries(node.componentPropertyAssignments)
            .map(([id, value]) => [property(id), name(value)]).sort()),
          children: [light, dark, ...instances].map(node => graph.getChildren(node.id).slice(1)
            .map(child => name(child.componentId))),
        };
      }, cardNames);
      if (card?.resetCount !== undefined) {
        assert.deepEqual(nameOverrides, cardNames.map((_, index) => index >= card.resetCount));
        const lightSwaps = badges[1] === otherDefault ? ["Custom"] : ["Custom", badges[1]].sort();
        const darkSwaps = card.darkChild === otherDefault ? [] : [card.darkChild];
        assert.deepEqual(swapOverrides, [[], lightSwaps, [], darkSwaps]);
      }
      const pair = ["Basic", moved ? otherDefault : "Basic"];
      const property = moved ? "Other" : "Badge";
      const lightAssignments = other ? [["Badge", "Custom"], ["Other", other]] : [["Badge", "Custom"]];
      assert.deepEqual(result, {
        defaults: card?.deleted ? [["Badge", "Basic"]] : [["Badge", "Basic"], ["Other", otherDefault]],
        links: card?.deleted ? [["Badge"], [], []] : [["Badge"], [property], ["Other"]],
        states: ["Light", state, "Dark", "Dark"],
        assignments: [[], lightAssignments, [], darkOverride ? [["Other", darkOverride]] : []],
        children: [pair, [otherDefault], pair, badges, [otherDefault], [card?.darkChild ?? darkOverride ?? otherDefault]],
      });
      if (!card) await expect(binding(property).locator("option:checked")).toHaveText(property);
    };
    await checkMove(false);
    await detach("Second").press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await expect(binding("Badge")).toBeFocused();
    if (engine === "chromium" && process.env.PENCIL_SWAP_MOVE_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SWAP_MOVE_PNG });
    await binding("Badge").selectOption({ label: "Other" });
    await ready(5);
    await checkMove(true);
    await tab.getByTestId("undo").click();
    await ready(6);
    await checkMove(false);
    await tab.getByTestId("redo").click();
    await ready(7);
    await checkMove(true);
    await reopen(7, "moved-swap");
    await select("Cards");
    await checkMove(true);
    await binding("Other").scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_SWAP_MOVED_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SWAP_MOVED_PNG });
    console.log("Passed shared swap move, assignments, history and FIG reopen", engine, browser.version());

    const otherPicker = swaps.getByRole("combobox", { name: /^Other / });
    for (const other of [undefined, "Basic"]) {
      if (other) {
        await open(copyName("before-move"));
        await select("Light explicit");
        await otherPicker.selectOption({ label: other });
        await ready(1);
        await select("Cards");
        await binding("Badge").selectOption({ label: "Other" });
        await ready(2);
        await reopen(2, "moved-explicit");
      }
      const checkCard = async (card, lightOther = other) => {
        await checkMove(true, { ...card, other: lightOther });
        await select("Light explicit");
        await expect(menu("State")).toHaveValue(card.state);
        await expect(shared).toHaveAccessibleName("Badge Override");
        await expect(shared.locator("option:checked")).toHaveText("Custom");
        await expect(otherPicker).toHaveAccessibleName(lightOther ? "Other Override" : "Other Inherited");
        await expect(otherPicker.locator("option:checked")).toHaveText(lightOther ?? card.otherDefault ?? "Premium");
      };
      let previous = { state: "Light", badges: ["Custom", "Custom"] };
      await checkCard(previous);
      // Dark matches the first Badge by name. On return, Second takes
      // Other's default or its explicit assignment.
      for (const next of [
        { state: "Dark", badges: [other ?? "Custom"] },
        { state: "Light", badges: ["Custom", other ?? "Premium"] },
      ]) {
        await menu("State").selectOption(next.state);
        await ready(1);
        await checkCard(next);
        await tab.getByTestId("undo").click();
        await ready(2);
        await checkCard(previous);
        await tab.getByTestId("redo").click();
        await ready(3);
        await checkCard(next);
        await reopen(3, "moved-" + (other ?? "inherited") + "-" + next.state);
        await checkCard(next);
        previous = next;
        const capturePath = next.state === "Dark" ? process.env.PENCIL_MOVED_DARK_PNG : process.env.PENCIL_MOVED_LIGHT_PNG;
        if (other && engine === "chromium" && capturePath) {
          await swaps.scrollIntoViewIfNeeded();
          await tab.screenshot({ path: capturePath });
        }
      }
      // With these layer names the return to Light already restored Second.
      // Reset on the reopened card must keep both property choices.
      await tab.getByTestId("edit-menu").click();
      await tab.getByTestId("edit-instanceReset").click();
      await ready(1);
      await checkCard(previous);
      await tab.getByTestId("undo").click();
      await ready(2);
      await checkCard(previous);
      await tab.getByTestId("redo").click();
      await ready(3);
      await checkCard(previous);
      await reopen(3, "reset-" + (other ?? "inherited"));
      await checkCard(previous);
      const resetPath = other ? process.env.PENCIL_RESET_EXPLICIT_PNG : process.env.PENCIL_RESET_INHERITED_PNG;
      if (engine === "chromium" && resetPath) {
        await swaps.scrollIntoViewIfNeeded();
        await tab.screenshot({ path: resetPath });
      }

      await select("Dark explicit");
      await otherPicker.selectOption({ label: "Basic" });
      await ready(1);
      const checkDefault = async (otherDefault, basicFollowsDefault = false, resetCount, choices = {}) => {
        const { light = other, dark = "Basic" } = choices;
        await select("Cards");
        await expect(otherPicker).toHaveAccessibleName("Other Default");
        await expect(otherPicker.locator("option:checked")).toHaveText(otherDefault);
        for (const name of ["Light inherited", "Dark inherited"]) {
          await select(name);
          await expect(otherPicker).toHaveAccessibleName("Other Inherited");
          await expect(otherPicker.locator("option:checked")).toHaveText(otherDefault);
        }
        await select("Dark explicit");
        await expect(otherPicker).toHaveAccessibleName("Other Override");
        await expect(otherPicker.locator("option:checked")).toHaveText(dark);
        const child = value => basicFollowsDefault && value === "Basic" ? otherDefault : value ?? otherDefault;
        await checkCard({
          state: "Light", otherDefault, darkOverride: dark, resetCount,
          badges: ["Custom", child(light)], darkChild: child(dark),
        }, light);
      };
      const capture = async path => {
        if (engine === "chromium" && path) {
          await swaps.scrollIntoViewIfNeeded();
          await tab.screenshot({ path });
        }
      };
      const changeDefault = async (before, after, revision, customChoices) => {
        // After importing the matching default, Basic remains assigned in
        // the inspector while the children follow the source until reopen.
        const followsDefault = before === "Basic";
        const resetCount = customChoices ? cardNames.length : undefined;
        await select("Cards");
        await otherPicker.selectOption({ label: after });
        await ready(revision);
        await checkDefault(after, followsDefault, resetCount, customChoices);
        await tab.getByTestId("undo").click();
        await ready(revision + 1);
        await checkDefault(before, false, resetCount, customChoices);
        await tab.getByTestId("redo").click();
        await ready(revision + 2);
        await checkDefault(after, followsDefault, resetCount, customChoices);
        if (followsDefault && other) await capture(process.env.PENCIL_AGAIN_LIVE_PNG);
        if (customChoices && other) {
          await select("Cards");
          await capture(process.env.PENCIL_AFTER_CUSTOM_LIVE_PNG);
        }
        return revision + 2;
      };
      const changeAndReopen = async (before, after, revision, name, capturePath) => {
        const redone = await changeDefault(before, after, revision);
        await reopen(redone, name + "-" + (other ?? "inherited"));
        await checkDefault(after);
        await capture(capturePath);
      };
      await checkDefault("Premium");
      await changeAndReopen("Premium", "Custom", 2, "default",
        other ? process.env.PENCIL_DEFAULT_EXPLICIT_PNG : process.env.PENCIL_DEFAULT_INHERITED_PNG);
      // After reopen, the explicit Basic choices must still be overrides
      // even though every layer bound to Other shows the same component.
      await changeAndReopen("Custom", "Basic", 1, "matched",
        other ? process.env.PENCIL_MATCHED_EXPLICIT_PNG : process.env.PENCIL_MATCHED_INHERITED_PNG);
      await changeAndReopen("Basic", "Premium", 1, "changed-again",
        other ? process.env.PENCIL_AGAIN_EXPLICIT_PNG : process.env.PENCIL_AGAIN_INHERITED_PNG);
      await tab.getByTestId("close").click();

      // Return to the matching FIG to reset each card before another import
      // can restore the assigned Basic children.
      await open(copyName("matched-" + (other ?? "inherited")));
      await select("Cards");
      await otherPicker.selectOption({ label: "Premium" });
      let revision = 1;
      await ready(revision);
      await checkDefault("Premium", true, 0);
      for (const [index, target] of cardNames.entries()) {
        await select(target);
        await tab.getByTestId("edit-menu").click();
        await tab.getByTestId("edit-instanceReset").click();
        await ready(++revision);
        await checkDefault("Premium", true, index + 1);
        await tab.getByTestId("undo").click();
        await ready(++revision);
        await checkDefault("Premium", true, index);
        await tab.getByTestId("redo").click();
        await ready(++revision);
        await checkDefault("Premium", true, index + 1);
      }
      await capture(other ? process.env.PENCIL_RESET_LIVE_PNG : process.env.PENCIL_RESET_INHERITED_LIVE_PNG);
      if (other) {
        await select("Dark explicit");
        await capture(process.env.PENCIL_RESET_DARK_PNG);
      }
      // Keep the Reset copy for the previous comparison, but edit the live
      // cards before import can replace their Premium children with Basic.
      const resetCopy = "reset-premium-" + (other ?? "inherited");
      await saveCopy(revision, resetCopy);
      let choices = { light: other, dark: "Basic" };
      for (const variant of other ? ["Light", "Dark"] : ["Dark"]) {
        const next = { ...choices, [variant.toLowerCase()]: "Custom" };
        await select(variant + " explicit");
        await otherPicker.selectOption({ label: "Custom" });
        await ready(++revision);
        await checkDefault("Premium", true, cardNames.length, next);
        await tab.getByTestId("undo").click();
        await ready(++revision);
        await checkDefault("Premium", true, cardNames.length, choices);
        if (variant === "Light") await capture(process.env.PENCIL_CUSTOM_UNDO_PNG);
        await tab.getByTestId("redo").click();
        await ready(++revision);
        await checkDefault("Premium", true, cardNames.length, next);
        choices = next;
      }
      if (other) {
        await select("Dark explicit");
        await capture(process.env.PENCIL_CUSTOM_REDO_PNG);
      }
      // Preserve the Custom download, then change the default on the same
      // live cards before opening either saved version.
      const customCopy = "custom-" + (other ?? "inherited");
      await saveCopy(revision, customCopy);
      revision = await changeDefault("Premium", "Basic", revision + 1, choices);
      const basicCopy = "after-custom-" + (other ?? "inherited");
      await saveCopy(revision, basicCopy);

      // Remove both Other bindings while the new swaps are still live.
      // The Custom children now depend on layer overrides alone.
      const checkDeleted = async (resetCount, children = choices) => {
        await checkMove(true, {
          deleted: true, resetCount, otherDefault: "Basic",
          badges: ["Custom", children.light ?? "Basic"], darkChild: children.dark,
        });
        await select("Cards");
        await expect(otherPicker).toHaveCount(0);
        await expect(shared).toHaveAccessibleName("Badge Default");
        await expect(shared.locator("option:checked")).toHaveText("Basic");
        for (const card of cardNames) {
          await select(card);
          await expect(otherPicker).toHaveCount(0);
        }
        await select("Light explicit");
        await expect(shared).toHaveAccessibleName("Badge Override");
        await expect(shared.locator("option:checked")).toHaveText("Custom");
      };
      await select("Cards");
      await swaps.getByRole("button", { name: "Delete property: Other", exact: true }).click();
      await ready(++revision);
      await checkDeleted(cardNames.length);
      await tab.getByTestId("undo").click();
      await ready(++revision);
      await checkDefault("Basic", false, cardNames.length, choices);
      if (other) await capture(process.env.PENCIL_DELETE_OTHER_UNDO_PNG);
      await tab.getByTestId("redo").click();
      await ready(++revision);
      await checkDeleted(cardNames.length);
      if (other) await capture(process.env.PENCIL_DELETE_OTHER_REDO_PNG);
      const deletedCopy = "deleted-other-" + (other ?? "inherited");
      await saveCopy(revision, deletedCopy);

      // Reset the unbound layers before import adds name overrides again.
      // Light has nothing to undo when Second was already inherited.
      let children = choices;
      for (const variant of ["Light", "Dark"]) {
        const next = { ...children, [variant.toLowerCase()]: "Basic" };
        const recorded = variant === "Dark" || !!other;
        await select(variant + " explicit");
        await tab.getByTestId("edit-menu").click();
        await tab.getByTestId("edit-instanceReset").click();
        if (recorded) revision++;
        await ready(revision);
        await checkDeleted(cardNames.length, next);
        await tab.getByTestId("undo").click();
        await ready(++revision);
        if (recorded) await checkDeleted(cardNames.length, children);
        else await checkDefault("Basic", false, cardNames.length, choices);
        if (!recorded) await capture(process.env.PENCIL_UNBOUND_NOOP_UNDO_PNG);
        await tab.getByTestId("redo").click();
        await ready(++revision);
        await checkDeleted(cardNames.length, next);
        if (other && variant === "Light") await capture(process.env.PENCIL_UNBOUND_LIGHT_PNG);
        children = next;
      }
      await reopen(revision, "reset-unbound-" + (other ?? "inherited"));
      await checkDeleted(0, children);
      if (other) await capture(process.env.PENCIL_UNBOUND_REOPEN_PNG);
      await tab.getByTestId("close").click();
      await open(copyName(deletedCopy));
      await checkDeleted(0);
      await capture(other ? process.env.PENCIL_DELETE_OTHER_REOPEN_PNG : process.env.PENCIL_DELETE_OTHER_INHERITED_PNG);
      await tab.getByTestId("close").click();
      await open(copyName(basicCopy));
      await checkDefault("Basic", false, 0, choices);
      await capture(other ? process.env.PENCIL_AFTER_CUSTOM_REOPEN_PNG : process.env.PENCIL_AFTER_CUSTOM_INHERITED_PNG);
      await tab.getByTestId("close").click();
      await open(copyName(customCopy));
      await checkDefault("Premium", false, 0, choices);
      if (other) await capture(process.env.PENCIL_CUSTOM_REOPEN_PNG);
      await tab.getByTestId("close").click();
      await open(copyName(resetCopy));
      await checkDefault("Premium", false, 0);
      if (other) await capture(process.env.PENCIL_RESET_REOPEN_PNG);
      await tab.getByTestId("close").click();
    }
    console.log("Passed moved swaps, Other deletion, Reset of unbound swaps, history and FIG reopen", engine, browser.version());

    await open(copyName("shared-swap"));
    const switched = {};
    const checkSwitches = () => checkShared(true, "Premium", overrides, true, switched);
    const checkPicker = async (name, state) => {
      await select(name);
      await expect(menu("State")).toHaveValue(state);
      const explicit = name.endsWith(" explicit");
      await expect(shared).toHaveAccessibleName(explicit ? "Badge Override" : "Badge Inherited");
      await expect(shared.locator("option:checked")).toHaveText(explicit ? "Custom" : "Premium");
    };
    let revision = 0;
    for (const [from, to] of [["Light", "Dark"], ["Dark", "Light"]]) {
      for (const role of ["inherited", "explicit"]) {
        const name = from + " " + role;
        await checkPicker(name, from);
        await menu("State").selectOption(to);
        await ready(++revision);
        switched[name] = to;
        await checkSwitches();
        await tab.getByTestId("undo").click();
        await ready(++revision);
        delete switched[name];
        await checkSwitches();
        await tab.getByTestId("redo").click();
        await ready(++revision);
        switched[name] = to;
        await checkSwitches();
      }
    }
    await reopen(revision, "switched-swap");
    await checkSwitches();
    for (const [name, state] of Object.entries(switched)) await checkPicker(name, state);
    await swaps.scrollIntoViewIfNeeded();
    if (engine === "chromium" && process.env.PENCIL_SWITCHED_SWAP_PNG)
      await tab.screenshot({ path: process.env.PENCIL_SWITCHED_SWAP_PNG });
    console.log("Passed shared swap variant switches, assignments, history and FIG reopen", engine, browser.version());

    const checkPairs = async (state, override) => {
      await checkSwitches();
      const pairs = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const [sheet, pairPage, parts, choices] = graph.getPages();
        for (const page of [choices, parts]) {
          const unexpected = graph.getChildren(page.id).find(node =>
            ["Unrelated", "Contains Pair", "Indirect"].includes(node.name));
          if (unexpected) throw Error(`Loaded ${unexpected.name} on ${page.name}`);
        }
        const cards = graph.getChildren(sheet.id).find(node => node.name === "Cards");
        const swap = cards.componentPropertyDefinitions.find(def => def.type === "INSTANCE_SWAP");
        const name = id => graph.getNode(id).name;
        const readChild = child => ({
          name: child.name,
          state: graph.getNode(child.componentId).componentPropertyValues.State,
          assignments: Object.entries(child.componentPropertyAssignments)
            .map(([id, value]) => [id === swap.id, name(value)]),
          badges: graph.getChildren(child.id).filter(layer => layer.type === "INSTANCE")
            .map(layer => [name(layer.componentId), ...graph.getChildren(layer.id)
              .filter(inner => inner.type === "INSTANCE").map(inner => name(inner.componentId))]),
        });
        return graph.getChildren(pairPage.id).map(pair => [
          pair.name, pair.componentPropertyAssignments, graph.getChildren(pair.id).map(readChild),
        ]);
      });
      const inherited = name => ({ name, state: "Dark", assignments: [], badges: [["Premium"]] });
      const untouched = [inherited("Action"), inherited("Secondary")];
      const current = override ?? "Premium";
      const layers = current === "Orbit" ? ["Orbit", "Star"] : [current];
      const edited = { name: "Action", state, assignments: override ? [[true, current]] : [],
        badges: { Dark: [layers], Light: [layers, layers], Plain: [] }[state] };
      assert.deepEqual(pairs, [
        ["Pair", {}, untouched], ["Peer", {}, untouched], ["Editable pair", {}, [edited, inherited("Secondary")]],
      ]);
      await expect(action).toHaveValue(state);
      await expect(badge("Action")).toHaveAccessibleName(override ? "Badge Override" : "Badge Inherited");
      await expect(badge("Action").locator("option:checked")).toHaveText(current);
      await expect(axis("Secondary", "State")).toHaveValue("Dark");
      await expect(badge("Secondary")).toHaveAccessibleName("Badge Inherited");
      await expect(badge("Secondary").locator("option:checked")).toHaveText("Premium");
    };
    await visit("next");
    await select("Editable pair");
    await checkPairs("Dark");
    await badge("Action").selectOption({ label: "Custom" });
    await ready(1);
    await checkPairs("Dark", "Custom");
    const checkPairPage = async (state, choice, capturePath) => {
      await visit("next");
      await select("Editable pair");
      await checkPairs(state, choice);
      const loaded = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        return graph.getPages().slice(2).map(page => graph.getChildren(page.id).map(node => node.name));
      });
      const expected = { Violet: [[], ["Violet"]], Orbit: [["Star"], ["Orbit"]] };
      assert.deepEqual(loaded, expected[choice] ?? [[], []]);
      await nested.scrollIntoViewIfNeeded();
      if (engine === "chromium" && capturePath) await tab.screenshot({ path: capturePath });
    };
    const reopenPair = async (revision, file, state, choice, capturePath) => {
      await reopen(revision, file);
      await checkPairPage(state, choice, capturePath);
    };
    const switchAction = async (from, to, revision, file, capturePath, choice = "Custom") => {
      await action.selectOption(to);
      await ready(++revision);
      await checkPairs(to, choice);
      for (const [command, state] of [["undo", from], ["redo", to]]) {
        await tab.getByTestId(command).click();
        await ready(++revision);
        // Core clears selection when reversing a variant switch.
        await select("Editable pair");
        await checkPairs(state, choice);
      }
      await reopenPair(revision, file, to, choice, capturePath);
    };
    await switchAction("Dark", "Light", 1, "nested-shared-swap", process.env.PENCIL_NESTED_SHARED_SWAP_PNG);
    console.log("Passed exposed shared swap, sibling isolation, history and FIG reopen", engine, browser.version());
    await switchAction("Light", "Plain", 0, "dormant-swap", process.env.PENCIL_DORMANT_SWAP_PNG);
    await switchAction("Plain", "Light", 0, "restored-swap", process.env.PENCIL_RESTORED_SWAP_PNG);
    console.log("Passed dormant and restored exposed swaps, history and FIG reopen", engine, browser.version());

    const editPlain = async (from, to, prefix, plainCapture, lightCapture) => {
      await switchAction("Light", "Plain", 0, prefix + "-before-edit", undefined, from);
      await expect(badge("Action")).toBeEnabled();
      await expect(badge("Action").locator("option")).toHaveText(["Basic", "Custom", "Orbit", "Premium", "Star", "Violet"]);
      await badge("Action").selectOption({ label: to });
      await ready(1);
      await checkPairs("Plain", to);
      await tab.getByTestId("undo").click();
      await ready(2);
      await checkPairs("Plain", from);
      await tab.getByTestId("redo").click();
      await ready(3);
      await checkPairs("Plain", to);
      await reopenPair(3, prefix + "-plain", "Plain", to, plainCapture);
      await switchAction("Plain", "Light", 0, prefix + "-light", lightCapture, to);
    };
    await editPlain("Custom", "Basic", "edited", process.env.PENCIL_EDITED_PLAIN_PNG, process.env.PENCIL_EDITED_LIGHT_PNG);
    await editPlain("Basic", "Violet", "third", process.env.PENCIL_THIRD_PLAIN_PNG, process.env.PENCIL_THIRD_LIGHT_PNG);
    await editPlain("Violet", "Orbit", "nested", process.env.PENCIL_ORBIT_PLAIN_PNG, process.env.PENCIL_ORBIT_LIGHT_PNG);
    console.log("Passed dormant swaps across two unopened pages, history and FIG reopen", engine, browser.version());

    // Orbit → Star is the rendered counterpart of Nested → Violet in the session case.
    const checkMarks = async (visible, choicesOpen) => {
      const result = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const [, pairs, parts, choices] = graph.getPages();
        const roots = page => graph.getChildren(page.id).map(node => node.name);
        const [star] = graph.getChildren(parts.id);
        const orbit = graph.getChildren(choices.id).find(node => node.name === "Orbit");
        const editable = graph.getChildren(pairs.id).find(node => node.name === "Editable pair");
        const [action] = graph.getChildren(editable.id);
        const badges = graph.getChildren(action.id).filter(node => node.type === "INSTANCE");
        const containers = [orbit, ...badges];
        const slotted = graph.getChildren(choices.id).find(node => node.name === "Slotted");
        let assigned = false;
        if (slotted) {
          const slot = graph.getChildren(slotted.id).find(node =>
            node.componentPropertyReferences.some(ref => ref.field === "SLOT_CONTENT"));
          const binding = slot.componentPropertyReferences.find(ref => ref.field === "SLOT_CONTENT");
          assigned = Object.hasOwn(slotted.componentPropertyAssignments, binding.propertyId);
          containers.push(slot);
        }
        const sources = [star, ...containers.map(container =>
          graph.getChildren(container.id).find(child => child.componentId === star.id))];
        const marks = sources.map(source => graph.getChildren(source.id));
        return {
          parts: roots(parts), choices: roots(choices), assigned,
          distinct: new Set(marks.flat().map(mark => mark.id)).size,
          marks: marks.map(children => children.map(mark => [mark.name, mark.visible])),
        };
      });
      const count = choicesOpen ? 5 : 4;
      assert.deepEqual(result, {
        parts: ["Star", "Contains Pair", "Unrelated"],
        choices: choicesOpen ? ["Violet", "Orbit", "Slotted", "Indirect", "Unrelated"] : ["Orbit"],
        assigned: choicesOpen, distinct: count, marks: Array(count).fill([["Mark", visible]]),
      });
    };
    const visibility = tab.getByRole("region", { name: "Visibility properties" });
    const toggle = name => visibility.getByRole("checkbox", { name: new RegExp("^" + name) });
    const renameField = name => visibility.getByRole("textbox", { name: "Rename property: " + name, exact: true });
    const checkProperty = async (name, visible) => {
      await expect(renameField(name)).toHaveValue(name);
      await expect(toggle(name)).toBeVisible();
      await expect(toggle(name)).toBeChecked({ checked: visible });
    };
    const hideMark = async () => {
      await visit("next");
      await select("Star");
      await checkMarks(true, false);
      await visibility.getByRole("combobox", { name: "Layer" }).selectOption({ label: "Mark" });
      const propertyName = visibility.getByRole("textbox", { name: "Property name" });
      await propertyName.fill("Show mark");
      await propertyName.press("Enter");
      await ready(1);
      await toggle("Show mark").click();
      await ready(2);
      await checkMarks(false, false);
    };
    const checkThroughParts = async ({ name, visible }, { pairs, parts } = {}) => {
      const workspace = tab.locator("[data-page]");
      await expect(workspace).toHaveAttribute("data-dirty", "false");
      await expect(workspace).toHaveAttribute("data-undo", "");
      await expect(workspace).toHaveAttribute("data-redo", "");
      await checkPairPage("Light", "Orbit", pairs);
      await visit("next");
      await select("Star");
      await checkProperty(name, visible);
      await checkMarks(visible, false);
      if (engine === "chromium" && parts) await tab.screenshot({ path: parts });
    };
    const checkMarkCopy = async (state, captures = {}) => {
      await checkThroughParts(state, captures);
      await visit("next");
      await select("Orbit");
      await checkMarks(state.visible, true);
      if (engine === "chromium" && captures.choices) await tab.screenshot({ path: captures.choices });
      await tab.getByTestId("close").click();
    };
    await hideMark();
    await visit("next");
    await select("Orbit");
    await checkMarks(false, true);
    await tab.getByTestId("undo").click();
    await ready(3);
    await checkMarks(true, true);
    await tab.getByTestId("redo").click();
    await ready(4);
    await checkMarks(false, true);
    await reopen(4, "hidden-mark");
    const change = "Change component property default";
    const rename = "Rename component property";
    const hidden = { name: "Show mark", visible: false, undo: change, redo: "" };
    const restored = { name: "Show mark", visible: true, undo: "Create component property", redo: change };
    const renamed = { name: "Show star", visible: true, undo: rename, redo: "" };
    await checkMarkCopy(hidden, { pairs: process.env.PENCIL_MARK_PNG });
    console.log("Passed Parts edit before opening Choices, history and FIG reopen", engine, browser.version());

    const copies = tab.locator(".copies");
    const checkParts = async ({ name, visible, undo, redo }, dirty, choicesLoaded = true) => {
      const workspace = tab.locator("[data-page]");
      await expect(tab.locator("#page")).toHaveText("Parts");
      await expect(workspace).toHaveAttribute("data-dirty", String(dirty));
      await expect(workspace).toHaveAttribute("data-undo", undo);
      await expect(workspace).toHaveAttribute("data-redo", redo);
      await expect(tab.getByTestId("redo")).toBeEnabled({ enabled: Boolean(redo) });
      await checkProperty(name, visible);
      await checkMarks(visible, choicesLoaded);
    };
    const saveParts = async (revision, state) => {
      await save(revision);
      await checkParts(state, false);
      return copies.inputValue();
    };
    const historyOnParts = async (command, revision, state, dirty) => {
      await tab.getByTestId(command).click();
      await ready(revision);
      await checkParts(state, dirty);
    };
    const secondSave = async () => {
      await open(copyName("nested-light"));
      await visit("next");
      await select("Editable pair");
      await checkPairs("Light", "Orbit");
      await hideMark();
      const first = await saveParts(2, hidden);
      await historyOnParts("undo", 3, restored, true);
      const second = await saveParts(3, restored);
      return [first, second];
    };
    const checkThreeCopies = async ([first, second], last, state, file, captures) => {
      assert.equal(new Set([first, second, last]).size, 3);
      await downloadCopy(file);
      await copies.selectOption(second);
      await downloadCopy("restored-mark");
      await copies.selectOption(first);
      await downloadCopy("pending-mark");
      await tab.getByTestId("close").click();
      await open(copyName("pending-mark"));
      await checkMarkCopy(hidden, { pairs: process.env.PENCIL_PENDING_MARK_PNG, choices: process.env.PENCIL_PENDING_CHOICES_PNG });
      await open(copyName("restored-mark"));
      await checkMarkCopy(restored, { pairs: process.env.PENCIL_RESTORED_MARK_PNG, choices: process.env.PENCIL_RESTORED_CHOICES_PNG });
      await open(copyName(file));
      await checkMarkCopy(state, captures);
    };
    const beforeRedo = await secondSave();
    await historyOnParts("redo", 4, hidden, true);
    await historyOnParts("undo", 5, restored, false);
    await historyOnParts("redo", 6, hidden, true);
    await checkThreeCopies(beforeRedo, await saveParts(6, hidden), hidden, "redone-mark", {
      pairs: process.env.PENCIL_REDONE_MARK_PNG, choices: process.env.PENCIL_REDONE_CHOICES_PNG,
    });
    console.log("Passed Undo and Redo on Parts across saves and first Choices visit in all three copies", engine, browser.version());

    const beforeRename = await secondSave();
    await renameField(restored.name).fill(renamed.name);
    await renameField(restored.name).press("Enter");
    await ready(4);
    await checkParts(renamed, true);
    await historyOnParts("undo", 5, { ...restored, redo: rename }, false);
    await historyOnParts("redo", 6, renamed, true);
    await checkThreeCopies(beforeRename, await saveParts(6, renamed), renamed, "renamed-mark", {
      pairs: process.env.PENCIL_RENAMED_MARK_PNG, parts: process.env.PENCIL_RENAMED_PARTS_PNG,
      choices: process.env.PENCIL_RENAMED_CHOICES_PNG,
    });
    console.log("Passed rename on Parts after second save, branched history and FIG reopen", engine, browser.version());

    await open(copyName("renamed-mark"));
    await checkThroughParts(renamed);
    const starOff = { ...hidden, name: renamed.name };
    const starOn = { ...renamed, undo: "", redo: change };
    await toggle(renamed.name).click();
    await ready(1);
    await checkParts(starOff, true, false);
    const offCopy = await saveParts(1, starOff);
    await historyOnParts("undo", 2, starOn, true);
    const onCopy = await saveParts(2, starOn);
    assert.notEqual(offCopy, onCopy);
    await downloadCopy("star-on");
    await copies.selectOption(offCopy);
    await downloadCopy("star-off");
    await tab.getByTestId("close").click();
    await open(copyName("star-off"));
    await checkMarkCopy(starOff, {
      pairs: process.env.PENCIL_STAR_OFF_PAIRS_PNG, parts: process.env.PENCIL_STAR_OFF_PARTS_PNG,
      choices: process.env.PENCIL_STAR_OFF_CHOICES_PNG,
    });
    await open(copyName("star-on"));
    await checkMarkCopy(starOn, {
      pairs: process.env.PENCIL_STAR_ON_PAIRS_PNG, parts: process.env.PENCIL_STAR_ON_PARTS_PNG,
      choices: process.env.PENCIL_STAR_ON_CHOICES_PNG,
    });
    console.log("Passed reopened Show star default, save with Choices pending, Undo and both FIG copies", engine, browser.version());

    const checkCards = async state => {
      const cards = await tab.workers()[0].evaluate(() => {
        const graph = self.viewportTestGraph();
        const roots = graph.getChildren(graph.getPages()[0].id);
        return ["Card", "Locked card", "Editable card"].map(name => {
          const card = roots.find(layer => layer.name === name);
          return graph.getChildren(card.id).map(child => [
            graph.getNode(child.componentId).componentPropertyValues.State, graph.getChildren(child.id)[0].text,
          ]);
        });
      });
      const original = ["Default", "Button"];
      const edited = state === "Hover" ? ["Hover", "Hovered"] : original;
      assert.deepEqual(cards, [[original, original], [original, original], [edited, original]]);
    };
    await open("variants-nested.fig");
    await select("Inheriting instance");
    await expect(menu("State").locator('option[value="Loop"]')).toBeEnabled();
    await select("Locked card");
    await expect(action).toBeDisabled();
    await select("Editable card");
    await expect(panel).toBeHidden();
    await expect(action).toHaveValue("Default");
    await expect(axis("Action", "Size")).toHaveValue("Small");
    await expect(axis("Action", "Size").locator('option[value="Large"]')).toBeDisabled();
    await expect(action.locator('option[value="Pressed"]')).toBeDisabled();
    await expect(action.locator('option[value="Loop"]')).toBeDisabled();
    await checkCards("Default");
    await action.selectOption("Hover");
    await ready(1);
    await checkCards("Hover");
    await tab.getByTestId("undo").click();
    await ready(2);
    await checkCards("Default");
    await tab.getByTestId("redo").click();
    await ready(3);
    await checkCards("Hover");
    await reopen(3, "nested-variants");
    await select("Editable card");
    await expect(action).toHaveValue("Hover");
    await expect(axis("Secondary", "State")).toHaveValue("Default");
    await action.scrollIntoViewIfNeeded();
    await checkCards("Hover");
    if (engine === "chromium" && process.env.PENCIL_NESTED_VARIANTS_PNG)
      await tab.screenshot({ path: process.env.PENCIL_NESTED_VARIANTS_PNG });
    await tab.getByTestId("close").click();
    console.log("Passed isolated nested variant switch, history and FIG reopen", engine, browser.version());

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
    await reopen(12, "variants");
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
