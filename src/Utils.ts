import { setIcon, editorLivePreviewField, Notice, MarkdownRenderer, App, TFile, CachedMetadata, EditorPosition, Editor, loadPrism, Component } from "obsidian";

import { EditorState } from "@codemirror/state";

import { manualLang, Icons, SVG_FILE_PATH, SVG_FOLDER_PATH, EXECUTE_CODE_SUPPORTED_LANGUAGES, fadeOutLineCount, Languages } from "./Const";
import { buildSvg, svgToDataUri } from "./CustomSvg";
import { generatePromptColorStyles } from "./PromptUtils";
import { generateSyntaxThemeStyles } from "./SyntaxThemeUtils";
import { CodeblockCustomizerSettings, ColorTheme, Colors, HighlightStyle, LineNumberSeparatorStyle, PluginSettings, SemiFoldEffect, CollapseIconStyle } from "./Settings";
import CodeBlockCustomizerPlugin from "./main";
import { CBCParameters } from "./Parsing";
import { FoldingState } from "./EditorView/EditorEffects";

import { toBlob } from 'html-to-image';

let cachedMode: "light" | "dark" | null = null;
const settingStyleSheets = new WeakMap<Document, CSSStyleSheet>();
let settingCssText = '';

export function adoptSettingStyles(doc: Document): void {
  let sheet = settingStyleSheets.get(doc);
  if (!sheet) {
    const win = doc.defaultView;
    if (!win) {
      return;
    }
    sheet = new win.CSSStyleSheet();
    settingStyleSheets.set(doc, sheet);
  }

  sheet.replaceSync(settingCssText);

  if (!doc.adoptedStyleSheets.includes(sheet)) {
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  }
}// adoptSettingStyles

export function clearSettingStyles(app?: App): void {
  for (const doc of getTargetDocuments(app)) {
    const sheet = settingStyleSheets.get(doc);
    if (sheet) {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(s => s !== sheet);
      settingStyleSheets.delete(doc);
    }
  }
}// clearSettingStyles

export function escapeRegex(text: string): string {
  return text.replace(/[-/\\^$*+?.()|[\]{}%]/g, '\\$&');
}// escapeRegex

export function getTargetDocuments(app?: App): Document[] {
  const docs = new Set<Document>([document, activeDocument]);
  const rootDoc = app?.workspace?.rootSplit?.doc;
  if (rootDoc) {
    docs.add(rootDoc);
  }
  app?.workspace?.iterateAllLeaves((leaf) => {
    const leafDoc = leaf.view?.containerEl?.doc;
    if (leafDoc) {
      docs.add(leafDoc);
    }
  });
  return Array.from(docs);
}// getTargetDocuments

function retrieveCurrentMode(): "light" | "dark" {
  for (const doc of getTargetDocuments()) {
    const body = doc.querySelector('body');
    if (body !== null) {
      if (body.classList.contains('theme-light')) {
        return "light";
      } else if (body.classList.contains('theme-dark')) {
        return "dark";
      }
    }
  }
  return 'dark'; // fall back to dark
}// retrieveCurrentMode

export function getCurrentMode(): "light" | "dark" {
  if (cachedMode === null) {
    cachedMode = retrieveCurrentMode();
  }
  return cachedMode;
}// getCurrentMode

export function refreshCachedMode(): void {
  cachedMode = retrieveCurrentMode();
}// refreshCachedMode

export function getDefaultParameters(): CBCParameters {
  return {
    defaultLinesToHighlight: { lineNumbers: [], words: [], lineSpecificWords: [] },
    outputLinesToHighlight: { lineNumbers: [], words: [], lineSpecificWords: [] },
    defaultTextToHighlight: { allWordsInLine: [], lineSpecificTextBetween: [], lineSpecificWords: [], textBetween: [], words: [] },
    outputTextToHighlight: { allWordsInLine: [], lineSpecificTextBetween: [], lineSpecificWords: [], textBetween: [], words: [] },
    alternativeLinesToHighlight: { lines: [], words: [], lineSpecificWords: [], outputLines: [], outputWords: [], outputLineSpecificWords: [] },
    alternativeTextToHighlight: { allWordsInLine: [], lineSpecificWords: [], words: [], textBetween: [], lineSpecificTextBetween: [], outputAllWordsInLine: [], outputWords: [], outputLineSpecificWords: [], outputTextBetween: [], outputLineSpecificTextBetween: [] },
    isSpecificNumber: false,
    lineNumberOffset: 0,
    lineNumberJumps: [],
    showNumbers: "",
    hasTitle: false,
    headerDisplayText: "",
    fold: false,
    unfold: false,
    language: "",
    displayLanguage: "",
    hasLangBorderColor: false,
    exclude: false,
    fenceChar: null,
    fenceCount: 0,
    indentLevel: 0,
    indentCharacter: 0,
    lineSeparator: '',
    textSeparator: '',
    prompt: { lineNumbers: [], text: "", values: { user: null, host: null, path: null, db: null, branch: null, module: null } },
    parsePromptId: null,
    noPrompt: false,
    noPromptLines: [],
    noParse: false,
    noParseLines: [],
    group: '',
    tab: '',
    output: false,
    hideLines: [],
    expand: false,
  }
}// getDefaultParameters

export function isSpecificHeader(parameters: CBCParameters, settings: CodeblockCustomizerSettings, isMemberOfTabbedGroup: boolean, lineCount: number, mode: "editor" | "reading"): boolean {
  // file or title specified
  if (parameters.hasTitle) {
    return true;
  }

  // block is a grouped code block
  if (isMemberOfTabbedGroup) {
    return true;
  }

  // inversefold
  const { foldByDefault } = determineDefaultFoldState(parameters, settings, lineCount, false, mode);
  if (foldByDefault) {
    return true;
  }

  // always show icon or language tag
  if (parameters.language.length > 0 && (settings.pluginSettings.header.alwaysDisplayCodeblockIcon || settings.pluginSettings.header.alwaysDisplayCodeblockLang)) {
    return true;
  }

  return false;
}// isSpecificHeader

export function getVisibleLineCount(parameters: CBCParameters, contentLineCount: number): number {
  if (parameters.hideLines.length === 0) {
    return contentLineCount;
  }

  const hiddenLines = new Set(parameters.hideLines);
  let visibleCount = 0;
  let displayedLineNumber = parameters.lineNumberOffset;
  let jumpIdx = 0;
  const jumps = (parameters.lineNumberJumps || []).filter(j => j.lineNumber > parameters.lineNumberOffset);

  for (let i = 0; i < contentLineCount; i++) {
    displayedLineNumber++;

    if (jumps && jumps.length > 0 && jumpIdx < jumps.length && displayedLineNumber === jumps[jumpIdx].lineNumber) {
      displayedLineNumber = jumps[jumpIdx].newStartNumber;
      jumpIdx++;
    }

    if (!hiddenLines.has(displayedLineNumber)) {
      visibleCount++;
    }
  }

  return visibleCount;
}// getVisibleLineCount

export function determineDefaultFoldState(parameters: CBCParameters, settings: CodeblockCustomizerSettings, lineCount: number, isSpecificHeader: boolean, mode: "editor" | "reading"): { foldByDefault: boolean; useSemiFold: boolean } {
  const { inverseFold, ignoreShortBlocksOnInverseFold } = settings.pluginSettings.codeblock.folding;
  const { enableSemiFold, visibleLines, autoFoldLongCodeblocks, longCodeBlockLines } = settings.pluginSettings.semiFold;

  const contentLineCount = mode === "editor" ? lineCount - 2 : lineCount;
  const visibleContentLineCount = getVisibleLineCount(parameters, contentLineCount);

  const canSemiFold = enableSemiFold && visibleContentLineCount >= visibleLines + fadeOutLineCount;
  const autoFold = isSpecificHeader && !parameters.unfold && enableSemiFold && autoFoldLongCodeblocks && visibleContentLineCount >= longCodeBlockLines;

  let doInverseFold = false;
  if (inverseFold && !parameters.unfold) {
    if (enableSemiFold && ignoreShortBlocksOnInverseFold) {
      // ignoreShortBlocksOnInverseFold is true so only fold blocks which meet the criteria for semi-folding
      doInverseFold = canSemiFold;
    } else {
      // ignoreShortBlocksOnInverseFold is false ==> apply inverse fold
      doInverseFold = true;
    }
  }

  const foldByDefault = parameters.fold || doInverseFold || autoFold;

  return { foldByDefault: foldByDefault, useSemiFold: enableSemiFold };
}// determineDefaultFoldState

// ignore folds where a block doesn't display a header anymore ==> it couldn't be unfolded
export function getUsableFoldState(savedState: FoldingState | undefined, isSpecificHeader: boolean): FoldingState | undefined {
  return isSpecificHeader || savedState === FoldingState.Unfolded ? savedState : undefined;
}// getUsableFoldState

export function isFoldDisabled(parameters: CBCParameters, settings: CodeblockCustomizerSettings): boolean {
  if (!settings.pluginSettings.header.disableFoldUnlessSpecified) {
    return false;
  }
  
  return settings.pluginSettings.codeblock.folding.inverseFold ? !parameters.unfold : !parameters.fold;
}// isFoldDisabled

export function filterOccurrences(allMatches: { from: number, to: number }[], occurrencesFilter?: number[]): { from: number, to: number }[] {
  if (!occurrencesFilter || occurrencesFilter.length === 0) {
    return allMatches;
  }

  const totalMatches = allMatches.length;
  const filteredMatches: { from: number, to: number }[] = [];
  const selectedIndices = new Set<number>();

  for (const occurrence of occurrencesFilter) {
    let index: number;
    if (occurrence > 0) {
      // positive index => from start
      index = occurrence - 1;
    } else if (occurrence < 0) {
      // negative index => from end
      index = totalMatches + occurrence;
    } else {
      // 0 is invalid => skip
      continue;
    }

    if (index >= 0 && index < totalMatches && !selectedIndices.has(index)) {
      selectedIndices.add(index);
    }
  }

  // return matches in their original order
  const sortedIndices = Array.from(selectedIndices).sort((a, b) => a - b);

  for (const index of sortedIndices) {
    filteredMatches.push(allMatches[index]);
  }

  return filteredMatches;
}// filterOccurrences

