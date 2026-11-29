import { setIcon, MarkdownRenderer, Notice, Component } from "obsidian";

import { createUncollapseCodeButton, addTextToClipboard, isPluginLoaded, RenderOptions, removeCharFromStart, generateSnapshot, filterOccurrences, getCollapseIcons, getVisibleLineCount, parseTrustedHtmlBatch, HighlightMarkRange, layerHighlightRanges, escapeRegex } from "../Utils";
import { TooltipManager } from "../TooltipManager";
import { PromptManager } from "../PromptManager";
import CodeBlockCustomizerPlugin from "../main";
import { ANNOTATION_PATTERN, LINK_REGEX, fadeOutLineCount, createRhombusSvg, UNCOLLAPSE_EVENT } from "../Const";
import { addAndObserveExecuteCodeButtons } from "../ExecuteCode";
import { PluginSettings, CollapseIconStyle } from "../Settings";
import { CBCParameters, HighlightedWord } from "../Parsing";
import { HighlightRules, createHighlightRules } from "../HighlightRules";
import { HtmlCodeBlock, getHtmlCodeBlockCode } from "../HtmlCodeBlocks";

interface IndentationInfo {
  indentationLevels: number;
  insertCollapse: boolean;
}

export interface CodeBlockData {
  firstLine: string;
  contentLines: string[];
  startLine: number;
  endLine: number;
  isIndentedBlock?: boolean;
  isHtmlBlock?: boolean;
  firstLineOffset?: number;
}

export interface ExtractionOptions {
  stripCalloutMarkers?: boolean;      // strip '>' characters (callouts)
  skipFirstLine?: boolean;            // skip the first line of input (admonitions)
  allowLongerClosingFence?: boolean;  // allow the closing fence to be longer than the opening one
  handleIndentedBlocks?: boolean;     // check for non-fenced indented code blocks
}

type AnnotationInfo = {
  selector: string;
  type: string;
  content: string;
  title?: string
};

export function trackIndentation(lines: string[]): IndentationInfo[] {
  const result: IndentationInfo[] = [];
  for (let i = 0; i < lines.length; i++) {
    const currentLineIsBlank = lines[i].trim() === '';
    let currentLevel = getIndentLevel(lines[i]);

    let nextNonBlankLineLevel = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() !== '') {
        nextNonBlankLineLevel = getIndentLevel(lines[j]);
        break;
      }
    }

    if (currentLineIsBlank && nextNonBlankLineLevel > 0) {
      currentLevel = nextNonBlankLineLevel;
    }

    const nextLevel = (nextNonBlankLineLevel !== -1) ? nextNonBlankLineLevel : 0;

    result.push({
      indentationLevels: currentLevel,
      insertCollapse: !currentLineIsBlank && nextLevel > currentLevel
    });
  }
  return result;
}// trackIndentation

function getIndentLevel(line: string, tabSize = 4): number {
  const match = line.match(/^(\s*)/);
  if (!match) {
    return 0;
  }

  const whitespace = match[1];
  let totalWidth = 0;

  for (const char of whitespace) {
    if (char === '\t') {
      totalWidth += tabSize;
    } else {
      totalWidth += 1;
    }
  }

  return Math.floor(totalWidth / tabSize);
}// getIndentLevel

function createCopyButton(displayLanguage: string) {
  const container = createEl("button");
  container.classList.add(`codeblock-customizer-copy-code-button`);
  container.setAttribute("aria-label", "Copy code");

  if (displayLanguage) {
    if (displayLanguage)
      container.setText(displayLanguage);
    else
      setIcon(container, "copy");
  } else
    setIcon(container, "copy");

  return container;
}// createCopyButton

export function createButtons(parameters: CBCParameters, plugin: CodeBlockCustomizerPlugin, targetPreElement?: HTMLElement) {
  const container = createDiv({ cls: `codeblock-customizer-button-container` });
  const frag = createFragment();
  let observer: MutationObserver | null = null;

  const copyButton = createCopyButton(parameters.displayLanguage);
  copyButton.addEventListener("click", (event) => {
    const preEl = targetPreElement || (event.currentTarget as HTMLElement).parentNode?.parentNode as HTMLElement;
    if (preEl) {
      copyCode(preEl, event, plugin);
    }
  });
  frag.appendChild(copyButton);

  const snapshotButton = createsnapshotButton(targetPreElement, parameters, plugin);
  frag.appendChild(snapshotButton);

  const wrapCodeButton = createWrapCodeButton();
  wrapCodeButton.addEventListener("click", (event) => {
    const preEl = targetPreElement || (event.currentTarget as HTMLElement).parentNode?.parentNode as HTMLElement;
    if (preEl) {
      wrapCode(preEl, event);
    }
  });
  frag.appendChild(wrapCodeButton);

  if (parameters.hideLines.length > 0) {
    const rehideButton = createRehideButton();
    rehideButton.addEventListener("click", (event) => {
      event.stopPropagation();
      const preEl = targetPreElement || (event.currentTarget as HTMLElement).closest('pre');
      if (preEl) {
        rehideAllLines(preEl, plugin.settings.pluginSettings);
      }
    });
    frag.appendChild(rehideButton);
  }

  if (plugin.settings.pluginSettings.plugins.executeCode.enabled && isPluginLoaded('execute-code', plugin) && plugin.executeCodeLanguages.includes(parameters.language.toLowerCase())) {
    observer = addAndObserveExecuteCodeButtons(frag, targetPreElement, parameters, plugin);
  }

  container.appendChild(frag);
  return { container, observer };
}// createButtons

function createsnapshotButton(targetPreElement: HTMLElement | undefined, parameters: CBCParameters, plugin: CodeBlockCustomizerPlugin) {
  const snapshotButton = createEl("button");
  snapshotButton.classList.add("codeblock-customizer-snapshot-button");
  snapshotButton.setAttribute("aria-label", "Copy as image");
  setIcon(snapshotButton, "camera");

  snapshotButton.addEventListener("click", (event) => {
    event.stopPropagation();

    const preEl = targetPreElement || (event.currentTarget as HTMLElement).closest('pre');
    if (!preEl || !preEl.parentElement) {
      new Notice("Error: Could not find code block container.");
      return;
    }

    const parentContainer = preEl.parentElement;

    let elementToClone: HTMLElement;
    const isGrouped = preEl.classList.contains('displayedInGroup');

    if (isGrouped) {
      const wrapper = createDiv();
      // the header of this group, not the first header with the same group name in the window
      const headerEl = getGroupHeader(preEl);
      if (headerEl) {
        wrapper.appendChild(headerEl.cloneNode(true));
      }
      wrapper.appendChild(preEl.cloneNode(true));
      elementToClone = wrapper;
    } else {
      // normal code blocks
      elementToClone = preEl.cloneNode(true) as HTMLElement;
    }

    // remove hidden-code element (execute code)
    const hiddenCodeEl = elementToClone.querySelector('code.codeblock-customizer-hidden-code');
    if (hiddenCodeEl) {
      hiddenCodeEl.remove();
    }

    const snapshotOptions = {
      style: { padding: '0px', margin: '0' },
      filter: (node: HTMLElement) =>
        !node.classList?.contains('codeblock-customizer-button-container') &&
        !node.classList?.contains('codeblock-customizer-header-collapse'),
    };

    void generateSnapshot(elementToClone, preEl, parentContainer, plugin.settings, parameters, snapshotOptions);
  });

  return snapshotButton;
}// createsnapshotButton

function createWrapCodeButton() {
  const container = createEl("button");
  container.classList.add(`codeblock-customizer-wrap-code`);
  container.setAttribute("aria-label", "Wrap/Unwrap code");
  setIcon(container, "wrap-text");

  return container;
}// createWrapCodeButton

function createRehideButton() {
  const rehideButton = createEl("button");
  rehideButton.classList.add("codeblock-customizer-rehide-lines");
  rehideButton.setAttribute("aria-label", "Re-hide unhidden lines");
  setIcon(rehideButton, "eye-off");

  return rehideButton;
}// createRehideButton

