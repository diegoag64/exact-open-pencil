// Run from the disposable OpenPencil checkout, with the port module passed by path.
import assert from "node:assert/strict";
import { AVAILABLE_LOCALES, LOCALE_DIR_NAMES, LOCALE_LABELS, resolveBrowserLocale } from "./packages/vue/src/i18n/locale.ts";
import { filesMessageDefaults } from "./packages/vue/src/i18n/messages/files.ts";

import { editorMessageDefaults } from "./packages/vue/src/i18n/messages/editor.ts";
import { fontsMessageDefaults } from "./packages/vue/src/i18n/messages/fonts.ts";
import { settingsMessageDefaults } from "./packages/vue/src/i18n/messages/settings.ts";
import { aiMessageDefaults } from "./packages/vue/src/i18n/messages/ai.ts";
import { menuMessageDefaults } from "./packages/vue/src/i18n/messages/menu.ts";
import { commonMessageDefaults } from "./packages/vue/src/i18n/messages/common.ts";

import { commandMessageDefaults } from "./packages/vue/src/i18n/messages/commands.ts";
import { toolMessageDefaults } from "./packages/vue/src/i18n/messages/tools.ts";

import { pickerPanelMessageDefaults } from "./packages/vue/src/i18n/messages/panels/pickers.ts";
import { libraryPanelMessageDefaults } from "./packages/vue/src/i18n/messages/panels/libraries.ts";
import { typographyPanelMessageDefaults } from "./packages/vue/src/i18n/messages/panels/typography.ts";
import { panelMessageDefaults } from "./packages/vue/src/i18n/messages/panels.ts";
import { slideMessageDefaults } from "./packages/vue/src/i18n/messages/slides.ts";