export function getLanguageIcon(DisplayName: string) {
  if (!DisplayName)
    return "";

  if (Object.prototype.hasOwnProperty.call(Icons, DisplayName)) {
    return Icons[DisplayName];
  }

  return null;
}// getLanguageIcon

export const BLOBS: Record<string, string> = {};
export async function loadIcons(plugin: CodeBlockCustomizerPlugin) {
  for (const [key, value] of Object.entries(Icons)) {
    BLOBS[key.replace(/\s/g, "_")] = svgToDataUri(buildSvg(value));
  }
  await loadCustomIcons(plugin);
}// loadIcons

interface LanguageConfig {
  codeblockLanguages: string[];
  displayName: string;
  svgFile?: string;
  format?: string;
}

export interface customLanguageConfig {
  languages: LanguageConfig[];
}

async function loadCustomIcons(plugin: CodeBlockCustomizerPlugin) {
  const svgJsonExists = await plugin.app.vault.adapter.exists(plugin.app.vault.configDir + SVG_FILE_PATH);
  if (!svgJsonExists)
    return;

  const svgJsonContent = await plugin.app.vault.adapter.read(plugin.app.vault.configDir + SVG_FILE_PATH);
  if (!svgJsonContent)
    return;

  let languageConfig: customLanguageConfig;
  try {
    languageConfig = JSON.parse(svgJsonContent) as customLanguageConfig;
  } catch (error) {
    console.error("Invalid JSON content in the SVG configuration file:", error);
    return;
  }
  plugin.customLanguageConfig = languageConfig;

  for (const lang of languageConfig.languages) {
    if (lang.svgFile) {
      const svgFilePath = plugin.app.vault.configDir + SVG_FOLDER_PATH + lang.svgFile;
      const svgFileExists = await plugin.app.vault.adapter.exists(svgFilePath);
      if (svgFileExists) {
        const svgContent = await plugin.app.vault.adapter.read(svgFilePath);
        Icons[lang.displayName] = svgContent;
        BLOBS[lang.displayName.replace(/\s/g, "_")] = svgToDataUri(buildSvg(svgContent));
      }
    }
    for (const language of lang.codeblockLanguages) {
      manualLang[language] = lang.displayName;
    }
  }

}// loadCustomIcons

export function loadSyntaxHighlightForCustomLanguages(plugin: CodeBlockCustomizerPlugin, unload = false) {
  const customLanguageConfig = plugin.customLanguageConfig;
  if (!customLanguageConfig)
    return;

  for (const lang of customLanguageConfig.languages) {
    if (lang.format && lang.format.length > 0) {
      for (const language of lang.codeblockLanguages) {
        registerEditorSyntaxHighlightingForLanguage(language, lang.format, unload);
      }
    }
  }
}// loadSyntaxHighlightForCustomLanguages

const CUSTOM_PRISM_LANGUAGES_FILE = "customPrismLanguages.json";
let registeredCustomPrismLanguages: string[] = [];
let customPrismLanguageNames: Set<string> = new Set();
let customPrismDefinitions: Record<string, unknown> | null = null;

export interface PrismToken {
  type: string;
  content: string | PrismToken | Array<string | PrismToken>;
  alias?: string | string[];
}

export interface PrismInstance {
  languages: Record<string, unknown>;
  highlight: (text: string, grammar: unknown, language: string) => string;
  tokenize: (text: string, grammar: unknown) => Array<string | PrismToken>;
  hooks: { run: (name: string, env: object) => void };
}

// returns the same tokens as highlight() uses. tokenize() alone skips the hooks, which languages embedded in HTML need (PHP, Handlebars, Django, EJS, ...)
export function tokenizeWithHooks(prism: PrismInstance, code: string, grammar: unknown, language: string): Array<string | PrismToken> {
  const env: { code: string; grammar: unknown; language: string; tokens: Array<string | PrismToken> } = { code, grammar, language, tokens: [] };
  prism.hooks.run('before-tokenize', env);
  env.tokens = prism.tokenize(env.code, env.grammar);
  prism.hooks.run('after-tokenize', env);
  return env.tokens;
}// tokenizeWithHooks

export async function getPrism(): Promise<PrismInstance> {
  return (await loadPrism()) as PrismInstance;
}// getPrism

// replacement for "element.innerHTML = html"
export function parseTrustedHtmlBatch(htmls: string[]): DocumentFragment[] {
  const wrapped = htmls.map(html => `<template>${html}</template>`).join('');
  const body = new DOMParser().parseFromString(`<!DOCTYPE html><body>${wrapped}`, 'text/html').body;
  return Array.from(body.children, template => (template as HTMLTemplateElement).content);
}// parseTrustedHtmlBatch

export function parseTrustedHtml(html: string): DocumentFragment {
  return parseTrustedHtmlBatch([html])[0];
}// parseTrustedHtml

export function setTrustedHtml(targetEl: HTMLElement, html: string): void {
  targetEl.replaceChildren(parseTrustedHtml(html));
}// setTrustedHtml

function convertRegexStrings(value: unknown): unknown {
  if (typeof value === "string") {
    const regexMatch = value.match(/^\/(.+)\/([gimsuy]*)$/);
    if (regexMatch) {
      try {
        return new RegExp(regexMatch[1], regexMatch[2]);
      } catch (e) {
        new Notice(`Invalid regex "${value}" in ${CUSTOM_PRISM_LANGUAGES_FILE}: ${String(e)}`);
        return value;
      }
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(convertRegexStrings);
  }

  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = convertRegexStrings(val);
    }
    return result;
  }

  return value;
}// convertRegexStrings

export async function parseCustomPrismLanguages(plugin: CodeBlockCustomizerPlugin): Promise<void> {
  const path = `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}/${CUSTOM_PRISM_LANGUAGES_FILE}`;
  const fileExists = await plugin.app.vault.adapter.exists(path);
  if (!fileExists) {
    return;
  }

  let jsonContent: string;
  try {
    jsonContent = await plugin.app.vault.adapter.read(path);
  } catch (e) {
    new Notice(`Failed to read ${CUSTOM_PRISM_LANGUAGES_FILE}: ${String(e)}`);
    return;
  }

  let definitions: Record<string, unknown>;
  try {
    definitions = JSON.parse(jsonContent) as Record<string, unknown>;
  } catch (e) {
    new Notice(`Invalid JSON in ${CUSTOM_PRISM_LANGUAGES_FILE}: ${String(e)}`);
    return;
  }

  const converted: Record<string, unknown> = {};
  for (const [name, definition] of Object.entries(definitions)) {
    try {
      converted[name] = convertRegexStrings(definition);
    } catch (e) {
      new Notice(`Failed to parse language "${name}": ${String(e)}`);
    }
  }

  customPrismDefinitions = converted;
  customPrismLanguageNames = new Set(Object.keys(converted));
}// parseCustomPrismLanguages

export function loadCustomPrismLanguages(prism: PrismInstance): void {
  if (!customPrismDefinitions) {
    return;
  }

  for (const [name, definition] of Object.entries(customPrismDefinitions)) {
    try {
      prism.languages[name] = definition;
      registeredCustomPrismLanguages.push(name);
    } catch (e) {
      new Notice(`Failed to register language "${name}": ${String(e)}`);
    }
  }

  customPrismDefinitions = null;
}// loadCustomPrismLanguages

export function unloadCustomPrismLanguages() {
  const prism = (window as Window & { Prism?: PrismInstance }).Prism;
  if (prism) {
    for (const name of registeredCustomPrismLanguages) {
      delete prism.languages[name];
    }
  }

  registeredCustomPrismLanguages = [];
  customPrismLanguageNames.clear();
}// unloadCustomPrismLanguages

export function isCustomPrismLanguage(language: string): boolean {
  return customPrismLanguageNames.has(language);
}// isCustomPrismLanguage

export function getLanguageConfig(codeblockLanguage: string, plugin: CodeBlockCustomizerPlugin): LanguageConfig | undefined {
  codeblockLanguage = codeblockLanguage.toLowerCase();
  if (!plugin.customLanguageConfig)
    return undefined;

  return plugin.customLanguageConfig.languages.find((langConfig: LanguageConfig) =>
    langConfig.codeblockLanguages.includes(codeblockLanguage)
  );
}// getLanguageConfig

interface CM5Stream { start: number; pos: number; eol(): boolean; current(): string; }
interface CM5Mode { name?: string; startState?: () => unknown; token(stream: CM5Stream, state: unknown): string | null; }
interface CM5 {
  defaults: object;
  getMode(config: object, spec: string | undefined): CM5Mode;
  findModeByName(name: string): { mime?: string } | undefined;
  defineMode(name: string, factory: (config: object) => CM5Mode): void;
  StringStream: new (text: string) => CM5Stream;
}

export function getCM5(): CM5 {
  return (window as unknown as { CodeMirror: CM5 }).CodeMirror;
}// getCM5

function registerEditorSyntaxHighlightingForLanguage(codeblockLanguage: string, requiredSyntax: string, unload: boolean): void {
  if (!codeblockLanguage || codeblockLanguage.length === 0)
    return;

  if (!unload && (!requiredSyntax || requiredSyntax.length === 0))
    return;

  const cm5 = getCM5();
  cm5.defineMode(codeblockLanguage, config =>
    cm5.getMode(config, unload ? "null" : requiredSyntax)
  );
}// registerEditorSyntaxHighlightingForLanguage

const langNameToCodeMirrorMode: { [key: string]: string } = {
  bash: "shell",
  c: "clike",
  cpp: "clike",
  cs: "clike",
  csharp: "clike",
  fsharp: "mllike",
  hs: "haskell",
  java: "clike",
  kotlin: "clike",
  latex: "stex",
  nb: "mathematica",
  ocaml: "mllike",
  php: "php",
  py: "python",
  scala: "clike",
  swift: "clike",
  tex: "stex",
  wl: "mathematica",
  wolfram: "mathematica"
};