function copyCode(preElement: HTMLElement, event: Event, plugin: CodeBlockCustomizerPlugin) {
  event.stopPropagation();

  if (!preElement) {
    return;
  }

  const sourceCodeElement = preElement.querySelector('code:not(.language-output):not(.codeblock-customizer-hidden-code)');
  if (!sourceCodeElement) {
    const codeText = preElement.textContent || '';
    void addTextToClipboard(codeText);
    return;
  }

  const allLineElements = sourceCodeElement.querySelectorAll<HTMLElement>("div[data-line-number]");
  const settings = plugin.settings.pluginSettings;
  const includePrompts = settings.prompts.includePromptsInCopy;
  const excludeAnnotations = settings.annotations.excludeAnnotationsFromCopy;
  const codeTextArray: string[] = [];

  allLineElements.forEach(lineEl => {
    const commandLineParts: string[] = [];

    if (includePrompts) {
      const promptEl = lineEl.querySelector<HTMLElement>('[class*="codeblock-customizer-prompt-"]');
      if (promptEl) {
        commandLineParts.push(promptEl.textContent ?? "");
      }
    }

    const commandTextEl = lineEl.querySelector<HTMLElement>('.codeblock-customizer-line-text:not(.codeblock-customizer-prompt-cmd-output)');
    if (commandTextEl) {
      commandLineParts.push(commandTextEl.textContent ?? "");
    }

    let commandLine = commandLineParts.join("");
    const annotationEl = lineEl.querySelector<HTMLElement>('.codeblock-customizer-annotation-source-comment');
    const isRegularComment = annotationEl?.dataset.cbcRegularComment !== undefined;
    if (excludeAnnotations && annotationEl && !isRegularComment) {
      commandLine = commandLine.replace(/[ \t]+$/, '');
      if (commandLine.trim().length === 0) {
        commandLine = '';
      }
    } else {
      const annotationText = annotationEl?.dataset.cbcComment;
      if (annotationText) {
        commandLine += (commandLine.length === 0 || /\s$/.test(commandLine)) ? annotationText : ` ${annotationText}`;
      }
    }

    codeTextArray.push(commandLine);

    if (includePrompts) {
      const outputElements = lineEl.querySelectorAll<HTMLElement>('.codeblock-customizer-prompt-cmd-output');
      outputElements.forEach(outputEl => {
        codeTextArray.push(outputEl.textContent ?? "");
      });
    }
  });

  const codeText = codeTextArray.join('\n');
  void addTextToClipboard(codeText);
}// copyCode

function wrapCode(preElement: HTMLElement, event: Event) {
  event.stopPropagation();

  if (!preElement)
    return;

  const codeElement = preElement.querySelector('code:not(.codeblock-customizer-hidden-code)') as HTMLElement;
  if (!codeElement)
    return;

  let wrapState: string;
  const currentWhiteSpace = window.getComputedStyle(codeElement).whiteSpace;
  if (currentWhiteSpace === 'pre') {
    wrapState = 'pre-wrap';
    new Notice("Code wrapped");
  } else {
    wrapState = 'pre';
    new Notice("Code unwrapped");
  }

  codeElement.style.setProperty("white-space", wrapState, "important");

}// wrapCode

function createLineNumberElement(lineNumber: number, showNumbers: string, maxDigits: number) {
  const lineNumberWrapper = createDiv();
  lineNumberWrapper.classList.add("cbc-line-num");
  if (showNumbers === "specific")
    lineNumberWrapper.classList.add(`codeblock-customizer-line-number-specific`);
  else if (showNumbers === "hide")
    lineNumberWrapper.classList.add(`codeblock-customizer-line-number-hide`);
  else
    lineNumberWrapper.classList.add(`codeblock-customizer-line-number`);

  if (maxDigits > 0) {
    lineNumberWrapper.style.minWidth = `${maxDigits}ch`;
    lineNumberWrapper.classList.add('codeblock-customizer-gutter-sized');
  }

  const lineNumberElement = createSpan({ cls: `codeblock-customizer-line-number-element` });
  lineNumberElement.setText(lineNumber === -1 ? '' : lineNumber.toString());

  lineNumberWrapper.appendChild(lineNumberElement);

  return lineNumberWrapper;
}// createLineNumberElement

function addIndentLine(inputString: string, insertCollapse = false, logicalIndentLevel = 0): string {
  const indentRegex = /^((?:<span[^>]*>)*)(?:\t+|( {4})*)/;
  const match = inputString.match(indentRegex);

  if (!match) {
    return inputString;
  }

  const leadingTags = match[1] || '';
  const indent = match[0].replace(leadingTags, '');
  const isTabIndentation = /\t/.test(indent);
  let numIndentCharacters = isTabIndentation ? (indent.match(/\t/g) || []).length : (indent.match(/ {4}/g) || []).length;

  if (numIndentCharacters === 0 && logicalIndentLevel > 0) {
    numIndentCharacters = logicalIndentLevel;
  }

  const indentSpan = `<span class="codeblock-customizer-indentation-guide">${isTabIndentation ? "\t" : "    "}</span>`;
  const spansArray = Array(numIndentCharacters).fill(indentSpan);

  if (insertCollapse) {
    const iconSpan = `<span class="codeblock-customizer-collapse-icon"></span>`;
    const indicator = `<span class="codeblock-customizer-collapse-indicator">${iconSpan}</span>`;

    if (spansArray.length > 0) {
      const lastIndex = spansArray.length - 1;
      spansArray[lastIndex] = spansArray[lastIndex] + indicator;
    } else {
      spansArray.push(indicator);
    }
  }

  const finalSpans = spansArray.join('');
  const finalReplacement = leadingTags + finalSpans;

  return inputString.replace(indentRegex, finalReplacement);
}// addIndentLine

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
}// escapeHtml

export function extractLinesFromHTML(container: HTMLElement): { htmlLines: string[]; textLines: string[] } {
  const lines: string[] = [''];
  const openTags: HTMLElement[] = [];

  // a " in an attribute value (possible in HTML code blocks) would otherwise end the attribute and inject new ones
  const escapeAttribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

  const walk = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName.toLowerCase() === 'br') {
      for (let j = openTags.length - 1; j >= 0; j--) {
        lines[lines.length - 1] += `</${openTags[j].tagName.toLowerCase()}>`;
      }

      lines.push('');

      for (let j = 0; j < openTags.length; j++) {
        const attrs = Array.from(openTags[j].attributes).map(attr => `${attr.name}="${escapeAttribute(attr.value)}"`).join(' ');
        lines[lines.length - 1] += `<${openTags[j].tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`;
      }
      return;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent ?? '').split('\n');
      for (let i = 0; i < parts.length; i++) {
        if (parts[i]) {
          lines[lines.length - 1] += escapeHtml(parts[i]);
        }
        if (i < parts.length - 1) {
          for (let j = openTags.length - 1; j >= 0; j--) {
            lines[lines.length - 1] += `</${openTags[j].tagName.toLowerCase()}>`;
          }
          lines.push('');
          for (let j = 0; j < openTags.length; j++) {
            const attrs = Array.from(openTags[j].attributes).map(attr => `${attr.name}="${escapeAttribute(attr.value)}"`).join(' ');
            lines[lines.length - 1] += `<${openTags[j].tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`;
          }
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const attrs = Array.from(el.attributes).map(attr => `${attr.name}="${escapeAttribute(attr.value)}"`).join(' ');
      const openingTag = `<${el.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`;

      lines[lines.length - 1] += openingTag;
      openTags.push(el);
      el.childNodes.forEach(walk);
      openTags.pop();
      lines[lines.length - 1] += `</${el.tagName.toLowerCase()}>`;
    }
  };

  container.childNodes.forEach(walk);

  const finalHtmlLines = lines;
  const finalTextLines = container.textContent?.split('\n') ?? [];

  container.innerHTML = "";

  return { htmlLines: finalHtmlLines, textLines: finalTextLines };
}// extractLinesFromHTML

function isLineHighlighted(displayedLineNumber: number, caseInsensitiveLineText: string, rules: HighlightRules) {
  const result = {
    isHighlighted: false,
    color: ''
  };

  // Highlight by line number hl:1,3-5
  const isHighlightedByLineNumber = rules.defaultLinesToHighlight.has(displayedLineNumber);

  // Highlight every line which contains a specific word hl:test
  const isHighlightedByWord = rules.defaultLinesToHighlightByWords.length > 0 && rules.defaultLinesToHighlightByWords.some(word => caseInsensitiveLineText.includes(word));

  // Highlight specific lines if they contain the specified word hl:1|test,3-5|test
  let isHighlightedByLineSpecificWord = false;
  const lineSpecificWords = rules.defaultLineSpecificWords.get(displayedLineNumber);
  if (lineSpecificWords && lineSpecificWords.some(word => caseInsensitiveLineText.includes(word))) {
    isHighlightedByLineSpecificWord = true;
  }

  // Highlight line by line number imp:1,3-5
  const altColorNames = rules.alternativeLinesToHighlight.get(displayedLineNumber);

  // Highlight every line which contains a specific word imp:test
  let isAlternativeHighlightedByWord = false;
  let isAlternativeHighlightedByWordColor = '';
  for (const altword of rules.alternativeLinesToHighlightByWords) {
    if (altword.words.some(word => caseInsensitiveLineText.includes(word))) {
      isAlternativeHighlightedByWord = true;
      isAlternativeHighlightedByWordColor = altword.colorName;
    }
  }

  // Highlight specific lines if they contain the specified word imp:1|test,3-5|test
  let isAlternativeHighlightedByLineSpecificWord = false;
  let isAlternativeHighlightedByLineSpecificWordColor = '';
  const altLineSpecific = rules.alternativeLineSpecificWords.get(displayedLineNumber);
  if (altLineSpecific) {
    for (const lsWord of altLineSpecific) {
      if (lsWord.words.some(word => caseInsensitiveLineText.includes(word))) {
        isAlternativeHighlightedByLineSpecificWord = true;
        isAlternativeHighlightedByLineSpecificWordColor = lsWord.colorName;
      }
    }
  }

  // Determine final highlight status and color
  if (isHighlightedByLineNumber || isHighlightedByWord || isHighlightedByLineSpecificWord) {
    result.isHighlighted = true;
  } else if (altColorNames && altColorNames.length > 0) {
    result.isHighlighted = true;
    result.color = altColorNames[0];
  } else if (isAlternativeHighlightedByWord) {
    result.isHighlighted = true;
    result.color = isAlternativeHighlightedByWordColor;
  } else if (isAlternativeHighlightedByLineSpecificWord) {
    result.isHighlighted = true;
    result.color = isAlternativeHighlightedByLineSpecificWordColor;
  }

  return result;
}// isLineHighlighted