const { fontIssueLabels, plural, onlineFontLabels, systemFontLabels, fontCacheLabels, fallbackLabels, keepLabels, keptFontCounts, gamutLabels, zoomSpeedLabels, pixelSnapLabels, minimapLabels, tabEdited, toggleLabels, showUiLabels, scaleLabels, themeLabels, motionLabels, savePanelLabels, operationLabels, paneNames, panelLabels, underlineLengthLabels, underlineLabels, pickerLabels, decorationColorLabels, faceLabels, decorationLabels, alignmentLabels, detailLabels, setLabels, figureLabels, openTypeLabels, featureLabels, fontFamilyLabels, fontWeightLabels, axisLabels, textLengthLabels, sizeLabels, spacingLabels, listLabels, resizeLabels, minWidthLabels, maxWidthLabels, minHeightLabels, maxHeightLabels, currentSizeLabels, truncationLabels, textBoxLabels, textCaseLabels, textLinkLabels, editorFormatter, documentErrors, copyLabels, tabLabels, tourLabels, welcomeLabels, closeLabels, settingsLabels, paletteLabels, fileLabels, viewLabels, editLabels, homeIntro, homeActions, searchLabels, clearLabels, noMatchLabels, recentLabels, resolveLocale } = await import(process.env.PORT_LOCALE);
assert.deepEqual(Object.keys(searchLabels), AVAILABLE_LOCALES);
for (const code of AVAILABLE_LOCALES) {
  const dir = LOCALE_DIR_NAMES[code];
  const messages = code === "en" ? filesMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/files.json`).json();
  assert.equal(tabEdited[code], code === "en" ? messages.tabEdited.input : messages.tabEdited);
  const common = code === "en" ? commonMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/common.json`).json();
  const menu = code === "en" ? menuMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/menu.json`).json();
  const settings = code === "en" ? settingsMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/settings.json`).json();
  const ai = code === "en" ? aiMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/ai.json`).json();
  const commands = code === "en" ? commandMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/commands.json`).json();
  const tools = code === "en" ? toolMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/tools.json`).json();
  assert.deepEqual(closeLabels[code].split("|"), [messages.unsavedChanges, messages.saveBeforeClosingDescription, messages.discard, common.cancel]);
  assert.equal(panelLabels[code].navigation, settings.mobilePanelNavigation);
  const editor = code === "en" ? editorMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/editor.json`).json();
  // Our canvas always presents sRGB. Avoid attributing that to the display.
  assert.match(gamutLabels[code][0], /Display-P3/);
  assert.match(gamutLabels[code][0], /sRGB/);
  assert.notEqual(gamutLabels[code][0], editor.wideGamutUnavailable);
  assert.deepEqual(gamutLabels[code].slice(1), [common.browserSupport, common.dismiss]);
  assert.equal(toggleLabels[code], menu.toggleUI);
  const speedFormat = new Intl.NumberFormat(code);
  assert.deepEqual(zoomSpeedLabels(code).split("|"), [settings.zoomSpeed, settings.zoomSpeedDescription,
    ...[0.1, 0.25, 0.5, 0.75, 1, 1.5, 2].map(speed => speedFormat.format(speed) + "×")]);
  assert.equal(pixelSnapLabels[code], menu.snapToPixelGrid);
  assert.deepEqual(minimapLabels[code], [menu.minimap, menu.hideMinimap]);
  assert.equal(showUiLabels[code], code === "en" ? editor.showUI.input : editor.showUI);
  assert.deepEqual(scaleLabels[code], [settings.interfaceScale, settings.resetToDefault]);
  assert.deepEqual(themeLabels[code].split("|"), [menu.theme, menu.themeAuto, menu.themeLight, menu.themeDark, settings.resetToDefault]);
  assert.deepEqual(motionLabels[code].split("|"), [settings.animations, settings.animationsSystem, settings.animationsOff]);
  const fonts = code === "en" ? fontsMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/fonts.json`).json();
  for (const [key, text] of Object.entries(fontIssueLabels[code])) {
    const own = code === "en" ? fonts[key]?.input ?? fonts[key] : fonts[key];
    assert.deepEqual(text, own, code + " " + key);
  }
  for (const count of [0, 1, 2, 3, 5, 11, 100]) assert(plural(code, fontIssueLabels[code].affectedLayerCount, count));
  assert.deepEqual(onlineFontLabels[code].split("|"), [fonts.onlineFonts, fonts.downloadMissingWebFonts]);
  assert.deepEqual(systemFontLabels[code].split("|"), [fonts.systemFontAccess, fonts.systemFontsAvailable, fonts.allowBrowserFontAccess,
    common.allow, common.enabled, common.unavailable, common.denied]);
  assert.deepEqual(fontCacheLabels[code].split("|"), [fonts.downloadedCache, fonts.clearCache, fonts.downloadedFontCacheCleared,
    fonts.downloadedFontCacheClearFailed]);
  assert.deepEqual(fallbackLabels[code].split("|"), [fonts.fallbackPacks, fonts.downloadFallbackPacksDescription,
    common.download, fonts.fallbackDownloaded, fonts.fallbackDownloadFailed]);
  assert.deepEqual(keepLabels[code].split("|"), [fonts.keepDownloadedFonts, fonts.keepDownloadedFontsDescription,
    fonts.keep, fonts.downloadedFontsKept, fonts.downloadedFontsKeepRefused]);
  assert.deepEqual(keptFontCounts[code], code === "en" ? fonts.cachedFontCount.input ?? fonts.cachedFontCount : fonts.cachedFontCount);
  for (const count of [0, 1, 2, 3, 5, 11, 100]) assert(plural(code, keptFontCounts[code], count));
  const prefs = settingsLabels[code].split("|");
  const range = code === "en" ? settings.recentFilesLimitRange.input : settings.recentFilesLimitRange;
  if (code === "ar") assert.deepEqual(prefs.slice(11), [settings.mirrorInterface, settings.resetToDefault, settings.mirrorInterfaceDescription]);
  else assert.equal(prefs.length, 11);
  assert.deepEqual(prefs.slice(0, 6), [menu.language, settings.recentFilesLimit, settings.recentFilesLimitCustom,
    range.replace("{min}", "1").replace("{max}", "1000"), common.apply, common.done]);
  assert(prefs.every(label => label.trim()));
  assert.equal(prefs[7].split("{count}").length, 2);
  const palette = paletteLabels[code].split("|");
  assert.equal(palette.length, 13);
  assert.deepEqual(palette.slice(0, 6), [commands.paletteAriaLabel, commands.paletteSearchAriaLabel,
    commands.paletteSearchPlaceholder, commands.paletteNoCommands, menu.keyboardShortcuts, common.done]);
  assert(palette.every(label => label.trim() && !label.includes("\n")));
  const file = fileLabels[code].split("|");
  assert.equal(file.length, 16);
  assert.equal(file[8], menu.openTour);
  assert.equal(file[9], menu.saveAs);
  assert.deepEqual(file.slice(10), [menu.documentation, menu.community, menu.github, menu.reportProblem, menu.whatsNew,
    menu.supportOpenPencil]);
  assert.deepEqual(file.slice(0, 7), [menu.file, menu.edit, menu.help, menu.closeTab,
    menu.selectPreviousTab, menu.selectNextTab, menu.settings]);
  const savePanel = savePanelLabels(code);
  assert.equal(savePanel.prompt, file[7]);
  assert.ok(savePanel.message.trim() && savePanel.suffix.trim());
  assert.doesNotMatch(savePanel.suffix, /[/:.]/);
  assert(file[7].trim() && !fileLabels[code].includes("\n"));
  if (code !== "en") assert.notEqual(file[7], "Save Copy");
  assert.deepEqual(viewLabels[code].split("|"), [menu.view, commands.zoomTo100, commands.zoomToFit,
    menu.zoomIn, menu.zoomOut, menu.splitRight, menu.splitDown, commands.previousPage, commands.nextPage,
    commands.zoomToSelection, commands.zoomToPreviousFrame, commands.zoomToNextFrame]);
  assert(!viewLabels[code].includes("\n"));
  assert.deepEqual(editLabels[code], { rectangle: tools.rectangle, polygon: tools.polygon, star: tools.star,
    undo: commands.undo, redo: commands.redo,
    selectAll: commands.selectAll, selectInverse: commands.selectInverse });
  assert.equal(homeIntro[code].home, messages.home);
  assert.equal(homeIntro[code].newTab, messages.newTab);
  assert(homeIntro[code].title.trim() && homeIntro[code].hint.includes("FIG"));
  if (code !== "en") {
    assert.notEqual(homeIntro[code].title, homeIntro.en.title);
    assert.notEqual(homeIntro[code].hint, homeIntro.en.hint);
  }
  assert.equal(homeActions[code].settings, settings.title);
  for (const kind of ["write", "read", "storage", "recent", "refresh", "open", "unsupported"])
    assert(documentErrors[code][kind], code + " " + kind);
  assert(documentErrors[code].unsupported.includes(".fig"));
  const copy = copyLabels[code];
  assert(copy.heading && copy.selector && copy.hint);
  assert(copy.option.includes("{id}") && copy.saved.includes("{revision}"));
  assert(copy.download.toLowerCase().includes(common.download.toLowerCase()) && copy.download.includes("FIG"), code);
  assert.ok(operationLabels[code].page.trim());
  assert.ok(operationLabels[code].working.endsWith("…"));
  assert.ok(operationLabels[code].suffix.includes(".fig"));
  const counts = editorFormatter(code)(12345, 67890);
  assert(counts.includes((12345).toLocaleString(code)) && counts.includes((67890).toLocaleString(code)), code);
  const statuses = tabLabels[code].split("|");
  assert(statuses.length === 4 && statuses.every(Boolean) && statuses[0] !== statuses[1]);
  const single = paneNames(code, "");
  assert.equal(single.fit, viewLabels[code].split("|")[2]);
  const directions = ["left", "right", "top", "bottom"];
  const paths = directions.flatMap(a => [a, ...directions.flatMap(b =>
    [a + " " + b, ...directions.map(c => a + " " + b + " " + c)])]);
  for (const field of ["canvas", "activate", "close", "zoom", "resize"]) {
    const names = paths.map(path => paneNames(code, path)[field]);
    assert(names.every(Boolean) && new Set(names).size === paths.length, code + " " + field);
  }
  if (code !== "en") assert(paneNames(code, "left").close.startsWith(menu.closeView));
  const typography = code === "en" ? typographyPanelMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/panels/typography.json`).json();
  assert.deepEqual(textLinkLabels[code], [typography.link, typography.linkPlaceholder, typography.removeLink]);
  const panels = code === "en" ? panelMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/panels.json`).json();
  assert.deepEqual(underlineLengthLabels[code], [typography.decorationThickness, typography.decorationThicknessMode,
    typography.decorationOffset, typography.decorationOffsetMode, panels.auto, panels.sizingFixed]);
  assert.deepEqual(underlineLabels[code], [typography.decorationStyle, typography.decorationSolid,
    typography.decorationDotted, typography.decorationWavy, typography.skipInk]);
  const picker = code === "en" ? pickerPanelMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/panels/pickers.json`).json();
  assert.deepEqual(pickerLabels[code], [picker.editColor, picker.red, picker.green, picker.blue, picker.alpha, picker.hue, picker.saturation, picker.brightness, picker.lightness, panels.colorHintHsl, panels.colorHintHsb, tools.eyedropperSample]);
  assert.deepEqual([panels.colorFormatRgb, panels.colorFormatHsl, panels.colorFormatHsb], ["RGB", "HSL", "HSB"]);
  assert.deepEqual(decorationColorLabels[code], [typography.decorationColor, typography.decorationTextColor,
    typography.addDecorationColor, typography.removeDecorationColor]);
  assert.deepEqual(faceLabels[code], [menu.bold, menu.italic]);
  assert.deepEqual(decorationLabels[code], [menu.underline, menu.strikethrough]);
  assert.deepEqual(detailLabels[code], {
    letterCase: typography.letterCase, numbers: typography.numbers, letterforms: typography.letterforms,
    other: typography.otherFeatures, CASE: typography.caseSensitiveForms, CPSP: typography.capitalSpacing,
    FRAC: typography.fractions, ZERO: typography.slashedZero, DLIG: typography.rareLigatures,
    ORDN: typography.ordinals, SALT: typography.stylisticAlternates, SWSH: typography.swashes,
    TITL: typography.titlingAlternates, HLIG: typography.historicalLigatures, SINF: typography.scientificInferiors,
  });
  assert.deepEqual(setLabels[code], [typography.moreFeatures, typography.stylisticSets,
    typography.stylisticSet.input ?? typography.stylisticSet, typography.characterVariants,
    typography.characterVariant.input ?? typography.characterVariant]);
  assert.deepEqual(figureLabels[code], {
    numberStyle: typography.numberStyle, numberPosition: typography.numberPosition,
    DEFAULT: typography.numberStyleDefault, PNUM_LNUM: typography.proportionalLining,
    TNUM_LNUM: typography.tabularLining, PNUM_ONUM: typography.proportionalOldstyle,
    TNUM_ONUM: typography.tabularOldstyle, NORMAL: typography.positionNormal,
    SUPS: typography.positionSuperscript, SUBS: typography.positionSubscript,
  });
  assert.equal(openTypeLabels[code], panels.openTypeFeatures);
  assert.deepEqual(featureLabels[code], [panels.standardLigatures, panels.contextualAlternates, panels.kerning]);
  assert.deepEqual(axisLabels[code], { wght: typography.axisWeight, wdth: typography.axisWidth,
    slnt: typography.axisSlant, ital: typography.axisItalic, opsz: typography.axisOpticalSize,
    FILL: typography.axisFill, GRAD: typography.axisGrade, mode: panels.opticalSizeMode });
  assert.deepEqual(textLengthLabels[code], [panels.lineHeight, panels.letterSpacing, panels.auto, panels.lineHeightMode, panels.sizingFixed]);
  assert.equal(fontFamilyLabels[code], panels.fontFamily);
  assert.equal(fontWeightLabels[code], panels.fontWeight);
  assert.equal(sizeLabels[code], panels.fontSize);
  assert.deepEqual(spacingLabels[code], [panels.listSpacing, panels.paragraphSpacing, panels.paragraphIndent, panels.mixed]);
  assert.deepEqual(listLabels[code], [panels.listStyle, panels.listNone, panels.listBulleted,
    panels.listNumbered, panels.listChecklist, panels.hangingLists]);
  assert.deepEqual(resizeLabels[code], [panels.resizing, panels.resizeAutoWidth, panels.resizeAutoHeight, panels.resizeFixed]);
  assert.deepEqual(minWidthLabels[code], [panels.minWidthShort, panels.addMinWidth, panels.removeMinWidth]);
  assert.deepEqual(maxWidthLabels[code], [panels.maxWidthShort, panels.addMaxWidth, panels.removeMaxWidth]);
  assert.deepEqual(minHeightLabels[code], [panels.minHeightShort, panels.addMinHeight, panels.removeMinHeight]);
  assert.deepEqual(maxHeightLabels[code], [panels.maxHeightShort, panels.addMaxHeight, panels.removeMaxHeight]);
  assert.deepEqual(currentSizeLabels[code], [panels.setToCurrentWidth, panels.setToCurrentHeight]);
  assert.deepEqual(truncationLabels[code], [panels.truncation, panels.truncationDisabled, panels.truncationEnding, panels.maxLines]);
  assert.deepEqual(textBoxLabels[code], [panels.direction, panels.auto, typography.verticalTrim,
    typography.verticalTrimStandard, typography.verticalTrimCapHeight]);
  assert.deepEqual(alignmentLabels[code], [panels.textAlignment, panels.verticalTextAlignment, panels.alignLeft,
    panels.alignCenterHorizontally, panels.alignRight, panels.alignTop, panels.alignCenterVertically, panels.alignBottom]);
  assert.deepEqual(textCaseLabels[code], [panels.textCase, panels.textCaseOriginal, panels.textCaseUpper,
    panels.textCaseLower, panels.textCaseTitle, typography.textCaseSmallCaps, typography.textCaseSmallCapsForced]);
  for (const key of ["layers", "pages", "design", "position", "noSelection"])
    assert.equal(panelLabels[code][key], panels[key], code + " " + key);
  const slides = code === "en" ? slideMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/slides.json`).json();
  const [readOnly, ...navigation] = tourLabels[code].split("|");
  assert(readOnly);
  assert.deepEqual(navigation, [slides.previous, slides.next]);
  const welcome = welcomeLabels[code].split("|");
  for (const label of navigation) assert(welcome[5].includes(label), code);
  assert.deepEqual(welcome.slice(0, 3), [ai.aiSetupWelcomeTitle, ai.aiSetupSkip, ai.aiSetupContinue]);
  assert(welcome.length === 8 && welcome.every(Boolean));
  assert.equal(homeActions[code].tour, ai.aiSetupWelcomeTourTitle);
  assert.equal(homeActions[code].newDesign, messages.newDesign);
  assert.equal(homeActions[code].open, menu.open);
  assert.equal(homeActions[code].close, common.close);
  const recent = recentLabels[code];
  assert.equal(recent.browserCopy.split("{id}").length, 2);
  assert(recent.macLocation.trim() && !recent.macLocation.includes("{id}"));
  const library = code === "en" ? libraryPanelMessageDefaults :
    await Bun.file(`packages/vue/src/i18n/locales/${dir}/panels/libraries.json`).json();
  assert.equal(recent.gridView, library.gridView);
  assert.equal(recent.listView, library.listView);
  assert.equal(recent.actions, code === "en" ? messages.documentActions.input : messages.documentActions);
  assert.equal(recent.remove, messages.removeFromRecent);
  assert.equal(recent.heading, messages.recentFiles);
  assert.equal(recent.empty, messages.noRecentFiles);
  assert.equal(recent.desktop, messages.noRecentFilesDescription);
  assert(recent.browser.trim() && recent.browser !== messages.noRecentFilesWorkspaceDescription);
  assert.equal(searchLabels[code], messages.searchFiles);
  assert.equal(clearLabels[code], common.clear);
  assert.equal(noMatchLabels[code], code === "en" ? messages.noMatchingFiles.input : messages.noMatchingFiles);
  assert.equal(resolveLocale(["fr-CA", "en"], code), code);
}

const cases = [
  ...AVAILABLE_LOCALES.map(code => [code]), [], ["nl-NL"], ["bad_tag", "de-AT"],
  ["en-US", "it"], ["fr-CA", "pt-PT"], ["pt"], ["pt-PT"], ["zh"], ["ZH-cn"],
  ["zh-SG"], ["zh-Hans-HK"], ["zh-TW", "fr-CA"], ["zh-Hant"], ["ar-EG"],
  ["ko-KR"], ["es-MX"], ["ja-JP"], ["it-IT", "en-US"], ["ru-Latn", "pl-PL"],
];
for (const languages of cases) {
  const expected = resolveBrowserLocale(languages);
  assert.equal(resolveLocale(languages), expected, languages.join(","));
  assert.equal(resolveLocale(languages, "pt-br"), expected);
}
await Bun.write(process.env.LANGUAGE_OPTIONS, JSON.stringify(LOCALE_LABELS));
console.log("Locale parity", cases.length, "language lists,", AVAILABLE_LOCALES.length, "catalogs");

assert.equal(editorFormatter("en")(0, 1), "Revision 0 · 1 node");
assert.equal(editorFormatter("pl")(3, 22), "Wersja 3 · 22 węzły");
assert.equal(editorFormatter("pl")(3, 12), "Wersja 3 · 12 węzłów");
assert.equal(editorFormatter("ru")(1, 21), "Версия 1 · 21 узел");
assert.equal(editorFormatter("ru")(1, 11), "Версия 1 · 11 узлов");