export function getExecuteCodeLanguages(additionalLanguages: string): string[] {
  const additional = additionalLanguages.split(/[\s,;]+/).map(lang => lang.toLowerCase().replace(/^run-/, '')).filter(lang => lang.length > 0);
  return [...new Set([...EXECUTE_CODE_SUPPORTED_LANGUAGES, ...additional])];
}// getExecuteCodeLanguages

export function registerExecuteCodeSyntaxHighlighting(languages: string[]) {
  for (const lang of languages) {
    const mode = langNameToCodeMirrorMode[lang] || lang;
    registerEditorSyntaxHighlightingForLanguage(`run-${lang}`, mode, false);
  }
}// registerExecuteCodeSyntaxHighlighting

export function unregisterExecuteCodeSyntaxHighlighting(languages: string[]) {
  for (const lang of languages) {
    registerEditorSyntaxHighlightingForLanguage(`run-${lang}`, lang, true);
  }
}// unregisterExecuteCodeSyntaxHighlighting

// Functions for displaying header BEGIN
export function createContainer(specific: boolean, languageName: string, hasLangBorderColor: boolean, codeblockLanguageSpecificClass: string, cls?: string) {
  const lang = languageName.length > 0 ? languageName.toLowerCase() : "nolang"
  const container = createDiv({ cls: cls ? cls : `codeblock-customizer-header-container${specific ? '-specific' : ''}` });
  container.classList.add(`codeblock-customizer-language-${lang.toLowerCase()}`);

  if (codeblockLanguageSpecificClass)
    container.classList.add(codeblockLanguageSpecificClass);

  if (hasLangBorderColor)
    container.classList.add(`hasLangBorderColor`);

  return container;
}// createContainer

export function createCodeblockLang(lang: string, langClass?: string, tabName?: string) {
  let textToDisplay: string;

  if (tabName !== undefined) {
    textToDisplay = tabName;
  } else {
    textToDisplay = getDisplayLanguageName(lang);
  }
  const codeblockLang = createDiv({ cls: langClass ?? `codeblock-customizer-header-language-tag`, text: textToDisplay || "" });

  return codeblockLang;
}// createCodeblockLang

export function createCodeblockIcon(displayLang: string, cls?: string) {
  const div = createDiv({ cls: `codeblock-customizer-icon-container` });
  const img = createEl("img");
  img.classList.add(cls ? cls : "codeblock-customizer-icon");
  img.width = 28; //32
  img.src = BLOBS[displayLang.replace(/\s/g, "_")];

  div.appendChild(img);

  return div;
}// createCodeblockIcon

export function getCollapseIcons(style: CollapseIconStyle) {
  switch (style) {
    case CollapseIconStyle.Arrows:
      return { collapsed: "chevron-right", uncollapsed: "chevron-down" };
    case CollapseIconStyle.PlusMinus:
      return { collapsed: "plus", uncollapsed: "minus" };
    case CollapseIconStyle.CirclePlusMinus:
      return { collapsed: "plus-circle", uncollapsed: "minus-circle" };
    case CollapseIconStyle.SquarePlusMinus:
      return { collapsed: "plus-square", uncollapsed: "minus-square" };
    case CollapseIconStyle.Chevrons:
    default:
      return { collapsed: "chevrons-down-up", uncollapsed: "chevrons-up-down" };
  }
}// getCollapseIcons

export function createCodeblockCollapse(defaultFold: boolean, style: CollapseIconStyle = CollapseIconStyle.Chevrons) {
  const collapse = createDiv({ cls: `codeblock-customizer-header-collapse` });

  const icons = getCollapseIcons(style);
  if (defaultFold)
    setIcon(collapse, icons.collapsed);
  else
    setIcon(collapse, icons.uncollapsed);

  return collapse;
}// createCodeblockLang

export function createFileName(text: string, enableLinks: boolean, sourcePath: string, plugin: CodeBlockCustomizerPlugin, owner: Component) {
  const fileName = createDiv({ cls: "codeblock-customizer-header-text" });

  if (enableLinks) {
    const component = new Component();
    component.load();
    owner.addChild(component);
    void MarkdownRenderer.render(plugin.app, text, fileName, sourcePath, component);
  }
  else {
    fileName.innerText = text;
  }

  return fileName;
}// createFileName

export function createUncollapseCodeButton() {
  const uncollapseCodeButton = createSpan({ cls: `codeblock-customizer-uncollapse-code` });
  uncollapseCodeButton.setAttribute("aria-label", "Uncollapse code block");
  setIcon(uncollapseCodeButton, "chevron-down");

  return uncollapseCodeButton;
}// createUncollapseCodeButton

export function getBorderColorByLanguage(languageName: string, languageBorderColors: Record<string, string>): string {
  const lang = languageName.length > 0 ? languageName : "nolang"
  const lowercaseLanguageName = lang.toLowerCase();

  for (const key in languageBorderColors) {
    if (key.toLowerCase() === lowercaseLanguageName) {
      return languageBorderColors[key];
    }
  }

  return "";
}// getBorderColorByLanguage

// Functions for displaying header END
interface StylesDict {
  [key: string]: string;
}

const stylesDict: StylesDict = {
  "codeblock.activeLineColor": 'codeblock-active-line-color',
  "editorActiveLineColor": 'editor-active-line-color',
  "codeblock.backgroundColor": 'codeblock-background-color',
  "codeblock.highlightColor.backgroundColor": 'codeblock-highlight-color',
  "codeblock.bracketHighlightColorMatch": 'codeblock-bracket-highlight-color-match',
  "codeblock.bracketHighlightColorNoMatch": 'codeblock-bracket-highlight-color-nomatch',
  "codeblock.bracketHighlightBackgroundColorMatch": 'codeblock-bracket-highlight-background-color-match',
  "codeblock.bracketHighlightBackgroundColorNoMatch": 'codeblock-bracket-highlight-background-color-nomatch',
  "codeblock.selectionMatchHighlightColor": 'codeblock-selectionmatch-highlight-color',
  "header.backgroundColor": 'header-background-color',
  "header.textColor": 'header-text-color',
  "header.lineColor": 'header-line-color',
  "gutter.textColor": 'gutter-text-color',
  "gutter.backgroundColor": 'gutter-background-color',
  "header.codeBlockLangTextColor": 'header-language-tag-text-color',
  "header.codeBlockLangBackgroundColor": 'header-language-tag-background-color',
  "gutter.activeLineNrColor": 'gutter-active-linenr-color',
  "inlineCode.backgroundColor": 'inline-code-background-color',
  "inlineCode.textColor": 'inline-code-text-color',
  "groupedCodeBlocks.activeTabBackgroundColor": 'groupedcodeblock-active-tab-color',
  "groupedCodeBlocks.activeTabTextColor": 'groupedcodeblock-active-tab-text-color',
  "groupedCodeBlocks.hoverTabBackgroundColor": 'groupedcodeblock-hover-tab-background-color',
  "groupedCodeBlocks.hoverTabTextColor": 'groupedcodeblock-hover-tab-text-color',
  "groupedCodeBlocks.headerLineColor": 'groupedcodeblock-header-line-color',
  "annotations.colors.note": "annotations-note-color",
  "annotations.colors.warn": "annotations-warn-color",
  "annotations.colors.error": "annotations-error-color",
  "annotations.colors.todo": "annotations-todo-color",
  "annotations.colors.question": "annotations-question-color",
  "annotations.colors.see": "annotations-see-color",
  "frontmatter.colors.atom": 'frontmatter-atom-color',
  "frontmatter.colors.meta": 'frontmatter-meta-color',
  "frontmatter.colors.string": 'frontmatter-string-color',
  "frontmatter.colors.keyword": 'frontmatter-keyword-color',
  "frontmatter.colors.number": 'frontmatter-number-color',
  "frontmatter.colors.comment": 'frontmatter-comment-color',
  "frontmatter.colors.unclassed": 'frontmatter-unclassed-color',
}// stylesDict