export function applyHighlightsToElement(containerEl: HTMLElement, rules: HighlightRules, lineNumber: number): void {
  const rulesToApply: { from?: string; to?: string; words?: HighlightedWord[]; all?: boolean; occurrences?: number[]; className: string }[] = [];

  const addRule = (details: { from?: string; to?: string; words?: HighlightedWord[]; all?: boolean; occurrences?: number[] }, colorName = '') => {
    rulesToApply.push({ ...details, className: colorName ? `codeblock-customizer-highlighted-text-${colorName}` : 'codeblock-customizer-highlighted-text' });
  };

  // highlight text in every line if linetext contains the specified word hlt:test
  if (rules.defaultTextToHighlight.length > 0) {
    addRule({ words: rules.defaultTextToHighlight });
  }

  // highlight text in specific lines if linetext contains the specified word hlt:1|test,3-5|test
  const defaultTextLineSpecific = rules.defaultTextLineSpecificWords.get(lineNumber);
  if (defaultTextLineSpecific) {
    for (const r of defaultTextLineSpecific) {
      addRule({ words: r.words });
    }
  }

  // highlight text with specific text between markers hlt:start:end
  for (const r of rules.defaultTextBetween) {
    addRule({ from: r.from, to: r.to, occurrences: r.occurrences });
  }

  // highlight text within specific lines with text between markers hlt:5|start:end,5-7|start:end
  const defaultBetweenSpecific = rules.defaultTextLineSpecificBetween.get(lineNumber);
  if (defaultBetweenSpecific) {
    for (const r of defaultBetweenSpecific) {
      addRule({ from: r.from, to: r.to, occurrences: r.occurrences });
    }
  }

  // highlight all words in specified line hlt:1,3-5
  if (rules.defaultTextAllWordsInLine.has(lineNumber)) {
    addRule({ all: true });
  }

  // highlight text in every line if linetext contains the specified word impt:test
  for (const r of rules.alternativeTextToHighlight) {
    addRule({ words: r.words }, r.colorName);
  }

  // highlight text in specific lines if linetext contains the specified word impt:1|test,3-5|test
  const altTextLineSpecific = rules.alternativeTextLineSpecificWords.get(lineNumber);
  if (altTextLineSpecific) {
    for (const r of altTextLineSpecific) {
      addRule({ words: r.words }, r.colorName);
    }
  }

  // highlight text with specific text between markers impt:start:end
  for (const r of rules.alternativeTextBetween) {
    addRule({ from: r.from, to: r.to, occurrences: r.occurrences }, r.colorName);
  }

  // highlight text within specific lines with text between markers impt:5|start:end, imp:5-7|start:end
  const altBetweenSpecific = rules.alternativeTextLineSpecificBetween.get(lineNumber);
  if (altBetweenSpecific) {
    for (const r of altBetweenSpecific) {
      addRule({ from: r.from, to: r.to, occurrences: r.occurrences }, r.colorName);
    }
  }

  // highlight all words in specified line impt:1,3-5
  const altAllWordsColor = rules.alternativeTextAllWordsInLine.get(lineNumber);
  if (altAllWordsColor !== undefined) {
    addRule({ all: true }, altAllWordsColor);
  }

  if (rulesToApply.length === 0) {
    return;
  }

  const lineTextContent = containerEl.textContent || '';

  type HighlightPoint = {
    index: number;
    type: 'start' | 'end';
    className: string;
  };

  const allRanges: HighlightMarkRange[] = [];
  let altOrder = 1;

  for (const rule of rulesToApply) {
    let ranges: { from: number, to: number }[] = [];

    if (rule.words) {
      for (const word of rule.words) {
        if (!word || !word.text) continue;
        const regex = new RegExp(escapeRegex(word.text), 'gi');
        const allMatches: { from: number, to: number }[] = [];
        let match;
        while ((match = regex.exec(lineTextContent)) !== null) {
          allMatches.push({ from: match.index, to: match.index + match[0].length });
        }
        ranges.push(...filterOccurrences(allMatches, word.occurrences));
      }
    } else { // from:to and all
      ranges = findHighlightRanges(lineTextContent, rule.from ?? '', rule.to ?? '', rule.occurrences ?? []);
    }

    const order = rule.className === 'codeblock-customizer-highlighted-text' ? 0 : altOrder++;
    for (const range of ranges) {
      if (range.to > range.from) {
        allRanges.push({ from: range.from, to: range.to, className: rule.className, order });
      }
    }
  }

  const layeredRanges = layerHighlightRanges(allRanges);
  if (layeredRanges.length === 0) {
    return;
  }

  const allPoints: HighlightPoint[] = [];
  for (const range of layeredRanges) {
    allPoints.push({ index: range.from, type: 'start', className: range.className });
    allPoints.push({ index: range.to, type: 'end', className: range.className });
  }

  allPoints.sort((a, b) => {
    if (a.index !== b.index) {
      return a.index - b.index;
    }
    if (a.type !== b.type) {
      return a.type === 'end' ? -1 : 1;
    }
    return 0;
  });

  const doc = containerEl.ownerDocument;
  const walker = doc.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT, null);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }

  let textOffset = 0;
  let pointIndex = 0;
  const activeSpans: { className: string; span: HTMLElement }[] = [];

  for (const currentNode of textNodes) {
    const parent = currentNode.parentNode;
    if (!parent) continue;

    const nodeText = currentNode.textContent || '';
    const nodeLength = nodeText.length;
    let lastSliceIndex = 0;
    const fragment = createFragment();
    let currentWrapper: Node = fragment;

    for (const active of activeSpans) {
      const newSpan = createSpan();
      newSpan.className = active.className;
      currentWrapper.appendChild(newSpan);
      currentWrapper = newSpan;
      active.span = newSpan;
    }

    while (pointIndex < allPoints.length && allPoints[pointIndex].index < textOffset + nodeLength) {
      const point = allPoints[pointIndex];
      const localIndex = point.index - textOffset;

      if (localIndex > lastSliceIndex) {
        currentWrapper.appendChild(doc.createTextNode(nodeText.substring(lastSliceIndex, localIndex)));
        lastSliceIndex = localIndex;
      }

      if (point.type === 'start') {
        const newSpan = createSpan();
        newSpan.className = point.className;
        currentWrapper.appendChild(newSpan);
        currentWrapper = newSpan;
        activeSpans.push({ className: point.className, span: newSpan });
      } else {
        const matchingSpanIndex = activeSpans.findLastIndex(s => s.className === point.className);
        if (matchingSpanIndex > -1) {
          while (activeSpans.length - 1 > matchingSpanIndex) {
            const lastActive = activeSpans.pop();
            if (lastActive && lastActive.span.parentNode) {
              currentWrapper = lastActive.span.parentNode;
            }
          }
          const closingSpan = activeSpans.pop();
          if (closingSpan && closingSpan.span.parentNode) {
            currentWrapper = closingSpan.span.parentNode;
          }
        }
      }
      pointIndex++;
    }

    if (lastSliceIndex < nodeLength) {
      currentWrapper.appendChild(doc.createTextNode(nodeText.substring(lastSliceIndex)));
    }

    parent.replaceChild(fragment, currentNode);
    textOffset += nodeLength;
  }
}// applyHighlightsToElement

function LineSeparatorWidget(maxDigits: number): HTMLElement {
  const container = createDiv({ cls: `codeblock-customizer-line-separator` });
  const gutter = createSpan({ cls: `codeblock-customizer-line-separator-gutter`, text: '...' });

  if (maxDigits > 0) {
    gutter.style.minWidth = `${maxDigits}ch`;
    gutter.classList.add('codeblock-customizer-gutter-sized');
  }

  const content = createSpan({ cls: `codeblock-customizer-line-separator-content` });
  container.appendChild(gutter);
  container.appendChild(content);

  return container;
}// LineSeparatorWidget

function HiddenLinesWidget(lineCount: number, maxDigits: number, isSpecific: boolean): HTMLElement {
  const container = createDiv({ cls: `codeblock-customizer-hidden-line-container` });
  const gutter = createSpan({ cls: `codeblock-customizer-hidden-line-gutter${isSpecific ? "-specific" : ""}`, text: '...' });

  if (maxDigits > 0) {
    gutter.style.minWidth = `${maxDigits}ch`;
    gutter.classList.add('codeblock-customizer-gutter-sized');
  }

  const content = createSpan({ cls: `codeblock-customizer-hidden-line-content`, text: `${lineCount} ${lineCount === 1 ? "line" : "lines"} hidden - Click to reveal` });
  container.appendChild(gutter);
  container.appendChild(content);

  return container;
}// HiddenLinesWidget