// static rules that must beat a theme's !important
const IMPORTANT_RULES = `
  pre.codeblock-customizer-pre .codeblock-customizer-execute-code-output {
    padding-top: 0 !important;
  }
  pre.codeblock-customizer-pre .codeblock-customizer-execute-code-output .codeblock-customizer-output .codeblock-customizer-line-text {
    color: var(--text-muted) !important;
  }
  pre.codeblock-customizer-pre .codeblock-customizer-output .codeblock-customizer-line-text {
    color: var(--text-muted) !important;
  }
  .codeblock-customizer-style-execute-code-output pre.codeblock-customizer-pre .codeblock-customizer-execute-code-output .stderr,
  body:not(.codeblock-customizer-style-execute-code-output) pre.codeblock-customizer-pre .codeblock-customizer-execute-code-output,
  pre.codeblock-customizer-pre button.run-code-button + code.language-output {
    padding-left: var(--line-number-gutter-padding) !important;
  }
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-collapsed .codeblock-customizer-execute-code-output,
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-collapsed .codeblock-customizer-execute-code-clear-button,
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-collapsed .codeblock-customizer-execute-code-button,
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-semi-collapsed .codeblock-customizer-execute-code-output,
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-semi-collapsed .codeblock-customizer-execute-code-clear-button,
  pre.codeblock-customizer-pre.codeblock-customizer-codeblock-semi-collapsed .codeblock-customizer-execute-code-button {
    display: none !important;
  }
  .markdown-rendered pre.codeblock-customizer-pre.displayedInGroup {
    border-top-left-radius: 0 !important;
    border-top-right-radius: 0 !important;
  }
  .codeblock-customizer-pre.codeblock-customizer-codeblock-collapsed code {
    display: none !important;
  }
  .codeblock-customizer.codeblock-customizer-style-codeblock-border-left .markdown-source-view .HyperMD-codeblock[class*="codeblock-customizer-line"][class*="codeblock-customizer-language-"].hasLangBorderColor {
    border-left: 5px solid var(--codeblock-bordercolor) !important;
  }
  .codeblock-customizer.codeblock-customizer-style-codeblock-border-right .markdown-source-view .HyperMD-codeblock[class*="codeblock-customizer-line"][class*="codeblock-customizer-language-"].hasLangBorderColor {
    border-right: 5px solid var(--codeblock-bordercolor) !important;
  }
  .markdown-rendered pre.codeblock-customizer-pre code {
    padding: var(--code-padding) 0 var(--code-padding) 0 !important;
    background: none !important;
  }
  .codeblock-customizer-use-semifold .markdown-rendered .codeblock-customizer-codeblock-semi-collapsed > code:not(#cbc-override) {
    padding-bottom: 0 !important;
  }
  /* completely disable original copy code button in reading mode */
  .markdown-rendered .codeblock-customizer-pre .copy-code-button {
    display: none !important;
  }
  .is-readable-line-width .cm-editor.codeblock-customizer-has-expand .cm-content > *:not(.codeblock-customizer-expand) {
    max-width: var(--file-line-width) !important;
    margin-inline: auto !important;
  }
  .codeblock-customizer-header-collapse-command .codeblock-customizer-header-container + .codeblock-customizer-pre {
    border-top-left-radius: 0 !important;
    border-top-right-radius: 0 !important;
  }
  body.codeblock-customizer .markdown-source-view :not(pre.codeblock-customizer-pre) > .codeblock-customizer-header-container-specific + [class*="codeblock-customizer-line"].HyperMD-codeblock-begin,
  .codeblock-customizer-header-collapse-command .markdown-source-view .codeblock-customizer-header-container + .HyperMD-codeblock-begin:not(#cbc-override) {
    border-top: none !important;
    border-top-left-radius: 0 !important;
    border-top-right-radius: 0 !important;
  }
  .markdown-rendered .codeblock-customizer-pre > code {
    white-space: var(--wrap-code) !important;
  }
  .codeblock-customizer pre.codeblock-customizer-pre {
    padding: 0 !important;
    border-radius: var(--border-radius) !important;
  }
  .markdown-rendered .codeblock-customizer-pre.displayedInGroup {
    margin-top: 0 !important;
  }
  .markdown-rendered pre.codeblock-customizer-pre.is-output {
    margin-top: 0 !important;
  }
  .codeblock-customizer-pre-parent.is-before-output > pre {
    margin-bottom: 0 !important;
  }
  .codeblock-customizer:not(.codeblock-customizer-show-line-numbers) .markdown-source-view [class*="codeblock-customizer-line"].codeblock-customizer-nowrap {
    padding-left: var(--line-number-gutter-padding) !important;
  }
  .codeblock-customizer:not(.codeblock-customizer-show-line-numbers) .markdown-source-view [class*="codeblock-customizer-line"].codeblock-customizer-nowrap.has-linenr {
    padding-left: 0 !important;
  }
  .codeblock-customizer.codeblock-customizer-show-inline-code-icons :is(.markdown-rendered, .markdown-source-view) code.codeblock-customizer-inline-code.has-inline-icon {
    padding-left: 0 !important;
  }
  .cm-s-obsidian div.cm-line.HyperMD-header span.codeblock-customizer-inline-code-icon-container.cm-inline-code {
    font-size: inherit !important;
  }
  .codeblock-customizer :is(.markdown-rendered, .markdown-source-view) :not(pre) > code.codeblock-customizer-inline-code {
    padding: var(--inline-code-padding-vertical) var(--inline-code-padding-horizontal) !important;
    border-radius: var(--border-radius) !important;
    margin: 0 !important;
  }
  .markdown-reading-view pre:not([class^="language-"]) {
    padding: unset !important;
    overflow-x: auto !important;
  }
  .markdown-embed .markdown-preview-view .markdown-preview-section.has-folded-codeblock {
    min-height: unset !important;
  }
  .codeblock-customizer-active-line-highlight .cm-active,
  .codeblock-customizer-active-line-highlight-editor .cm-active {
    background-color: var(--codeblock-customizer-editor-active-line-color) !important;
  }
  .codeblock-customizer-active-line-highlight .markdown-source-view [class*="codeblock-customizer-line"].cm-active:not(#cbc-override),
  .codeblock-customizer-active-line-highlight-codeblock .markdown-source-view [class*="codeblock-customizer-line"].cm-active:not(#cbc-override) {
    background-color: var(--codeblock-active-line-color, var(--codeblock-customizer-codeblock-active-line-color)) !important;
  }
  .markdown-source-view [class*="codeblock-customizer-line"].cbc-prism .codeblock-customizer-bracket-highlight-match [class*="token"],
  .markdown-source-view [class*="codeblock-customizer-line"].cbc-prism .codeblock-customizer-bracket-highlight-nomatch [class*="token"] {
    color: inherit !important;
  }
  body.codeblock-customizer-disable-editor-syntax-highlight .markdown-source-view .cm-line [class*="cm-"],
  body.codeblock-customizer-disable-editor-syntax-highlight .markdown-source-view .cm-line span.token {
    color: inherit !important;
  }
  .markdown-source-view .cbc-prism [class*="cm-"] {
    color: inherit !important;
  }
  .markdown-source-view .cbc-prism-inline [class*="cm-"] {
    color: inherit !important;
  }
`;

export function updateSettingStyles(settings: CodeblockCustomizerSettings, app: App) {
  const currentMode = getCurrentMode();
  const forceCurrentColorUse = settings.pluginSettings.printing.forceCurrentColorUse;
  const resolveForPdf = forceCurrentColorUse && currentMode === 'dark';
  const pdfColors = resolveForPdf ? resolveCssVariables(settings.SelectedTheme.colors.dark) : null;
  const modeColors = (mode: 'light' | 'dark') => (mode === 'light' && pdfColors) || settings.SelectedTheme.colors[forceCurrentColorUse ? currentMode : mode];
  const darkValues = (names: string[]) => names.map(name => { const value = cssVariableValue(name); return value ? `${name}: ${value};` : ''; }).join(' ');
  const pdfCodeColors = resolveForPdf ? `body.theme-light .print { ${darkValues(OBSIDIAN_CODE_COLOR_VARIABLES)} } body.theme-light .print .codeblock-customizer-pre-parent { ${darkValues(OBSIDIAN_UI_COLOR_VARIABLES)} }` : '';

  const getHighlightTextStyleProperties = (style: HighlightStyle): string => {
    const textDecorations: string[] = [];
    if (style.underline) {
      textDecorations.push('underline');
    }
    if (style.strikethrough) {
      textDecorations.push('line-through');
    }

    return [
      style.bold ? `font-weight: bold` : '',
      style.italic ? `font-style: italic` : '',
      style.fontFamily ? `font-family: ${style.fontFamily}` : '',
      style.useTextColor ? `color: ${style.textColor || '#000000'}` : '',
      textDecorations.length ? `text-decoration: ${textDecorations.join(' ')}` : '',
    ].filter(Boolean).map(prop => `${prop} !important`).join('; ');
  };

  // highlight of the whole inline code (e.g. `{cpp hl}code` or `{cpp imp}code`)
  const buildInlineCodeHighlightRules = (body: string, bgClass: string, backgroundValue: string | null, textStyleProperties: string): string => {
    let css = '';

    if (backgroundValue) {
      const backgroundSelectors = [
        `${body} .${bgClass}`,
        `${body}.codeblock-customizer.codeblock-customizer-style-inline-code .cm-s-obsidian span.cm-inline-code.${bgClass}`,
        `${body}.codeblock-customizer.codeblock-customizer-style-inline-code .cm-s-obsidian span.cm-inline-code:has(.${bgClass})`,
        `${body}.codeblock-customizer .cm-s-obsidian span.cm-inline-code.${bgClass}`,
        `${body}.codeblock-customizer .cm-s-obsidian span.cm-inline-code:has(.${bgClass})`,
      ].join(', ');
      css += ` ${backgroundSelectors} { background-color: ${backgroundValue} !important; }`;
    }

    if (textStyleProperties) {
      const tokenSelectors = [
        `${body} .${bgClass}`,
        `${body} .markdown-source-view .${bgClass} [class^="cm-"]`,
        `${body} .markdown-source-view .${bgClass} [class*="token"]`,
        `${body} .markdown-rendered .${bgClass} .codeblock-customizer-inline-code-content`,
        `${body} .markdown-rendered .${bgClass} [class*="token"]`,
        `${body} .print .${bgClass} .codeblock-customizer-inline-code-content`,
        `${body} .print .${bgClass} [class*="token"]`,
      ].join(', ');
      css += ` ${tokenSelectors} { ${textStyleProperties}; }`;
    }

    return css;
  };

  // highlighted lines in code blocks (hl:2) and highlighted text in code blocks and inline code (hlt:word)
  const buildLineAndTextHighlightRules = (body: string, lineClass: string, textClass: string, lineBackgroundColor: string, textSpanBackgroundColor: string, style: HighlightStyle): string => {
    const textStyleProperties = getHighlightTextStyleProperties(style);

    // line wrapper background
    let css = `${body} .${lineClass} { ${lineBackgroundColor}; }`;

    if (textStyleProperties) {
      const tokenSelectors = [
        `${body} .markdown-source-view .${lineClass} [class^="cm-"]`,
        `${body} .markdown-source-view .${lineClass} [class*="token"]`,
        `${body} .markdown-reading-view .${lineClass} .codeblock-customizer-indentation-guide`,
        `${body} .markdown-reading-view .${lineClass} .codeblock-customizer-line-text`,
        `${body} .markdown-reading-view .${lineClass} [class*="token"]`,
        `${body} .print .${lineClass} .codeblock-customizer-indentation-guide`,
        `${body} .print .${lineClass} .codeblock-customizer-line-text`,
        `${body} .print .${lineClass} [class*="token"]`,
      ].join(', ');
      css += ` ${tokenSelectors} { ${textStyleProperties}; }`;
    }

    let textSpanProperties = textStyleProperties ? `${textSpanBackgroundColor}; ${textStyleProperties}` : textSpanBackgroundColor;
    // subscript only for highlighted text, relative positioning does not change the line height
    if (style.subscript) {
      textSpanProperties += `; font-size: 0.8em !important; position: relative !important; top: 0.1em !important`;
    }
    css += ` ${body} .${textClass} { ${textSpanProperties}; }`;

    return css;
  };

  // highlight and language-specific rules of one mode
  const buildModeStyling = (mode: 'light' | 'dark'): string => {
    const colors = modeColors(mode);
    const body = `:where(body.theme-${mode})`;

    const codeblockBackgroundColor = colors.codeblock.backgroundColor;
    const codeblockBackgroundValue = codeblockBackgroundColor.startsWith('--') ? cssVar(codeblockBackgroundColor) : codeblockBackgroundColor;
    const codeblockBackgroundFallback = `var(--codeblock-background-color, var(--codeblock-customizer-codeblock-background-color, ${codeblockBackgroundValue}))`;

    let altHighlightStyling = '';
    for (const [colorName, style] of Object.entries(colors.codeblock.alternateHighlightColors || {})) {
      const cssColorName = colorName.replace(/\s+/g, '-').toLowerCase();
      const cssVariableName = `--codeblock-customizer-highlight-${cssColorName}-color`;
      const backgroundValue = style.backgroundColor.startsWith('--') ? `var(${cssVariableName})` : `var(${cssVariableName}, ${style.backgroundColor})`;
      const lineBackgroundColor = style.useBackgroundColor ? `background-color: ${backgroundValue} !important` : `background-color: ${codeblockBackgroundFallback} !important`;
      const textSpanBackgroundColor = style.useBackgroundColor ? `background-color: ${backgroundValue} !important` : `background-color: transparent !important`;

      altHighlightStyling += buildLineAndTextHighlightRules(
        body,
        `codeblock-customizer-line-highlighted-${cssColorName}`,
        `codeblock-customizer-highlighted-text-${cssColorName}`,
        lineBackgroundColor,
        textSpanBackgroundColor,
        style
      );
      altHighlightStyling += buildInlineCodeHighlightRules(
        body,
        `codeblock-customizer-inline-code-highlighted-${cssColorName}`,
        style.useBackgroundColor ? backgroundValue : null,
        getHighlightTextStyleProperties(style)
      );
    }

    const mainHighlightStyle = colors.codeblock.highlightColor;
    const mainBackgroundValue = 'var(--codeblock-customizer-codeblock-highlight-color)';
    const mainLineBackgroundColor = mainHighlightStyle.useBackgroundColor ? `background-color: ${mainBackgroundValue} !important` : `background-color: ${codeblockBackgroundFallback} !important`;
    const mainTextSpanBackgroundColor = mainHighlightStyle.useBackgroundColor ? `background-color: ${mainBackgroundValue} !important` : `background-color: transparent !important`;

    let mainHighlightExtraRules = buildLineAndTextHighlightRules(
      body,
      'codeblock-customizer-line-highlighted',
      'codeblock-customizer-highlighted-text',
      mainLineBackgroundColor,
      mainTextSpanBackgroundColor,
      mainHighlightStyle
    );
    mainHighlightExtraRules += buildInlineCodeHighlightRules(
      body,
      'codeblock-customizer-inline-code-highlighted',
      mainHighlightStyle.useBackgroundColor ? mainBackgroundValue : null,
      getHighlightTextStyleProperties(mainHighlightStyle)
    );

    return mainHighlightExtraRules + altHighlightStyling + buildLanguageSpecificStyling(colors, body);
  };

  const buildLanguageSpecificStyling = (colors: Colors, body: string): string => Object.entries(colors.languageSpecificColors || {}).reduce((styling, [language, attributes]) => {
    const languageStyling = Object.entries(attributes || {}).reduce((languageStyling, [attribute, hexValue]) => {
      const attributeName = attribute.toLowerCase().replace(/\./g, '-');

      const mappedAttributeName = stylesDict[attribute] || attributeName;
      const languageClass = `codeblock-customizer-languageSpecific-${language.toLowerCase()}`;
      let selector = `${body} .${languageClass}`;
      let style = `${mappedAttributeName}: ${hexValue}`;
      if (mappedAttributeName === "codeblock-textcolor") {
        selector += `,
            ${body} .markdown-source-view .${languageClass} [class^="cm-"],
            ${body} .markdown-reading-view .${languageClass} .codeblock-customizer-line-text,
            ${body} .markdown-reading-view .${languageClass} .token,
            ${body} .print .${languageClass} .codeblock-customizer-line-text,
            ${body} .print .${languageClass} .token`;
        style = `color: ${hexValue} !important`;
      }
      if (mappedAttributeName === "codeblock-bracket-highlight-color-match" || mappedAttributeName === "codeblock-bracket-highlight-background-color-match") {
        selector += ` .codeblock-customizer-bracket-highlight-match`;
      }
      if (mappedAttributeName === "codeblock-bracket-highlight-color-nomatch" || mappedAttributeName === "codeblock-bracket-highlight-background-color-nomatch") {
        selector += ` .codeblock-customizer-bracket-highlight-nomatch`;
      }

      return languageStyling + `
          ${selector} {
            ${mappedAttributeName === "codeblock-textcolor" ? '' : '--'}${style};
          }
        `;
    }, '');

    return styling + languageStyling;
  }, '');

  const groupedHeaderStyles = `
    .codeblock-customizer-header-group-container,
    .codeblock-customizer-header-container-specific:has(.codeblock-customizer-header-group-tabs) {
      --codeblock-customizer-header-line-color: var(--codeblock-customizer-groupedcodeblock-header-line-color);
    }
  `;

  const textSettingsStyles = `
    body.codeblock-customizer .codeblock-customizer-header-language-tag,
    body.codeblock-customizer .codeblock-customizer-header-group-tab {
      --codeblock-customizer-language-tag-text-bold: ${settings.pluginSettings.header.codeblockLangBoldText ? 'bold' : 'normal'};
      --codeblock-customizer-language-tag-text-italic: ${settings.pluginSettings.header.codeblockLangItalicText ? 'italic' : 'normal'};
    }
    body.codeblock-customizer .codeblock-customizer-header-text {
      --codeblock-customizer-header-text-bold: ${settings.pluginSettings.header.boldText ? 'bold' : 'normal'};
      --codeblock-customizer-header-text-italic: ${settings.pluginSettings.header.italicText ? 'italic' : 'normal'};
    }
  `;

  const theme = ((app.vault as typeof app.vault & { getConfig: (key: string) => string | undefined }).getConfig("cssTheme")) ?? "";
  let minimalSpecificStyling: string;
  if (theme.toLowerCase() === "minimal") {
    minimalSpecificStyling = `
    .markdown-source-view.is-readable-line-width .indented-line {
      left: calc(var(--list-indent) * calc(var(--level) * 0.5)) !important;
      width: calc(var(--line-width) - calc(var(--list-indent) * var(--level))) !important;
    }
    `;
  } else {
    minimalSpecificStyling = `
    .markdown-source-view.is-readable-line-width .indented-line {
      left: calc(var(--list-indent) * var(--level));
      width: calc(100% - var(--list-indent) * var(--level));
    }
    `;
  }

  const gutterColor = 'var(--gutter-background-color, var(--codeblock-customizer-gutter-background-color))';
  const borderSpecificStyling = theme.toLowerCase() !== "border" ? '' : `
    body.codeblock-customizer-show-line-numbers:not(.codeblock-customizer-gutter-highlight).codeblock-customizer-active-line-highlight .markdown-source-view .HyperMD-codeblock.has-linenr.cm-active:not(#cbc-override),
    body.codeblock-customizer-show-line-numbers:not(.codeblock-customizer-gutter-highlight).codeblock-customizer-active-line-highlight-codeblock .markdown-source-view .HyperMD-codeblock.has-linenr.cm-active:not(#cbc-override),
    body.codeblock-customizer-show-line-numbers:not(.codeblock-customizer-gutter-highlight) .markdown-source-view .HyperMD-codeblock.has-linenr[class*="codeblock-customizer-line-highlighted"]:not(#cbc-override) {
      border-left-color: ${gutterColor};
      background-image: linear-gradient(${gutterColor}, ${gutterColor}), var(--code-background);
      background-origin: padding-box;
      background-position: -100px 0, 0 0;
      background-repeat: no-repeat, repeat;
      background-size: 100px 100%, auto;
    }
  `;
  const promptColorStyles = generatePromptColorStyles(settings, currentMode);

  const annotationColors = settings.SelectedTheme.colors[currentMode].annotations?.colors || {};
  const annotationVars = (mode: 'light' | 'dark') => Object.entries(modeColors(mode).annotations?.colors || {}).map(([type, hexValue]) => {
    const varName = `--codeblock-customizer-annotations-${type}-color`;
    return `${varName}: ${hexValue};`;
  }).join(' ');

  const annotationRules = Object.keys(annotationColors).map(type => {
    const varName = `--codeblock-customizer-annotations-${type}-color`;
    return `
      .codeblock-customizer-annotation-icon-${type},
      .codeblock-customizer-annotation-title-${type} {
        color: var(${varName});
      }
      .codeblock-customizer-tooltip-${type} {
        border-top: 3px solid var(${varName});
      }
    `;
  }).join(' ');

  const defaultAnnotationCommentStyle = `
    .codeblock-customizer-annotation-source-comment {
      display: none;
      user-select: none;
      -webkit-user-select: none;
    }
  `;

  let printRules: string;
  if (settings.pluginSettings.printing.printAnnotationsAsComments) {
    printRules = `
      .print .codeblock-customizer-annotation-icon {
        display: none !important;
      }
      .print .codeblock-customizer-annotation-source-comment {
        display: inline !important;
      }
    `;
  } else {
    printRules = Object.keys(annotationColors).map(type => {
      const varName = `--codeblock-customizer-annotations-${type}-color`;
      return `
        .print .codeblock-customizer-annotation-icon-${type} {
          color: var(${varName}) !important;
          -webkit-print-color-adjust: exact !important;
        }
      `;
    }).join('') + `
      .print .codeblock-customizer-annotation-source-comment {
        display: none !important;
      }
    `;
  }

  const annotationStyling = `
    body.codeblock-customizer.theme-light {
      ${annotationVars('light')}
    }
    body.codeblock-customizer.theme-dark {
      ${annotationVars('dark')}
    }
    ${annotationRules}
    ${defaultAnnotationCommentStyle}
    ${printRules}
  `;

  const syntaxThemeStyles = generateSyntaxThemeStyles(settings);

  let inlineCodeExtraRules = '';
  if (settings.pluginSettings.inlineCode.enableInlineCodeStyling) {
    const inlineCode = settings.SelectedTheme.colors[currentMode].inlineCode;
    const inlineCodeDecorations: string[] = [];

    if (inlineCode.underline) {
      inlineCodeDecorations.push('underline');
    }
    if (inlineCode.strikethrough) {
      inlineCodeDecorations.push('line-through');
    }

    const inlineCodeStyles = [
      inlineCode.bold ? `font-weight: bold` : '',
      inlineCode.italic ? `font-style: italic` : '',
      inlineCode.fontFamily ? `font-family: ${inlineCode.fontFamily}` : '',
      inlineCodeDecorations.length ? `text-decoration: ${inlineCodeDecorations.join(' ')}` : '',
    ].filter(Boolean).map(p => `${p} !important`).join('; ');

    if (inlineCodeStyles) {
      const inlineCodeSelector = `.codeblock-customizer.codeblock-customizer-style-inline-code`;
      inlineCodeExtraRules = `${inlineCodeSelector} .cm-s-obsidian span.cm-inline-code, ${inlineCodeSelector} .markdown-rendered :not(pre)>code.codeblock-customizer-inline-code { ${inlineCodeStyles}; }`;
    }
  }

  const cssText = (IMPORTANT_RULES + formatStyles(modeColors, settings.pluginSettings) + buildModeStyling('light') + buildModeStyling('dark') + groupedHeaderStyles + textSettingsStyles + minimalSpecificStyling + borderSpecificStyling + promptColorStyles + annotationStyling + syntaxThemeStyles + inlineCodeExtraRules + pdfCodeColors).trim().replace(/[\r\n\s]+/g, ' ');

  settingCssText = cssText;
  for (const doc of getTargetDocuments(app)) {
    adoptSettingStyles(doc);
  }

  updateSettingClasses(settings.pluginSettings, app);
}// updateSettingStyles