function calculateMaxLineDigits(lineCount: number, parameters: CBCParameters): number {
  let counter = parameters.lineNumberOffset;
  let maxNum = counter;
  let jumpIdx = 0;
  const jumps = (parameters.lineNumberJumps || []).filter(j => j.lineNumber > parameters.lineNumberOffset);

  for (let i = 0; i < lineCount; i++) {
    counter++;
    if (jumpIdx < jumps.length && counter === jumps[jumpIdx].lineNumber) {
      counter = jumps[jumpIdx].newStartNumber;
      jumpIdx++;
    }
    if (counter > maxNum) maxNum = counter;
  }

  return maxNum.toString().length;
}// calculateMaxLineDigits

export async function renderCodeBlockLines(options: RenderOptions): Promise<{ fragment: DocumentFragment; annotations: AnnotationInfo[] }> {
  const {
    htmlLines,
    textLines,
    lineCount,
    //parameters,
    plugin,
    settings,
    sourcePath,
    target = 'input',
    handleAnnotations = false,
    processPrompts = false,
    addIndentationGuides = false,
    parseLinks = false,
    isPrinting = false,
  } = options;

  let parameters = options.parameters;
  if (target === 'codeOutput') {
    parameters = {
      ...parameters,
      defaultLinesToHighlight: parameters.outputLinesToHighlight,
      defaultTextToHighlight: parameters.outputTextToHighlight,
      alternativeLinesToHighlight: {
        ...parameters.alternativeLinesToHighlight,
        lines: parameters.alternativeLinesToHighlight.outputLines,
        words: parameters.alternativeLinesToHighlight.outputWords,
        lineSpecificWords: parameters.alternativeLinesToHighlight.outputLineSpecificWords,
      },
      alternativeTextToHighlight: {
        ...parameters.alternativeTextToHighlight,
        allWordsInLine: parameters.alternativeTextToHighlight.outputAllWordsInLine,
        words: parameters.alternativeTextToHighlight.outputWords,
        lineSpecificWords: parameters.alternativeTextToHighlight.outputLineSpecificWords,
        textBetween: parameters.alternativeTextToHighlight.outputTextBetween,
        lineSpecificTextBetween: parameters.alternativeTextToHighlight.outputLineSpecificTextBetween,
      }
    };
  }

  const frag = createFragment();
  const prompt = processPrompts ? new PromptManager(parameters, lineCount, plugin.settings) : null;
  const indentationLevels = addIndentationGuides ? trackIndentation(textLines) : null;
  const annotationsToProcess: AnnotationInfo[] = [];
  const pendingLineTexts: { el: HTMLElement; html: string; lineNumber: number; parsedEl?: HTMLElement }[] = [];

  const visibleLinesCount = getVisibleLineCount(parameters, lineCount);
  const useSemiFold = settings.semiFold.enableSemiFold && visibleLinesCount >= settings.semiFold.visibleLines + fadeOutLineCount;
  let fadeOutLineIndex = 0;

  let jumpCounter = parameters.lineNumberOffset; // counter to track line numbers with jumps
  const jumps = (parameters.lineNumberJumps || []).filter(j => j.lineNumber > parameters.lineNumberOffset);
  let jumpIdx = 0;
  const hasJumps = jumps.length > 0;
  let maxDigits = 0;

  if (hasJumps) {
    const calculatedDigits = calculateMaxLineDigits(lineCount, parameters);
    // only apply dynamic width if the end number is bigger than 3 digits, which would fit in the default gutter min-width
    if (calculatedDigits > 3) {
      maxDigits = calculatedDigits;
    }
  }

  const hiddenLines = new Set(parameters.hideLines);
  let hiddenRangeCount = 0;
  let previousVisibleWrapper: HTMLElement | null = null;
  let currentVisibleCount = 0;
  const highlightRules = createHighlightRules(parameters);
  const annotationResults = handleAnnotations ? processAnnotations(Array.from({ length: lineCount }, (_, index) => htmlLines[index] ?? ''), isPrinting, plugin) : null;

  for (let index = 0; index < lineCount; index++) {
    const htmlLine = htmlLines[index] ?? '';
    const textLine = textLines[index] ?? '';

    const physicalLineNumber = index + 1; // this is the physical line number. if a code block contains 5 lines, then this is 1,2,3,4,5...
    jumpCounter++;
    if (jumps.length > 0 && jumpIdx < jumps.length && jumpCounter === jumps[jumpIdx].lineNumber) {
      jumpCounter = jumps[jumpIdx].newStartNumber;
      jumpIdx++;
    }

    // hide uses displayed line numbers, like the hidden-line rendering below and the editor
    const isHidden = hiddenLines.has(jumpCounter);
    if (!isHidden) {
      currentVisibleCount++;
    }

    const displayedLineNumber = jumpCounter; // this is the displayed number (including offsets and/or line number jumps)
    const caseInsensitiveLineText = textLine.toLowerCase();

    let processedLine = htmlLine;
    let annotationData = null;
    let annotationResult: AnnotationResult | null = null;

    if (annotationResults) {
      const result = annotationResults[index];
      annotationResult = result;
      processedLine = result.lineContent;
      annotationData = result.annotationData;
    }

    const { lineClasses, uncollapseButton, updatedFadeOutLineIndex } = getLineClass(currentVisibleCount, displayedLineNumber, caseInsensitiveLineText, highlightRules, settings, useSemiFold, fadeOutLineIndex, isHidden);
    fadeOutLineIndex = updatedFadeOutLineIndex;
    const lineWrapper = createDiv({ cls: 'codeblock-customizer-line-wrapper' });

    for (const lineClass of lineClasses.split(' ')) {
      if (lineClass) {
        lineWrapper.classList.add(lineClass);
      }
    }

    const lineNumberEl = createLineNumberElement(displayedLineNumber, parameters.showNumbers, maxDigits);
    lineWrapper.appendChild(lineNumberEl);

    if (annotationData) {
      const annotationIcon = createSpan({ cls: `codeblock-customizer-annotation-icon` });
      const selector = `[data-line-number="${physicalLineNumber}"] .codeblock-customizer-annotation-icon`;
      annotationsToProcess.push({ selector, type: annotationData.type, content: annotationData.content, title: annotationData.title });
      annotationIcon.classList.add(`codeblock-customizer-annotation-icon-${annotationData.type}`);
      lineWrapper.appendChild(annotationIcon);
    }

    let promptOutput: { className: string, text: string }[] = [];
    const isPromptLine = processPrompts && prompt && (parameters.parsePromptId || prompt.promptLines.has(displayedLineNumber));
    if (isPromptLine) {
      const promptResult = prompt.renderLine(textLine, displayedLineNumber);

      if (parameters.parsePromptId) {
        // parsed prompt
        if (promptResult.matchedLength > 0) {
          lineWrapper.classList.add(`has-prompt`);
          if (promptResult.lineClassName)
            lineWrapper.classList.add(promptResult.lineClassName);
          if (promptResult.isRoot)
            lineWrapper.classList.add(`is-root`);

          processedLine = applyPromptStylesToString(processedLine, promptResult.styledParts);
        }
      } else {
        // normal prompts
        const promptPart = promptResult.styledParts[0];
        promptOutput = promptResult.output;
        if (promptPart?.node) {
          lineWrapper.classList.add(`has-prompt`);
          if (promptResult.isRoot) {
            lineWrapper.classList.add(`is-root`);
          }
          lineWrapper.appendChild(promptPart.node);
        }
      }
    }

    if (addIndentationGuides && indentationLevels) {
      const indentInfo = indentationLevels[index] ?? { indentationLevels: 0, insertCollapse: false };
      processedLine = addIndentLine(processedLine, indentInfo.insertCollapse, indentInfo.indentationLevels);
    }

    if (parseLinks) {
      processedLine = parseInput(processedLine, sourcePath, plugin);
    }

    const lineTextEl = createDiv({ cls: `codeblock-customizer-line-text` });
    const parsedEl = annotationResult?.lineElement && processedLine === annotationResult.lineContent ? annotationResult.lineElement : undefined;
    pendingLineTexts.push({ el: lineTextEl, html: processedLine, lineNumber: displayedLineNumber, parsedEl });
    lineWrapper.appendChild(lineTextEl);

    if (promptOutput.length > 0) {
      promptOutput.forEach(out => {
        const outputEl = createDiv({ cls: `${out.className} codeblock-customizer-line-text`, text: out.text, });
        lineWrapper.appendChild(outputEl);
      });
    }

    // Check if the next line will have a jump - if so, add the separator to this line
    if (hasJumps && jumpIdx < jumps.length && jumpCounter + 1 === jumps[jumpIdx].lineNumber) {
      lineWrapper.classList.add('codeblock-customizer-line-with-jump');
      lineWrapper.appendChild(LineSeparatorWidget(maxDigits));
    }

    if (addIndentationGuides) {
      const indentLevel = indentationLevels && indentationLevels[index] ? indentationLevels[index].indentationLevels.toString() : "-1";
      lineWrapper.setAttribute('indentLevel', indentLevel);
    }

    lineWrapper.setAttribute('data-line-number', physicalLineNumber.toString());

    if (uncollapseButton) {
      lineWrapper.appendChild(uncollapseButton);
    }

    // hidden lines
    if (hiddenLines.has(displayedLineNumber)) {
      lineWrapper.classList.add('hidden-line-hidden');
      hiddenRangeCount++;
      frag.appendChild(lineWrapper);

      // insert widget if the next line is visible (or this is the last line)
      let nextDisplayedLineNumber = displayedLineNumber;
      if (index + 1 < lineCount) {
        let tempJumpCounter = jumpCounter;
        const tempJumpIdx = jumpIdx;
        tempJumpCounter++;
        if (jumps.length > 0 && tempJumpIdx < jumps.length && tempJumpCounter === jumps[tempJumpIdx].lineNumber) {
          tempJumpCounter = jumps[tempJumpIdx].newStartNumber;
        }
        nextDisplayedLineNumber = tempJumpCounter;
      }
      const isLastLine = index + 1 >= lineCount;
      const nextLineVisible = !isLastLine && !hiddenLines.has(nextDisplayedLineNumber);

      if (isLastLine || nextLineVisible) {
        if (previousVisibleWrapper) {
          previousVisibleWrapper.classList.add('has-hidden-lines');
          previousVisibleWrapper.appendChild(HiddenLinesWidget(hiddenRangeCount, maxDigits, parameters.showNumbers === "specific"));
        } else {
          // hidden range starts at first content line ==> insert a wrapper element and insert the widget at start of it
          // TODO: line number element should also be added, but that makes things much more complicated. It is a very specific case. Ignore for now...
          const dummyWrapper = createDiv({ cls: 'codeblock-customizer-line-wrapper dummy-wrapper has-hidden-lines' });
          dummyWrapper.appendChild(HiddenLinesWidget(hiddenRangeCount, maxDigits, parameters.showNumbers === "specific"));
          frag.insertBefore(dummyWrapper, frag.firstChild);
        }
        hiddenRangeCount = 0;
      }
      continue;
    }

    hiddenRangeCount = 0;
    previousVisibleWrapper = lineWrapper;
    frag.appendChild(lineWrapper);
  }

  const linesToParse = pendingLineTexts.filter(line => !line.parsedEl);
  const parsedLineTexts = parseTrustedHtmlBatch(linesToParse.map(line => line.html));
  linesToParse.forEach((line, i) => line.el.appendChild(parsedLineTexts[i]));

  pendingLineTexts.forEach(line => {
    if (line.parsedEl) {
      line.el.append(...Array.from(line.parsedEl.childNodes));
    }
    applyHighlightsToElement(line.el, highlightRules, line.lineNumber);
    if (line.html.trim() === '' && !line.el.firstElementChild) {
      line.el.replaceChildren(createEl('br'));
    }
  });

  return { fragment: frag, annotations: annotationsToProcess };
}// renderCodeBlockLines