export function updateSettingClasses(settings: PluginSettings, app?: App) {
  for (const doc of getTargetDocuments(app)) {
    const body = doc.body;
    if (!body) {
      continue;
    }
    applySettingClassesToBody(body, settings);
  }
}// updateSettingClasses

function applySettingClassesToBody(body: HTMLElement, settings: PluginSettings) {
  const { codeblock, header, gutter, inlineCode, semiFold, plugins } = settings;
  const setClass = (name: string, enabled: boolean) => {
    if (enabled) {
      body.classList.add(`codeblock-customizer-${name}`);
    } else {
      body.classList.remove(`codeblock-customizer-${name}`);
    }
  };

  body.classList.add('codeblock-customizer');

  // active line (inside and outside of code blocks with different colors, only outside, or only inside)
  setClass('active-line-highlight', settings.enableEditorActiveLineHighlight && codeblock.enableActiveLineHighlight);
  setClass('active-line-highlight-editor', settings.enableEditorActiveLineHighlight && !codeblock.enableActiveLineHighlight);
  setClass('active-line-highlight-codeblock', !settings.enableEditorActiveLineHighlight && codeblock.enableActiveLineHighlight);

  setClass('show-line-numbers', codeblock.enableLineNumbers);
  setClass('show-langnames-always', header.displayCodeBlockLanguage && header.alwaysDisplayCodeblockLang);
  setClass('show-langnames', header.displayCodeBlockLanguage && !header.alwaysDisplayCodeblockLang);
  setClass('show-langicons-always', header.displayCodeBlockIcon && header.alwaysDisplayCodeblockIcon);
  setClass('show-langicons', header.displayCodeBlockIcon && !header.alwaysDisplayCodeblockIcon);
  setClass('gutter-highlight', gutter.enableHighlight);
  setClass('gutter-active-line', gutter.highlightActiveLineNr);
  setClass('collapseIconNone', header.collapseIconPosition === 'hide');
  setClass('collapseIconMiddle', header.collapseIconPosition === 'middle');
  setClass('collapseIconRight', header.collapseIconPosition === 'right');
  setClass('style-inline-code', inlineCode.enableInlineCodeStyling);
  setClass('show-inline-code-icons', inlineCode.showIcons);
  setClass('style-codeblock-border-left', codeblock.codeBlockBorderStylingPosition === 'left');
  setClass('style-codeblock-border-right', codeblock.codeBlockBorderStylingPosition === 'right');
  setClass('show-indentation-lines', codeblock.showIndentationLines);

  setClass('use-semifold', semiFold.enableSemiFold);
  setClass('semifold-effect-opacity', semiFold.semifoldEffect !== SemiFoldEffect.Blur); // opacity or both
  setClass('semifold-effect-blur', semiFold.semifoldEffect !== SemiFoldEffect.Opacity); // blur or both
  setClass('show-uncollapse-code-button', semiFold.showAdditionalUncollapseButon);

  setClass('show-delete-code-button', codeblock.buttons.enableDeleteCodeButton);
  setClass('show-select-code-button', codeblock.buttons.enableSelectCodeButton);
  setClass('show-wrap-code-button', codeblock.buttons.enableWrapCodeButton);
  setClass('always-show-copy-code-button', codeblock.buttons.alwaysShowCopyCodeButton);
  setClass('show-snapshot-code-button', codeblock.buttons.enableSnapshotButton);
  setClass('show-grouped-add-remove-buttons', settings.groupedCodeBlocks.showAddRemoveButtons);

  setClass('support-execute-code', plugins.executeCode.enabled);
  setClass('style-execute-code-output', plugins.executeCode.styleOutput);

  for (const style of Object.values(LineNumberSeparatorStyle)) {
    const styleClass = style.replace('-', '');
    setClass(`linenumberseparator-${styleClass}`, codeblock.lineNumberSeparatorStyle === style);
    setClass(`hidden-lines-${styleClass}`, codeblock.hiddenLinesStyle === style);
    setClass(`execute-code-separator-${styleClass}`, plugins.executeCode.executeCodeSeparatorStyle === style);
  }

  setClass('style-frontmatter', settings.frontmatter.enableFrontmatterStyling);
  setClass('disable-editor-syntax-highlight', settings.common.disableEditorSyntaxHighlight);
}// applySettingClassesToBody

function formatStyles(colorsOfMode: (mode: 'light' | 'dark') => Colors, settings: PluginSettings) {
  const modeVariables = (mode: 'light' | 'dark'): string => {
    const modeColors = colorsOfMode(mode);
    return Object.keys(stylesDict).reduce((variables, key) => {
      let cssValue = accessSetting(key, modeColors);
      if (cssValue == null) {
        return variables;
      }
      if (cssValue.toString().startsWith("--")) {
        cssValue = cssVar(cssValue);
      }
      return variables + `--codeblock-customizer-${stylesDict[key]}: ${cssValue};`;
    }, addAltHighlightColors(modeColors.codeblock.alternateHighlightColors));
  };

  return `
    body.codeblock-customizer {
      --wrap-code:${settings.codeblock.unwrapcode ? 'pre' : 'pre-wrap'}
    }
    body.codeblock-customizer.theme-light {
      ${modeVariables('light')}
    }
    body.codeblock-customizer.theme-dark {
      ${modeVariables('dark')}
    }
  `;
}// formatStyles

// Obsidian 1.14 replaced --text-highlight-bg with --highlight-background
const CSS_VARIABLE_FALLBACKS: Record<string, string> = { '--text-highlight-bg': '--highlight-background' };

function cssVar(name: string): string {
  const fallback = CSS_VARIABLE_FALLBACKS[name];
  return fallback ? `var(${name}, var(${fallback}))` : `var(${name})`;
}// cssVar

function cssVariableValue(name: string): string {
  const body = getTargetDocuments()[0]?.body ?? activeDocument.body;
  const computedStyle = (body.ownerDocument?.defaultView ?? window).getComputedStyle(body);
  const fallback = CSS_VARIABLE_FALLBACKS[name];
  return computedStyle.getPropertyValue(name).trim() || (fallback ? computedStyle.getPropertyValue(fallback).trim() : '');
}// cssVariableValue

export function getColorOfCssVariable(cssVariable: string) {
  const colorValue = cssVariableValue(cssVariable);
  return colorValue.startsWith("#") ? colorValue : cssColorToHex(colorValue);
}// getColorOfCssVariable

function cssColorToHex(color: string): string {
  const context = createEl('canvas').getContext('2d', { willReadFrequently: true });
  if (!context || !CSS.supports('color', color)) {
    return "";
  }

  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);

  return ('#' + Array.from(context.getImageData(0, 0, 1, 1).data, value => value.toString(16).padStart(2, '0')).join('')).replace(/ff$/, '');
}// cssColorToHex

const OBSIDIAN_CODE_COLOR_VARIABLES = ['--code-background', '--code-border-color', '--code-bracket-background', '--code-comment', '--code-function', '--code-important', '--code-keyword', '--code-normal', '--code-operator', '--code-property', '--code-punctuation', '--code-string', '--code-tag', '--code-value'];
const OBSIDIAN_UI_COLOR_VARIABLES = ['--text-normal', '--text-muted', '--text-faint', '--text-error', '--background-primary', '--background-secondary', '--background-modifier-border', '--interactive-accent', '--color-red'];

function resolveCssVariables<T>(value: T): T {
  if (typeof value === 'string') {
    return (value.startsWith('--') ? cssVariableValue(value) || value : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map(resolveCssVariables) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveCssVariables(item)])) as T;
  }
  return value;
}// resolveCssVariables

function addAltHighlightColors(alternateColors: Record<string, HighlightStyle>) {
  return Object.entries(alternateColors).reduce((result, [colorName, style]) => {
    const cssName = colorName.replace(/\s+/g, '-').toLowerCase();
    const backgroundColor = style.backgroundColor.startsWith('--') ? cssVar(style.backgroundColor) : style.backgroundColor;
    return result + `--codeblock-customizer-highlight-${cssName}-color: ${backgroundColor};`;
  }, '');
}// addAltHighlightColors