function applyPromptStylesToString(htmlLine: string, styledParts: { from: number; to: number; className: string }[]): string {
  if (styledParts.length === 0) {
    return htmlLine;
  }

  const starts = new Map<number, string[]>();
  const ends = new Map<number, number>();
  for (const part of styledParts) {
    let startSpans = starts.get(part.from);
    if (!startSpans) {
      startSpans = [];
      starts.set(part.from, startSpans);
    }
    startSpans.push(`<span class="${part.className}">`);
    ends.set(part.to, (ends.get(part.to) || 0) + 1);
  }

  let result = '';
  let textIndex = 0;
  let inTag = false;
  const entityRegex = /&[#a-zA-Z0-9]+;/g;

  for (let i = 0; i < htmlLine.length;) {
    if (!inTag) {
      const endCount = ends.get(textIndex);
      if (endCount) {
        result += '</span>'.repeat(endCount);
        ends.delete(textIndex);
      }

      if (htmlLine[i] !== '<') {
        const startSpans = starts.get(textIndex);
        if (startSpans) {
          result += startSpans.join('');
          starts.delete(textIndex);
        }
      }
    }

    const char = htmlLine[i];

    if (char === '<') {
      inTag = true;
      result += char;
      i++;
      continue;
    } else if (char === '>') {
      inTag = false;
      result += char;
      i++;
      continue;
    }

    if (!inTag && char === '&') {
      entityRegex.lastIndex = i;
      const match = entityRegex.exec(htmlLine);
      if (match && match.index === i) {
        const entity = match[0];
        result += entity;
        i += entity.length;
        textIndex++;
        continue;
      }
    }

    result += char;
    i++;
    if (!inTag) {
      textIndex++;
    }
  }

  const endCount = ends.get(textIndex);
  if (endCount) {
    result += '</span>'.repeat(endCount);
  }

  return result;
}// applyPromptStylesToString

export function attachEventListeners(preCodeElm: HTMLElement, plugin: CodeBlockCustomizerPlugin, sourcePath: string, annotationsToProcess: { selector: string, type: string, content: string, title?: string }[]) {
  // annotations
  annotationsToProcess.forEach(annotation => {
    const iconContainer = preCodeElm.querySelector(annotation.selector);
    if (iconContainer) {
      iconContainer.empty();
      iconContainer.appendChild(createRhombusSvg());
      new TooltipManager(iconContainer as HTMLElement, annotation.content, annotation.type, plugin, sourcePath, annotation.title);
    }
  });

  // indentation collapse icons
  const collapseIcons = preCodeElm.querySelectorAll(".codeblock-customizer-collapse-icon");
  collapseIcons.forEach(icon => {
    setIcon(icon as HTMLElement, "chevron-down");
    icon.addEventListener("click", handleClick);
  });

  // uncollapse button for semi-folded code blocks
  const uncollapseButtons = preCodeElm.querySelectorAll(".codeblock-customizer-uncollapse-code");
  uncollapseButtons.forEach(uncollapseButton => {
    uncollapseButton.addEventListener("click", handleUncollapseClick);
  });

  preCodeElm.addEventListener("mousedown", (event) => {
    const preEl = preCodeElm.closest('pre');
    const semiCollapsed = preEl?.classList.contains("codeblock-customizer-codeblock-semi-collapsed");
    if (!semiCollapsed)
      return;

    const target = event.target as HTMLElement;
    if (target.closest('[class*="codeblock-customizer-fade-out-line"]')) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  // hidden lines icon
  const hiddenLineWidgets = preCodeElm.querySelectorAll('.codeblock-customizer-hidden-line-container');
  hiddenLineWidgets.forEach(widget => {
    widget.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      unhideLines(widget as HTMLElement, preCodeElm, plugin.settings.pluginSettings);
    });
  });
}// attachEventListeners

function getGroupHeader(preElement: HTMLElement): HTMLElement | null {
  if (!preElement.classList.contains('codeblock-customizer-grouped')) {
    return null;
  }

  let currentParent = preElement.parentElement;
  while (currentParent) {
    const header = currentParent.querySelector('.codeblock-customizer-header-group-container');
    if (header) {
      return header as HTMLElement;
    }

    currentParent = currentParent.previousElementSibling as HTMLElement;
    if (!currentParent || !currentParent.classList.contains('codeblock-customizer-pre-parent')) {
      break;
    }
  }

  return null;
}// getGroupHeader

function unhideLines(widget: HTMLElement, preCodeElm: HTMLElement, settings: PluginSettings) {
  const parentWrapper = widget.closest('.has-hidden-lines');
  if (!parentWrapper) {
    return;
  }

  const preElement = preCodeElm.parentElement;
  if (!preElement) {
    return;
  }

  preElement.classList.add('has-unhidden-lines');
  const groupHeader = getGroupHeader(preElement);
  if (groupHeader) {
    groupHeader.classList.add('has-unhidden-lines');
  }

  const allWrappers = Array.from(preCodeElm.querySelectorAll('.codeblock-customizer-line-wrapper'));
  const parentIndex = allWrappers.indexOf(parentWrapper);

  const isParentHidden = parentWrapper.classList.contains('hidden-line-hidden');
  if (isParentHidden) {
    // hidden range is at the start of the code block ==> widget is on the last hidden line
    parentWrapper.classList.replace('hidden-line-hidden', 'hidden-line-unhidden');
    for (let i = parentIndex - 1; i >= 0; i--) {
      const wrapper = allWrappers[i] as HTMLElement;
      if (wrapper.classList.contains('hidden-line-hidden')) {
        wrapper.classList.replace('hidden-line-hidden', 'hidden-line-unhidden');
      } else {
        break;
      }
    }
  } else {
    // widget is on the visible line before the hidden lines
    for (let i = parentIndex + 1; i < allWrappers.length; i++) {
      const wrapper = allWrappers[i] as HTMLElement;
      if (wrapper.classList.contains('hidden-line-hidden')) {
        wrapper.classList.replace('hidden-line-hidden', 'hidden-line-unhidden');
      } else {
        break;
      }
    }
  }

  // hide widget
  parentWrapper.classList.add('unhidden-range');

  reassignFadeOutClasses(preElement, settings);
}// unhideLines

function rehideAllLines(preElement: HTMLElement, settings?: PluginSettings) {
  const codeElement = preElement.querySelector<HTMLElement>('code:not(.language-output):not(.codeblock-customizer-hidden-code)');
  if (!codeElement) {
    return;
  }

  const unhiddenLines = codeElement.querySelectorAll('.hidden-line-unhidden');
  if (unhiddenLines.length === 0) {
    return;
  }

  // re-hide all unhidden lines
  unhiddenLines.forEach(line => {
    line.classList.replace('hidden-line-unhidden', 'hidden-line-hidden');
  });

  // re-show all hidden line widgets
  const unhiddenRanges = codeElement.querySelectorAll('.unhidden-range');
  unhiddenRanges.forEach(range => {
    range.classList.remove('unhidden-range');
  });

  // hide the re-hide button
  preElement.classList.remove('has-unhidden-lines');
  const groupHeader = getGroupHeader(preElement);
  if (groupHeader) {
    groupHeader.classList.remove('has-unhidden-lines');
  }

  if (settings) {
    reassignFadeOutClasses(preElement, settings);
  }
}// rehideAllLines

export function reassignFadeOutClasses(preElement: HTMLElement, settings: PluginSettings) {
  const isFullyCollapsed = preElement.classList.contains('codeblock-customizer-codeblock-collapsed');
  const isSemiCollapsed = preElement.classList.contains('codeblock-customizer-codeblock-semi-collapsed');

  if (!isFullyCollapsed && !isSemiCollapsed) {
    return;
  }

  const semiFold = settings.semiFold.enableSemiFold;
  if (!semiFold) {
    return;
  }

  const codeElements = preElement.querySelector('code:not(.codeblock-customizer-hidden-code)');
  let allLines: Element[] = [];
  let visibleLines: Element[] = [];
  if (codeElements) {
    allLines = Array.from(codeElements.children);
    visibleLines = allLines.filter(child => !child.classList.contains('codeblock-customizer-cmdoutput-line') && !child.classList.contains('hidden-line-hidden'));
  }

  const visibleLinesThreshold = settings.semiFold.visibleLines;
  const canSemiFold = visibleLines.length >= visibleLinesThreshold + fadeOutLineCount;

  let header = preElement.querySelector('.codeblock-customizer-header-container, .codeblock-customizer-header-container-specific');
  if (preElement.classList.contains('codeblock-customizer-grouped')) {
    const groupedHeader = getGroupHeader(preElement);
    if (groupedHeader) {
      header = groupedHeader;
    }
  }

  const collapseIcon = header?.querySelector(".codeblock-customizer-header-collapse") as HTMLElement;
  const collapseStyle = settings.header.collapseIconStyle;

  // remove existing fade-out classes and buttons
  for (const line of allLines) {
    for (let i = 0; i < fadeOutLineCount; i++) {
      line.classList.remove(`codeblock-customizer-fade-out-line${i}`);
    }
    line.classList.remove('codeblock-customizer-fade-out-line-hide');

    const uncollapseBtn = line.querySelector('.codeblock-customizer-uncollapse-code');
    if (uncollapseBtn) {
      uncollapseBtn.remove();
    }
  }

  if (canSemiFold && isFullyCollapsed) {
    // switch from fully-folded to semi-folded
    preElement.classList.remove('codeblock-customizer-codeblock-collapsed');
    preElement.classList.add('codeblock-customizer-codeblock-semi-collapsed');
    if (header) {
      header.classList.remove('collapsed');
      header.classList.add('semi-collapsed');
    }
  } else if (!canSemiFold && isSemiCollapsed) {
    // switch from semi-folded to fully-folded
    preElement.classList.remove('codeblock-customizer-codeblock-semi-collapsed');
    preElement.classList.add('codeblock-customizer-codeblock-collapsed');
    if (header) {
      header.classList.remove('semi-collapsed');
      header.classList.add('collapsed');

      const icons = getCollapseIcons(collapseStyle);
      setIcon(collapseIcon, icons.collapsed);
    }
  }
  updateEmbedFoldClass(preElement);

  // reassign fade-out classes
  const isNowSemiCollapsed = preElement.classList.contains('codeblock-customizer-codeblock-semi-collapsed');
  if (isNowSemiCollapsed) {
    for (let currentVisibleLineIndex = 0; currentVisibleLineIndex < visibleLines.length; currentVisibleLineIndex++) {
      const line = visibleLines[currentVisibleLineIndex];
      const visualLineNumber = currentVisibleLineIndex + 1;

      if (visualLineNumber > visibleLinesThreshold && visualLineNumber <= visibleLinesThreshold + fadeOutLineCount) {
        const fadeOutLineIndex = visualLineNumber - visibleLinesThreshold - 1;
        line.classList.add(`codeblock-customizer-fade-out-line${fadeOutLineIndex}`);

        if (fadeOutLineIndex === fadeOutLineCount - 1) {
          const uncollapseButton = createUncollapseCodeButton();
          uncollapseButton.addEventListener("click", handleUncollapseClick);
          line.appendChild(uncollapseButton);
        }
      }

      if (visualLineNumber > visibleLinesThreshold + fadeOutLineCount) {
        line.classList.add('codeblock-customizer-fade-out-line-hide');
      }
    }
  }
}// reassignFadeOutClasses

type AnnotationResult = { lineContent: string; annotationData: { type: string; content: string; title?: string } | null; lineElement?: HTMLElement };

function processAnnotations(htmlLines: string[], isPrinting: boolean, plugin: CodeBlockCustomizerPlugin): AnnotationResult[] {
  const results: AnnotationResult[] = htmlLines.map(lineContent => ({ lineContent, annotationData: null }));

  const commentLineIndexes = htmlLines.flatMap((line, index) => line.includes('comment') ? [index] : []);
  const parsedLines = parseTrustedHtmlBatch(commentLineIndexes.map(index => htmlLines[index]));
  commentLineIndexes.forEach((lineIndex, i) => {
    const tempDiv = createDiv();
    tempDiv.appendChild(parsedLines[i]);
    results[lineIndex] = { ...processLineAnnotation(tempDiv, isPrinting, plugin), lineElement: tempDiv };
  });

  return results;
}// processAnnotations

function processLineAnnotation(tempDiv: HTMLElement, isPrinting: boolean, plugin: CodeBlockCustomizerPlugin): AnnotationResult {
  let annotationData: { type: string; content: string; title?: string } | null = null;

  const commentElement = tempDiv.querySelector<HTMLElement>('span.token.comment');

  if (commentElement && commentElement.textContent) {
    const rawCommentText = commentElement.textContent;
    let cleanedText = rawCommentText.replace(/^\s*\/\*!?/, '').replace(/\*\/$/, '').trim();
    cleanedText = cleanedText.replace(/^\s*(?:\/\/|#|--)\s*/, '').trim();

    const explicitMatch = cleanedText.match(ANNOTATION_PATTERN);

    let type: string | undefined;
    let content: string | undefined;
    let title: string | undefined;
    let isRegularComment = false;

    if (explicitMatch && explicitMatch.groups) {
      type = explicitMatch.groups.type.toLowerCase();
      content = explicitMatch.groups.content.trim();
      title = explicitMatch.groups.title?.trim();
    } else if (plugin.settings.pluginSettings.annotations.convertAllComments) {
      type = 'note';
      content = cleanedText;
      isRegularComment = true;
    }

    if (type && content && content.length > 0) {
      annotationData = { type, content, title };
      commentElement.classList.add('codeblock-customizer-annotation-source-comment');
      if (isRegularComment) {
        // regular comments are always copied, even if "Exclude annotations from copying" is enabled
        commentElement.dataset.cbcRegularComment = 'true';
      }

      if (commentElement.textContent) {
        commentElement.setAttribute('data-cbc-comment', commentElement.textContent);
      }
      const printAsComments = plugin.settings.pluginSettings.printing.printAnnotationsAsComments;
      if (!isPrinting || !printAsComments) {
        commentElement.textContent = '';
      }
    }
  }
  return { lineContent: tempDiv.innerHTML, annotationData };
}// processLineAnnotation

function getLineClass(visualLineNumber: number, displayedLineNumber: number, caseInsensitiveLineText: string, rules: HighlightRules, settings: PluginSettings, useSemiFold: boolean, fadeOutLineIndex: number, isHidden: boolean = false) {
  let lineClasses: string;
  let uncollapseButton: HTMLElement | null = null;
  let updatedFadeOutLineIndex = fadeOutLineIndex;

  const result = isLineHighlighted(displayedLineNumber, caseInsensitiveLineText, rules);
  if (result.isHighlighted) {
    if (result.color) {
      lineClasses = `codeblock-customizer-line-highlighted-${result.color.replace(/\s+/g, '-').toLowerCase()}`;
    } else {
      lineClasses = `codeblock-customizer-line-highlighted`;
    }
  } else {
    lineClasses = `codeblock-customizer-line`;
  }

  if (!isHidden && useSemiFold && visualLineNumber > settings.semiFold.visibleLines && fadeOutLineIndex < fadeOutLineCount) {
    lineClasses += ` codeblock-customizer-fade-out-line${fadeOutLineIndex}`;
    updatedFadeOutLineIndex++;
    if (fadeOutLineIndex === fadeOutLineCount - 1) {
      uncollapseButton = createUncollapseCodeButton();
    }
  }

  if (!isHidden && useSemiFold && visualLineNumber > settings.semiFold.visibleLines + fadeOutLineCount) {
    lineClasses += ` codeblock-customizer-fade-out-line-hide`;
  }

  return { lineClasses: lineClasses.trim(), uncollapseButton, updatedFadeOutLineIndex };
}// getLineClass

function findHighlightRanges(fullText: string, from: string, to: string, occurrences: number[] = []): { from: number, to: number }[] {
  const ranges: { from: number, to: number }[] = [];

  if (!from && !to) { // neither is specified -> highlight entire line
    const trimmedText = fullText.trim();
    if (trimmedText.length > 0) {
      const start = fullText.indexOf(trimmedText);
      const end = start + trimmedText.length;
      ranges.push({ from: start, to: end });
    }
    return filterOccurrences(ranges, occurrences);
  }

  const fromPattern = from ? escapeRegex(from) : '^';
  const toPattern = to ? escapeRegex(to) : '$';

  if (from && to) { // from and to are specified
    const fromRegex = new RegExp(fromPattern, 'gi');
    const toRegex = new RegExp(toPattern, 'gi');

    const fromMatches: { index: number, length: number }[] = [];
    const toMatches: { index: number, length: number }[] = [];
    let match;
    while ((match = fromRegex.exec(fullText)) !== null) {
      if (match.index === fromRegex.lastIndex) fromRegex.lastIndex++;
      fromMatches.push({ index: match.index, length: match[0].length });
    }

    while ((match = toRegex.exec(fullText)) !== null) {
      if (match.index === toRegex.lastIndex) toRegex.lastIndex++;
      toMatches.push({ index: match.index, length: match[0].length });
    }

    for (const fromMatch of fromMatches) {
      // search for "to" after the end of "from" (same as in editor mode), otherwise "to" could match inside "from"
      const nextToMatch = toMatches.find(toMatch => toMatch.index >= fromMatch.index + fromMatch.length);

      if (nextToMatch) {
        const range = { from: fromMatch.index, to: nextToMatch.index + nextToMatch.length };
        ranges.push(range);
      }
    }
  } else if (from) { // from is specified -> highlight to end
    if (occurrences.length > 0) {
      const fromOnlyRegex = new RegExp(fromPattern, 'gi');
      let match;
      while ((match = fromOnlyRegex.exec(fullText)) !== null) {
        if (match.index === fromOnlyRegex.lastIndex) fromOnlyRegex.lastIndex++;
        ranges.push({ from: match.index, to: fullText.length });
      }
    } else {
      const regex = new RegExp(fromPattern + '([\\s\\S]*?)$', 'gi');
      let match;
      if ((match = regex.exec(fullText)) !== null) {
        ranges.push({ from: match.index, to: match.index + match[0].length });
      }
    }
  } else { // to is specified -> highlight from start
    if (occurrences.length > 0) {
      const toOnlyRegex = new RegExp(toPattern, 'gi');
      let match;
      while ((match = toOnlyRegex.exec(fullText)) !== null) {
        if (match.index === toOnlyRegex.lastIndex) toOnlyRegex.lastIndex++;
        ranges.push({ from: 0, to: match.index + match[0].length });
      }
    } else {
      const regex = new RegExp('^([\\s\\S]*?)' + toPattern, 'gi');
      let match;
      if ((match = regex.exec(fullText)) !== null) {
        ranges.push({ from: match.index, to: match.index + match[0].length });
      }
    }
  }

  return filterOccurrences(ranges, occurrences);
}// findHighlightRanges

function parseInput(input: string, sourcePath: string, plugin: CodeBlockCustomizerPlugin): string {
  if (input === "") {
    return input;
  }

  if (!input.includes('[[') && !input.includes('](') && !input.includes('http')) {
    return input;
  }

  // #98
  const placeholder = '\u200B'; // Zero-width space
  const inputWithPlaceholders = input.replace(/(^\s{1,3})/gm, (match) => placeholder.repeat(match.length));

  const parser = new DOMParser();
  const doc = parser.parseFromString(inputWithPlaceholders, 'text/html');
  const elementsWithClass = Array.from(doc.getElementsByClassName('comment'));
  const regex = new RegExp(LINK_REGEX.source, LINK_REGEX.flags);

  elementsWithClass.forEach((element: Element) => {
    const textContent = element.textContent || '';
    let lastIndex = 0;
    let match;

    const fragment = createFragment();

    while ((match = regex.exec(textContent)) !== null) {
      const textBeforeMatch = textContent.slice(lastIndex, match.index);
      fragment.appendChild(activeDocument.createTextNode(textBeforeMatch));

      const span = createSpan({ cls: "codeblock-customizer-link" });
      const component = new Component();
      component.load();
      void MarkdownRenderer.render(plugin.app, match[0], span, sourcePath, component).finally(() => component.unload());
      fragment.appendChild(span);

      lastIndex = match.index + match[0].length;
    }

    const textAfterLastMatch = textContent.slice(lastIndex);
    fragment.appendChild(activeDocument.createTextNode(textAfterLastMatch));

    element.textContent = '';
    element.appendChild(fragment);
  });

  const output = new XMLSerializer().serializeToString(doc);
  return output.replace(new RegExp(placeholder, 'g'), ' ');
}// parseInput

function handleClick(event: Event) {
  const collapseIcon = event.currentTarget as HTMLElement;
  if (!collapseIcon)
    return;

  const codeElement = getCodeElementFromCollapseIcon(collapseIcon);
  if (!codeElement)
    return;

  const collapseIconParent = getParentWithClassStartingWith(collapseIcon, "codeblock-customizer-line");
  if (!collapseIconParent)
    return;
  collapseIconParent.classList.toggle("codeblock-customizer-lines-below-collapsed");
  updateEmbedFoldClass(collapseIconParent);

  const clickedIndentLevel = parseInt(collapseIconParent.getAttribute('indentlevel') || "");
  const codeLines = Array.from(codeElement.querySelectorAll('[class^="codeblock-customizer-line"]'));

  let lessEqualIndent = false;
  let startPosReached = false;
  let startPosLineId = -1;
  const lines: { element: HTMLElement; lineCount: number }[] = [];
  let lineCount = 0;
  for (const line of codeLines) {
    if (line.getAttribute('indentlevel') === null)
      continue;

    if (collapseIconParent === line) {
      startPosReached = true;
      startPosLineId = lineCount;
    }

    const lineIndentLevel = parseInt(line.getAttribute('indentlevel') || "");
    if (lineIndentLevel > clickedIndentLevel && startPosReached) {
      lines.push({ element: line as HTMLElement, lineCount });
      lessEqualIndent = true;
    } else if (lessEqualIndent && lineIndentLevel <= clickedIndentLevel) {
      break;
    }
    lineCount++;
  }

  if (collapseIconParent.classList.contains("codeblock-customizer-lines-below-collapsed")) {
    setIcon(collapseIcon, "chevron-right");
    for (const line of lines) {
      const lineTextEl = collapseIconParent.querySelector('.codeblock-customizer-line-text');
      if (lineTextEl) {
        const foldPlaceholder = createSpan({ text: "…", cls: 'codeblock-customizer-foldPlaceholder' });
        const existingFoldPlaceholder = lineTextEl.querySelector('.codeblock-customizer-foldPlaceholder');
        if (!existingFoldPlaceholder) {
          lineTextEl.appendChild(foldPlaceholder);
        }
      }
      line.element.classList.add('codeblock-customizer-line-hidden');
      if (line.element.getAttribute('collapsedBy') === null)
        line.element.setAttribute('collapsedBy', startPosLineId.toString());
    }
  } else {
    setIcon(collapseIcon, "chevron-down");
    for (const line of lines) {
      if (parseInt(line.element.getAttribute("collapsedBy") || "") === startPosLineId) {
        line.element.classList.remove('codeblock-customizer-line-hidden');
        line.element.removeAttribute('collapsedBy');
        const lineTextEl = collapseIconParent.querySelector('.codeblock-customizer-line-text');
        if (lineTextEl) {
          const existingFoldPlaceholder = lineTextEl.querySelector('.codeblock-customizer-foldPlaceholder');
          if (existingFoldPlaceholder) {
            existingFoldPlaceholder.remove();
          }
        }
      }
    }
  }
}// handleClick

function getCodeElementFromCollapseIcon(collapseIcon: HTMLElement): HTMLElement | null {
  let parentElement = collapseIcon.parentElement;
  while (parentElement) {
    if (parentElement.classList.contains('codeblock-customizer-pre')) {
      const codeElement = parentElement.querySelector('code:not(.codeblock-customizer-hidden-code)');
      if (codeElement) {
        return codeElement as HTMLElement;
      }
    }
    parentElement = parentElement.parentElement;
  }
  return null;
}// getCodeElementFromCollapseIcon

function getParentWithClassStartingWith(element: HTMLElement, classNamePrefix: string) {
  let parent = element.parentElement;
  while (parent) {
    const classList = parent.classList;
    if (classList && Array.from(classList).some((className) => className.startsWith(classNamePrefix))) {
      const indentLevel = parent.getAttribute('indentlevel');
      if (indentLevel !== null) {
        return parent;
      }
    }
    parent = parent.parentElement;
  }
  return null;
}// getParentWithClassStartingWith

function handleUncollapseClick(event: Event) {
  const button = event.target as HTMLElement;

  const codeElement = button.parentElement?.parentElement;
  if (!codeElement) {
    return;
  }

  const pre = button.closest<HTMLElement>('pre.codeblock-customizer-pre');
  if (!pre) {
    return;
  }

  let header: HTMLElement | null;
  if (pre.classList.contains("displayedInGroup")) {
    header = getGroupHeader(pre);
  } else {
    // ungrouped code blocks
    header = pre.querySelector('.codeblock-customizer-header-container, .codeblock-customizer-header-container-specific');
  }

  header?.dispatchEvent(new Event(UNCOLLAPSE_EVENT));
}// handleUncollapseClick

export function setPreHeaderClasses(preElement: HTMLElement, header: HTMLElement | null) {
  preElement.classList.remove('has-header-default', 'has-header-specific', 'has-header-lang', 'has-header-nocollapse');
  if (!header) {
    return;
  }

  const isSpecific = header.classList.contains('codeblock-customizer-header-container-specific');
  preElement.classList.add(isSpecific ? 'has-header-specific' : 'has-header-default');

  if (!isSpecific && header.querySelector('.codeblock-customizer-header-language-tag')) {
    preElement.classList.add('has-header-lang');
  }

  if (header.classList.contains('noCollapseIcon')) {
    preElement.classList.add('has-header-nocollapse');
  }
}// setPreHeaderClasses

export function toggleFold(pre: HTMLElement, collapseIcon: HTMLElement | null, toggleClass: string, style: CollapseIconStyle = CollapseIconStyle.Chevrons) {
  const icons = getCollapseIcons(style);
  if (collapseIcon) {
    setIcon(collapseIcon, pre?.classList.contains(toggleClass) ? icons.uncollapsed : icons.collapsed);
  }
  pre?.classList.toggle(toggleClass);
  updateEmbedFoldClass(pre);
}// toggleFold

export function updateBeforeOutputClass(preParent: HTMLElement | null) {
  if (!preParent?.classList.contains('codeblock-customizer-pre-parent')) {
    return;
  }

  const isOutput = (el: Element | null) => !!el?.classList.contains('codeblock-customizer-pre-parent') && !!el.querySelector(':scope > pre.is-output');
  const isGrouped = (el: Element | null) => !!el?.querySelector(':scope > pre.displayedInGroup');
  const setBeforeOutput = (el: Element | null, value: boolean) => {
    let current = el;
    while (current?.classList.contains('codeblock-customizer-pre-parent')) {
      current.toggleClass('is-before-output', value);
      const previous = current.previousElementSibling;
      if (!isGrouped(current) || !isGrouped(previous)) {
        break;
      }
      current = previous;
    }
  };

  setBeforeOutput(preParent.previousElementSibling, isOutput(preParent));
  setBeforeOutput(preParent, isOutput(preParent.nextElementSibling));
}// updateBeforeOutputClass

export function updateEmbedFoldClass(el: HTMLElement | null) {
  const section = el?.closest<HTMLElement>('.markdown-embed .markdown-preview-view .markdown-preview-section');
  if (!section) {
    return;
  }
  
  const hasFoldedBlock = !!section.querySelector('.codeblock-customizer-pre-parent') && !!section.querySelector('.codeblock-customizer-codeblock-collapsed, .codeblock-customizer-lines-below-collapsed');
  section.toggleClass('has-folded-codeblock', hasFoldedBlock);
}// updateEmbedFoldClass

function extractCodeBlocks(lines: string[], options: ExtractionOptions = {}): CodeBlockData[] {
  if (!lines || !Array.isArray(lines)) {
    return [];
  }

  if (options.handleIndentedBlocks) {
    const firstNonEmptyLine = lines.find(line => line.trim() !== '');
    if (firstNonEmptyLine) {
      const isIndentedLine = firstNonEmptyLine.startsWith('    ') || firstNonEmptyLine.startsWith('\t');
      const isFenceLine = firstNonEmptyLine.trim().startsWith('```') || firstNonEmptyLine.trim().startsWith('~~~');
      if (isIndentedLine && !isFenceLine) {
        return [{
          firstLine: '```',
          contentLines: lines,
          startLine: 0,
          endLine: lines.length - 1,
          isIndentedBlock: true
        }];
      }
    }
  }

  const results: CodeBlockData[] = [];
  let inCodeBlock = false;
  let openingFenceCount = 0;
  let openingFenceChar: '`' | '~' | null = null;
  let startLine = -1;
  let firstLine = '';

  const startingIndex = options.skipFirstLine ? 1 : 0;

  for (let i = startingIndex; i < lines.length; i++) {
    const lineContent = lines[i] ?? "";
    let trimmedLine = lineContent.trim();

    if (options.stripCalloutMarkers) {
      trimmedLine = removeCharFromStart(trimmedLine, ">");
    }

    const fenceMatch = trimmedLine.match(/^(?:`|~){3,}/);

    if (fenceMatch) {
      const fence = fenceMatch[0];
      const char = fence[0] as '`' | '~';
      const count = fence.length;

      if (!inCodeBlock) {
        // the info string of a backtick fence can't contain backticks (```f``` is inline code)
        if (char === '`' && trimmedLine.slice(count).includes('`')) {
          continue;
        }
        inCodeBlock = true;
        openingFenceChar = char;
        openingFenceCount = count;
        startLine = i;
        firstLine = trimmedLine;
      } else if (char === openingFenceChar && (options.allowLongerClosingFence ? count >= openingFenceCount : count === openingFenceCount)) {
        const endLine = i;
        let contentLines = lines.slice(startLine, endLine + 1);

        if (options.stripCalloutMarkers) {
          contentLines = contentLines.map(line => line.replace(/^(\s*>\s*)+/, ''));
        }

        results.push({ firstLine: firstLine, contentLines: contentLines, startLine: startLine, endLine: endLine });

        inCodeBlock = false;
        openingFenceChar = null;
        openingFenceCount = 0;
        startLine = -1;
        firstLine = '';
      }
    }
  }

  // Handle an unclosed code block at the end of the file
  if (inCodeBlock && !options.skipFirstLine) {
    const endLine = lines.length - 1;
    let contentLines = lines.slice(startLine, endLine + 1);

    if (options.stripCalloutMarkers) {
      contentLines = contentLines.map(line => line.replace(/^(\s*>\s*)+/, ''));
    }
    results.push({ firstLine: firstLine, contentLines: contentLines, startLine: startLine, endLine: endLine });
  }

  return results;
}// extractCodeBlocks

export function extractCodeBlocksFromCallout(lines: string[]): CodeBlockData[] {
  return extractCodeBlocks(lines, { stripCalloutMarkers: true });
}// extractCodeBlocksFromCallout

export function extractCodeBlocksFromAdmonition(lines: string[]): CodeBlockData[] {
  return extractCodeBlocks(lines, { skipFirstLine: true, allowLongerClosingFence: true }).flatMap(block =>
    /^(?:`{3,}|~{3,})\s*ad-\S/.test(block.firstLine)
      ? extractCodeBlocksFromAdmonition(block.contentLines).map(inner => ({ ...inner, startLine: inner.startLine + block.startLine, endLine: inner.endLine + block.startLine }))
      : [block]);
}// extractCodeBlocksFromAdmonition

export function extractCodeBlocksFromSection(lines: string[]): CodeBlockData[] {
  return extractCodeBlocks(lines, { stripCalloutMarkers: true, handleIndentedBlocks: true });
}// extractCodeBlocksFromSection

export function getBlockLine(sectionLineStart: number, block: CodeBlockData): number {
  return sectionLineStart + (block.firstLineOffset ?? block.startLine);
}// getBlockLine

// the code lines of an HTML code block are taken from the rendered element, and wrapped in fence lines like the lines of a fenced code block
// the code is taken from the source, not from the rendered element (which might be already processed, e.g. when rerendering)
export function getHtmlCodeBlockData(block: HtmlCodeBlock, getLine: (index: number) => string): CodeBlockData {
  const sourceLines: string[] = [];
  
  for (let i = block.codeOpenLine; i <= block.codeCloseLine; i++) {
    sourceLines.push(getLine(i));
  }

  const codeLines = getHtmlCodeBlockCode(sourceLines).split('\n');

  return {
    firstLine: block.firstLine,
    contentLines: [block.firstLine, ...codeLines, '```'],
    startLine: block.preStartLine,
    endLine: block.preEndLine,
    isHtmlBlock: true,
    firstLineOffset: block.codeOpenLine
  };
}// getHtmlCodeBlockData

// removes what Obsidian would not render for a fenced code block (whitespace between <pre> and <code> (when they are on separate lines), and the newline after <code> and before </code>)
export function prepareHtmlCodeElement(preElement: HTMLElement, codeElement: HTMLElement) {
  for (const node of Array.from(preElement.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '') {
      node.remove();
    }
  }

  if (codeElement.querySelector('[class*="codeblock-customizer-line"]')) {
    return;
  }

  const textNodes: Text[] = [];
  const walker = activeDocument.createTreeWalker(codeElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.data.length > 0) {
      textNodes.push(node);
    }
  }

  if (textNodes.length === 0) {
    return;
  }

  const first = textNodes[0];
  first.data = first.data.replace(/^\r?\n/, '');
  const last = textNodes[textNodes.length - 1];
  last.data = last.data.replace(/\r?\n$/, '');
}// prepareHtmlCodeElement