function accessSetting(key: string, settings: Colors): string | null {
  const keys = key.split('.');
  let value: Record<string, unknown> | Colors = settings;
  for (const k of keys) {
    if (value && k in value) {
      value = (value as Record<string, unknown>)[k] as Record<string, unknown>;
    } else {
      return null;
    }
  }
  return value as unknown as string | null;
}// accessSetting

export function removeCharFromStart(input: string, charToRemove: string): string {
  let startIndex = 0;
  while (startIndex < input.length && (input[startIndex] === charToRemove || input[startIndex] === ' ')) {
    startIndex++;
  }

  return input.slice(startIndex);
}// removeCharFromStart

export function isSourceMode(state: EditorState): boolean {
  if (!state.field(editorLivePreviewField))
    return true;
  return false;
}// isSourceMode

export async function addTextToClipboard(content: string) {
  try {
    await navigator.clipboard.writeText(content);
    new Notice("Copied to your clipboard");
  } catch (error) {
    console.error(error);
    new Notice("Could not copy to your clipboard");
  }
}// addTextToClipboard

export function getLanguageSpecificColorClass(codeblockLanguage: string, languageSpecificColors: Record<string, Record<string, string>> | null, languageSpecificColor?: Record<string, string>) {
  let codeblockLanguageSpecificClass = "";
  const language = codeblockLanguage.length > 0 ? codeblockLanguage : "nolang";
  const lowerCaseLanguage = language.toLowerCase();

  // Check if languageSpecificColors contains properties
  if (languageSpecificColors) {
    const result = Object.keys(languageSpecificColors).find(key => key.toLowerCase() === lowerCaseLanguage);

    if (result && Object.keys(languageSpecificColors[result]).length > 0) {
      codeblockLanguageSpecificClass = "codeblock-customizer-languageSpecific-" + lowerCaseLanguage;
    }
  }

  // Check if additionalColors contains properties
  if (languageSpecificColor && Object.keys(languageSpecificColor).length > 0) {
    codeblockLanguageSpecificClass += "codeblock-customizer-languageSpecific-" + lowerCaseLanguage;
  }

  return codeblockLanguageSpecificClass;
}// getLanguageSpecificColorClass

export function findAllOccurrences(mainString: string, substring: string): number[] {
  const indices: number[] = [];
  let currentIndex = mainString.indexOf(substring);

  while (currentIndex !== -1) {
    indices.push(currentIndex);
    currentIndex = mainString.indexOf(substring, currentIndex + substring.length);
  }

  return indices;
}// findAllOccurrences

export function dropDeletedColors(theme: ColorTheme, workingCopy: ColorTheme | undefined): void {
  for (const mode of ['light', 'dark'] as const) {
    const colors = theme.colors[mode];
    const working = workingCopy?.colors?.[mode];
    dropDeletedKeys(colors.codeblock.alternateHighlightColors, working?.codeblock?.alternateHighlightColors, 1);
    dropDeletedKeys(colors.languageSpecificColors, working?.languageSpecificColors, 2);
    dropDeletedKeys(colors.prompts?.editedPromptColors, working?.prompts?.editedPromptColors, 2);
    dropDeletedKeys(colors.prompts?.editedRootPromptColors, working?.prompts?.editedRootPromptColors, 2);
  }
}// dropDeletedColors

function dropDeletedKeys(merged: object | undefined, working: object | undefined, depth: number): void {
  if (!merged || !working) {
    return;
  }
  const target = merged as Record<string, unknown>;
  const source = working as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    if (!(key in source)) {
      delete target[key];
    } else if (depth > 1 && typeof target[key] === 'object' && typeof source[key] === 'object') {
      dropDeletedKeys(target[key] as object, source[key] as object, depth - 1);
    }
  }
}// dropDeletedKeys

export function mergeBorderColorsToLanguageSpecificColors(app: CodeBlockCustomizerPlugin, settings: CodeblockCustomizerSettings) {
  const borderColors = settings.SelectedTheme.colors[getCurrentMode()].codeblock.languageBorderColors;

  Object.entries(borderColors).forEach(([languageName]) => {
    if (!settings.SelectedTheme.colors.light.languageSpecificColors[languageName]) {
      settings.SelectedTheme.colors.light.languageSpecificColors[languageName] = {};
    }
    if (!settings.SelectedTheme.colors.dark.languageSpecificColors[languageName]) {
      settings.SelectedTheme.colors.dark.languageSpecificColors[languageName] = {};
    }

    settings.SelectedTheme.colors.light.languageSpecificColors[languageName]['codeblock.borderColor'] = settings.SelectedTheme.colors.light.codeblock.languageBorderColors[languageName];
    settings.SelectedTheme.colors.dark.languageSpecificColors[languageName]['codeblock.borderColor'] = settings.SelectedTheme.colors.dark.codeblock.languageBorderColors[languageName];

    delete settings.SelectedTheme.colors.light.codeblock.languageBorderColors[languageName];
    delete settings.SelectedTheme.colors.dark.codeblock.languageBorderColors[languageName];
  });
  void app.saveSettings();

}// mergeBorderColorsToLanguageSpecificColors

export function getPropertyFromLanguageSpecificColors(propertyName: string, settings: CodeblockCustomizerSettings): Record<string, string> {
  const languageColors: Record<string, Record<string, string>> = settings.SelectedTheme.colors[getCurrentMode()].languageSpecificColors;
  const result: Record<string, string> = {};

  Object.entries(languageColors).forEach(([languageName, properties]) => {
    if ((properties)[propertyName]) {
      result[languageName] = (properties)[propertyName];
    }
  });

  return result;
}// getPropertyFromLanguageSpecificColors

export async function getFileCacheAndContentLines(plugin: CodeBlockCustomizerPlugin, filePath: string): Promise<{ cache: CachedMetadata | null, fileContentLines: string[] | null }> {
  if (filePath === '')
    return { cache: null, fileContentLines: null };

  const cache = plugin.app.metadataCache.getCache(filePath);
  if (!cache)
    return { cache: null, fileContentLines: null };

  const file = plugin.app.vault.getAbstractFileByPath(filePath);
  if (!(file instanceof TFile)) {
    console.error(`File not found: ${filePath}`);
    return { cache, fileContentLines: null };
  }

  const fileContent = await plugin.app.vault.cachedRead(file).catch((error: unknown) => {
    console.error(`Error reading file: ${error instanceof Error ? error.message : String(error)}`);
    return '';
  });

  const fileContentLines = fileContent.split(/\n/g);

  return { cache, fileContentLines };
}// getFileCacheAndContentLines

export function addIndentation(input: string[]): string[] {
  const addSpaces = (line: string) => '    ' + line; // Add 4 spaces

  return input.map(addSpaces);
}// addIndentation

export function removeIndentation(input: string[]): string[] {
  const removeSpaces = (line: string) => line.startsWith('    ') ? line.slice(4) : line;

  return input.map(removeSpaces);
}// removeIndentation

function findCodeBlockLinesInEditor(editor: Editor, line: number): { start: number, end: number } | null {
  let openFence: { line: number, fence: string } | null = null;

  for (let i = 0; i < editor.lineCount(); i++) {
    const lineText = editor.getLine(i);
    const fence = lineText.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (!fence) {
      continue;
    }

    if (!openFence) {
      openFence = { line: i, fence };
    } else if (fence[0] === openFence.fence[0] && fence.length >= openFence.fence.length && lineText.trim() === fence) {
      if (line >= openFence.line && line <= i) {
        return { start: openFence.line, end: i };
      }
      openFence = null;
    }
  }

  return null;
}// findCodeBlockLinesInEditor

async function changeCodeBlockIndentation(editor: Editor, changeIndentation: (lines: string[]) => string[]) {
  const block = findCodeBlockLinesInEditor(editor, editor.getCursor().line);
  if (!block) {
    return;
  }

  const codeBlockLines: string[] = [];
  for (let i = block.start; i <= block.end; i++) {
    codeBlockLines.push(editor.getLine(i));
  }

  const pos: EditorPosition = { line: block.start, ch: 0 };
  const endPos: EditorPosition = { line: block.end, ch: editor.getLine(block.end).length };
  editor.replaceRange(changeIndentation(codeBlockLines).join('\n'), pos, endPos);
}// changeCodeBlockIndentation

export async function indentCodeBlock(editor: Editor) {
  await changeCodeBlockIndentation(editor, addIndentation);
}// indentCodeBlock

export async function unIndentCodeBlock(editor: Editor) {
  await changeCodeBlockIndentation(editor, removeIndentation);
}// unIndentCodeBlock

export function getInlineCodeIcon(displayLanguage: string, additionalClass?: string) {
  const container = createSpan({ cls: `codeblock-customizer-inline-code-icon-container` });
  if (additionalClass)
    container.classList.add(additionalClass);

  const iconSpan = createSpan({ cls: `codeblock-customizer-inline-icon-wrapper` }); // these icons must be in an SPAN not a DIV... have to change this later
  const iconDiv = createCodeblockIcon(displayLanguage, `codeblock-customizer-inline-code-icon`);
  if (iconDiv.firstChild) {
    iconSpan.appendChild(iconDiv.firstChild);
  }
  container.appendChild(iconSpan);

  return container;
}// getInlineCodeIcon

export function isPluginLoaded(pluginId: string, plugin: CodeBlockCustomizerPlugin) {
  type AppWithPlugins = App & { plugins?: { plugins?: Record<string, unknown> } };
  if ((plugin?.app as AppWithPlugins | undefined)?.plugins?.plugins?.[pluginId])
    return true;

  return false;
}// isPluginLoaded

export interface RenderOptions {
  htmlLines: string[],
  textLines: string[],
  lineCount: number,
  parameters: CBCParameters;
  plugin: CodeBlockCustomizerPlugin;
  settings: PluginSettings;
  sourcePath: string;
  target?: 'code' | 'codeOutput';
  handleAnnotations?: boolean;
  processPrompts?: boolean;
  addIndentationGuides?: boolean;
  parseLinks?: boolean;
  isPrinting?: boolean;
}

export function normalizeIndentation(lines: string[]): string[] {
  const getLeadingWhitespace = (s: string) => s.match(/^\s*/)?.[0] || '';
  const nonEmptyLines = lines.filter(line => line.trim() !== '');

  if (nonEmptyLines.length === 0) {
    return lines;
  }

  const minIndentLength = Math.min(...nonEmptyLines.map(line => getLeadingWhitespace(line).length));

  if (minIndentLength > 0) {
    return lines.map(line => line.substring(minIndentLength));
  }

  return lines;
}// normalizeIndentation

export function removeFenceIndentation(lines: string[], fenceLine: string): string[] {
  const fenceIndent = fenceLine.match(/^[ \t]*/)?.[0].length ?? 0;
  if (fenceIndent === 0) {
    return lines;
  }

  return lines.map(line => {
    let i = 0;
    while (i < fenceIndent && (line[i] === ' ' || line[i] === '\t')) {
      i++;
    }
    return line.substring(i);
  });
}// removeFenceIndentation

export async function generateSnapshot(elementToSnapshot: HTMLElement, originalElement: HTMLElement, appendTo: HTMLElement, settings: CodeblockCustomizerSettings, parameters: CBCParameters, options?: Parameters<typeof toBlob>[1]): Promise<void> {
  const offscreenWrapper = createDiv({ cls: 'codeblock-customizer-snapshot-offscreen' });
  const { gutterBgColor, codeBgColor } = getSnapshotColors(settings, parameters.language);

  try {
    const userMaxWidth = settings.pluginSettings.codeblock.buttons.snapshotMaxWidth;
    elementToSnapshot.style.width = `${userMaxWidth ?? originalElement.clientWidth}px`;

    offscreenWrapper.appendChild(elementToSnapshot);
    appendTo.appendChild(offscreenWrapper);

    // the '+' and 'x' buttons on grouped code blocks must be removed so they don't take up any space
    elementToSnapshot.querySelectorAll(
      '.codeblock-customizer-tab-remove, ' +
      '.codeblock-customizer-tab-add'
    ).forEach(el => el.remove());

    // restore original padding
    if (settings.pluginSettings.groupedCodeBlocks.showAddRemoveButtons) {
      elementToSnapshot.querySelectorAll('.codeblock-customizer-header-group-tab')
        .forEach(tab => {
          tab.classList.add('codeblock-customizer-snapshot-restore-tab-padding');
        });
    }

    const gutterEl = elementToSnapshot.querySelector<HTMLElement>('.codeblock-customizer-line-number, .codeblock-customizer-line-number-specific');
    const gutterWidth = gutterEl?.offsetWidth;

    if (gutterWidth && gutterWidth > 0) {
      const gradientBackground = `linear-gradient(to right, ${gutterBgColor} ${gutterWidth}px, ${codeBgColor} ${gutterWidth}px)`;
      elementToSnapshot.style.background = gradientBackground;

      elementToSnapshot.querySelectorAll<HTMLElement>('.cm-line, [class*="codeblock-customizer-line-"]').forEach(line => {
        const isHighlighted = line.matches('[class*="codeblock-customizer-line-highlighted"]');

        if (isHighlighted) {
          const highlightColor = window.getComputedStyle(line).backgroundColor;

          if (settings.pluginSettings.gutter.enableHighlight) {
            line.style.background = highlightColor;
          } else {
            line.style.background = `linear-gradient(to right, ${gutterBgColor} ${gutterWidth}px, ${highlightColor} ${gutterWidth}px)`;
          }
        } /*else {
          line.style.background = 'transparent';
        }*/
      });
    } else {
      // gutter is hidden
      elementToSnapshot.style.backgroundColor = codeBgColor;
    }

    const width = elementToSnapshot.clientWidth;
    const height = elementToSnapshot.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const pixelRatio = (dpr === 1) ? 1 : Math.max(Math.ceil(dpr), 2);// 3 would be for 250% or 300% scaling

    const blobOptions = { pixelRatio: pixelRatio, width: width, height: height, ...options, };

    const dataBlob = await toBlob(elementToSnapshot, blobOptions);
    if (!dataBlob) {
      throw new Error("Failed to generate image blob.");
    }

    const canvasWidth = width * pixelRatio;
    const canvasHeight = height * pixelRatio;
    const canvas = createEl('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error("Could not create canvas context.");
    }

    const borderRadius = 5 * pixelRatio;
    ctx.beginPath();
    ctx.moveTo(borderRadius, 0);
    ctx.lineTo(canvasWidth - borderRadius, 0);
    ctx.arcTo(canvasWidth, 0, canvasWidth, borderRadius, borderRadius);
    ctx.lineTo(canvasWidth, canvasHeight - borderRadius);
    ctx.arcTo(canvasWidth, canvasHeight, canvasWidth - borderRadius, canvasHeight, borderRadius);
    ctx.lineTo(borderRadius, canvasHeight);
    ctx.arcTo(0, canvasHeight, 0, canvasHeight - borderRadius, borderRadius);
    ctx.lineTo(0, borderRadius);
    ctx.arcTo(0, 0, borderRadius, 0, borderRadius);
    ctx.closePath();
    ctx.clip();

    const image = await createImageBitmap(dataBlob);
    ctx.drawImage(image, 0, 0, canvasWidth, canvasHeight);

    const finalBlob = await getCanvasBlob(canvas);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': finalBlob })]);

    new Notice("Snapshot copied to clipboard!");

  } catch (error) {
    console.error("Snapshot creation failed:", error);
    new Notice(`Error: Could not create snapshot. ${(error as Error).message || String(error)}`);
  } finally {
    if (offscreenWrapper.parentElement) {
      offscreenWrapper.parentElement.removeChild(offscreenWrapper);
    }
  }
}// generateSnapshot

export function getSnapshotColors(settings: CodeblockCustomizerSettings, language: string): { gutterBgColor: string, codeBgColor: string } {
  const baseColors = settings.SelectedTheme.colors[getCurrentMode()];

  let codeBgColor = baseColors.codeblock.backgroundColor;
  let gutterBgColor = baseColors.gutter.backgroundColor;

  const langOverrides = baseColors.languageSpecificColors[language.toLowerCase()];
  if (langOverrides) {
    codeBgColor = langOverrides['codeblock.backgroundColor'] || codeBgColor;
    gutterBgColor = langOverrides['gutter.backgroundColor'] || gutterBgColor;
  }

  if (codeBgColor.startsWith('--')) {
    codeBgColor = getColorOfCssVariable(codeBgColor);
  }
  if (gutterBgColor.startsWith('--')) {
    gutterBgColor = getColorOfCssVariable(gutterBgColor);
  }

  return { gutterBgColor, codeBgColor };
}// getSnapshotColors

function getCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Could not create final canvas blob."));
      }
    }, 'image/png');
  });
}// getCanvasBlob

export function getDisplayLanguageName(code: string | null) {
  if (!code)
    return "";

  code = code.toLowerCase();

  if (Object.prototype.hasOwnProperty.call(Languages, code)) {
    return Languages[code];
  } else if (Object.prototype.hasOwnProperty.call(manualLang, code)) {
    return manualLang[code];
  } else if (code) {
    return code.charAt(0).toUpperCase() + code.slice(1);
  }

  return "";
}// getDisplayLanguageName

export interface HighlightMarkRange {
  from: number;
  to: number;
  className: string;
  order: number;
}

// resolves overlapping text-highlight mark ranges on a line into sorted segments
export function layerHighlightRanges(ranges: HighlightMarkRange[]): { from: number; to: number; className: string }[] {
  const valid = ranges.filter(r => r.to > r.from);
  if (valid.length === 0) {
    return [];
  }

  const boundaries = Array.from(new Set(valid.flatMap(r => [r.from, r.to]))).sort((a, b) => a - b);
  const result: { from: number; to: number; className: string }[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const segFrom = boundaries[i];
    const segTo = boundaries[i + 1];
    let winner: HighlightMarkRange | null = null;

    for (const r of valid) {
      if (r.from <= segFrom && r.to >= segTo) {
        if (!winner || r.order >= winner.order) {
          winner = r;
        }
      }
    }

    if (winner) {
      const prev = result[result.length - 1];
      if (prev && prev.to === segFrom && prev.className === winner.className) {
        prev.to = segTo;
      } else {
        result.push({ from: segFrom, to: segTo, className: winner.className });
      }
    }
  }

  return result;
}// layerHighlightRanges

export function removeAnnotationRangesFromCode(codeText: string, rangesToRemove: { from: number; to: number }[]): string {
  if (rangesToRemove.length === 0) {
    return codeText;
  }

  const sortedRanges = [...rangesToRemove]
    .filter(r => r.to > r.from)
    .sort((a, b) => a.from - b.from);
  if (sortedRanges.length === 0) {
    return codeText;
  }

  const eol = codeText.includes('\r\n') ? '\r\n' : '\n';
  const rawLines = codeText.split(/\r?\n/);
  const keptLines: string[] = [];
  let offset = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const line = rawLines[lineIdx];
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    offset = lineEnd + (codeText.slice(lineEnd, lineEnd + 2) === '\r\n' ? 2 : 1);

    const overlapping = sortedRanges.filter(r => r.from < lineEnd && r.to > lineStart);
    if (overlapping.length === 0) {
      keptLines.push(line);
      continue;
    }

    let cleaned = '';
    let localCursor = 0;
    for (const range of overlapping) {
      const localFrom = Math.max(range.from, lineStart) - lineStart;
      const localTo = Math.min(range.to, lineEnd) - lineStart;
      if (localFrom > localCursor) {
        cleaned += line.slice(localCursor, localFrom).replace(/[ \t]+$/, '');
      }
      localCursor = Math.max(localCursor, localTo);
    }
    if (localCursor < line.length) {
      cleaned += line.slice(localCursor);
    }

    keptLines.push(cleaned.trim().length > 0 ? cleaned : '');
  }

  return keptLines.join(eol);
}// removeAnnotationRangesFromCode
