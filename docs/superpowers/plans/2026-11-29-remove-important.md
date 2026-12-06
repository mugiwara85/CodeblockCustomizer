# Remove `!important` from styles.css Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run lint:scanner` reports 0 `declaration-no-important` warnings (150 today) and nothing renders differently.

**Architecture:** Every batch takes the `!important` off a group of SCSS files. A computed-style snapshot, taken in Obsidian before and after, shows exactly which declarations actually needed it. Only those get their precedence back, and the cheapest technique that works is used (listed below). No `!important` is fixed by guessing.

**Tech Stack:** SCSS (`src/css/*.scss`, compiled by `npm run css` into `styles.css`), stylelint scanner config `.stylelintrc.scanner.json`, the Obsidian DevTools console.

**Spec:** the user's request: clear the scanner's `!important` warnings so the Obsidian community scorecard stops showing "Review: Caution", without breaking anything.

## Facts established before planning

- `npm run lint:scanner` gives 156 warnings: 150 `declaration-no-important`, 5 `color-named`, and 1 `plugin/no-unsupported-browser-features` (`text-indent`). `npm run lint` (ESLint) is already clean.
- The scanner config has `"ignoreDisables": true`, so `/* stylelint-disable */` comments do nothing.
- The scanner reads `styles.css` only. The CSS generated at runtime in `src/Utils.ts` and `src/SyntaxThemeUtils.ts` (an adopted stylesheet) is not scanned. It keeps its `!important`.
- `body.codeblock-customizer` is always present while the plugin is loaded (`src/main.ts:89`, `src/main.ts:684`, `src/Utils.ts:1043`). `src/css/core.scss:2` already uses it to out-rank themes.
- Count per file: code-block 41, inline-code 36, folding 15, header 15, line-numbers 11, execute-code 8, core 5, highlighting 5, icons 5, prism-editor 3, reading-view 3, settings 3, buttons 2.
- The scorecard rubric is not public. The page shows "Health: Excellent / Review: Caution" and gives no thresholds. Zero warnings is the only target that is certain to be enough.

## Precedence techniques (use the first one that works, per declaration)

1. **Delete.** The snapshot diff is empty, so nothing was competing.
2. **Scope with `body.codeblock-customizer`.** Prefix the selector with it, nested the way `core.scss:3` does. If a theme selector still wins, repeat one of the rule's own classes (`.x.x`).
3. **Override the variable, not the property.** Use this when the competitor is a theme `!important` that reads a variable. This is the existing Minimal pattern in `code-block.scss:82-110` (`--line-width`, `--max-width`, `--content-margin`).
4. **Competitor is an inline `style=`.** If plugin TS sets it, change the TS to set a CSS variable or a class instead. If CodeMirror or Obsidian sets it, **stop and ask the user**. The only option left is `el.style.setProperty(…, "important")` (as `ReadingViewUtils.ts:308` does), and that is the user's call.
5. **Competitor is a generated `!important` rule (Utils.ts).** **Stop and ask the user.** The options are: drop `!important` from that generated rule too, or narrow the generated selector with `:not(...)`.

## Global Constraints

- Never commit or offer to commit. The user commits.
- Do not move static CSS into TS or JS to hide it from the scanner, and do not add `stylelint-disable` comments.
- Do not change the `!important` inside `src/Utils.ts` or `src/SyntaxThemeUtils.ts` unless technique 5 has been approved.
- Edit `src/css/*.scss` only, never `styles.css` directly. Rebuild with `npm run build`.
- Each batch ends with a test note in the scratchpad. It gives the settings for each section, plus "Before:" and "After:" lines.
- Keep the Obsidian window the same size for every snapshot, because px widths are captured.

## Review Focus

The snapshot can't see these, so each batch checks them by hand. Each one is also in that batch's test note.

1. **Generated `!important` now always beats the static rule.** Once a static rule loses `!important`, any generated `!important` rule wins outright. Example: an active line that also has an alternate highlight colour. Today the static active-line colour wins on specificity (`highlighting.scss:17`). After the change, the generated alt-highlight background would win. The cursor-A fixture covers this case.
2. **Inline code while the cursor is inside it.** The editor's formatting spans (`inline-code.scss:15-50`) only exist then. The cursor-B fixture covers it.
3. **Hover-only rules:** the HTML embed hover shadow (`core.scss:34`), and buttons or the copy button shown on hover. Check by hand.
4. **Print / PDF export** (`.print` rules, page breaks). Do one PDF export of the fixture note per batch and compare it with the old build.
5. **Themes outside the snapshot set, and mobile.** These are accepted risk. They are listed so the user knows.

---

### Task 0: Snapshot tool, fixture note, baseline

**Files:**
- Create: `tools/css-snapshot.js`. Pasted into the Obsidian DevTools console. Not bundled, because esbuild only follows `src/main.ts`.
- Create: `tools/diff-snapshots.mjs`
- Create: `CBC important fixture.md` in the user's test vault

**Interfaces:**
- Produces: `await cbcSnapshot()`, which copies a JSON string `{ "<theme>|<view>|<cursor>|<index>:<TAG>.<sorted.classes><pseudo>": { "<prop>": "<computed value>" } }` to the clipboard.
- Produces: `node tools/diff-snapshots.mjs <before.json> <after.json>`, which prints one `key  prop  before -> after` line per difference and exits 1 if there are any.

- [ ] **Step 1: Write the fixture note.** One section per feature that has `!important` in it: plain block, line numbers on and off, nowrap with scroll, collapsed, semi-collapsed, grouped blocks, `output` block, prompt block with output, line jumps, hidden lines, highlighted line plus alternate-colour highlight, an HTML `<pre><code>` block, a code block inside a list, a header with language icon and name, inline code (plain, `{lang}`, highlighted), and an Execute Code block (if that plugin is installed). Mark two lines with the text `CURSOR-A` (a line inside an alt-highlighted code line) and `CURSOR-B` (inside an inline code span).

- [ ] **Step 2: Write `cbcSnapshot()` in `tools/css-snapshot.js`.**
  Loop over themes `["", "Minimal", "Things", "Blue Topaz"]` (the themes the SCSS comments name) with `app.customCss.setTheme(name)`. Then loop over views: reading (`mode: "preview"`), live preview (`mode: "source", source: false`) and source (`source: true`), using `leaf.setViewState`. Then over cursors A and B, using `editor.setCursor` on the line containing the marker. Cursors apply to the editor views only. Wait 1000 ms after each switch. Collect from `.workspace-leaf.mod-active .view-content` with selector `[class*="codeblock-customizer"], [class*="cbc-"], .HyperMD-codeblock, .cm-inline-code, .cm-formatting-code, .code-block-flair, .copy-code-button, .cm-active, .cm-selectionMatch, .indented-line, .cm-sizer, .cm-contentContainer, .cm-content, pre, code`. Capture the element itself plus `::before` and `::after`, but skip pseudos whose `content` is `none`. Properties to read: every property that appears with `!important` in `src/css`: `display position float left top width min-width max-width min-height box-sizing margin-* padding-* border-*-radius border-top-style border-top-width background-color background-image color box-shadow white-space overflow-x overflow-wrap font-size align-items justify-content align-self content visibility`. At the end, restore the user's original theme.

- [ ] **Step 3: Write `tools/diff-snapshots.mjs`** to the interface above.

- [ ] **Step 4: Self-check the tool.** Take two snapshots back to back with no change in between, then diff them. Expected: no output, exit 0. If there are differences, the snapshot isn't deterministic yet (timing, cursor). Fix that before going on.

- [ ] **Step 5: Baseline.** Run `npm run build` on the current `master` and reload the plugin. Save the `cbcSnapshot()` output as `baseline.json` in the scratchpad.

### Tasks 1–5: one batch per file group (same loop each time)

| Task | Files | Count | Specific risk to check |
|---|---|---|---|
| 1 | icons, buttons, settings, reading-view, prism-editor, core | 21 | `prism-editor` `color: inherit` against the generated language text colour (`Utils.ts:864`). `core.scss:70` `.indented-line left` against Minimal's generated `!important` (`Utils.ts:907`). |
| 2 | line-numbers, execute-code, highlighting | 24 | Review Focus 1. Execute Code plugin output. |
| 3 | header, folding | 30 | Collapsed and semi-collapsed blocks. Folding gutter shadows in `color-mix`. |
| 4 | code-block | 41 | Minimal/Blue Topaz expand width (`code-block.scss:94-110`). nowrap prompt output. Print. |
| 5 | inline-code | 36 | Review Focus 2. Header lines with inline code (`inline-code.scss:97`). |

**Steps for each batch:**

- [ ] **Step 1:** In the batch's files, delete every ` !important`.
- [ ] **Step 2:** Run `npm run build` and reload the plugin, then run `cbcSnapshot()` and save the output as `batchN.json`.
- [ ] **Step 3:** Run `node tools/diff-snapshots.mjs baseline.json batchN.json`. Expected: a list of differences.
- [ ] **Step 4:** For each difference, find the declaration that produced it and apply the first technique that works from "Precedence techniques". If technique 4 or 5 applies, stop and ask the user.
- [ ] **Step 5:** Repeat Steps 2–4 until the diff prints nothing and exits 0.
- [ ] **Step 6:** Run `npm run lint:scanner`. Expected: no `declaration-no-important` warnings left in the lines that come from this batch's files. Also run `npm run lint:css`: no new errors.
- [ ] **Step 7:** Write the batch test note in the scratchpad, covering the Review Focus items for this batch. The user tests the old build, then the new one.

### Task 6: The other 6 scanner warnings

**Files:** find the source of each with `grep -n "white\|cyan\|cadetblue\|black\|gray" src/css/*.scss` (in `styles.css` they are lines 283, 761, 1988, 2689, 3317). The 3317 one is in `pickr.scss`.

- [ ] **Step 1:** Replace each named colour with its hex value (`white` → `#fff`, `black` → `#000`, `gray` → `#808080`, `cyan` → `#0ff`, `cadetblue` → `#5f9ea0`). In the data-URI SVG, `fill="white"` becomes `fill="%23fff"`.
- [ ] **Step 2:** Run `npm run lint:scanner`. Expected: only the `text-indent` warning is left (`code-block.scss`, nowrap fence line). It is a false positive about partial support for the `each-line` and `hanging` keywords, which the plugin doesn't use. It can't be disabled. Leave it unless the scorecard still shows Caution after release.
- [ ] **Step 3:** Diff the snapshot against the baseline. Expected: empty, because colours are identical.

### Task 7: Release check

- [ ] **Step 1:** Run `npm run lint:scanner`. Expected: `1 problem (0 errors, 1 warning)`, the `text-indent` one.
- [ ] **Step 2:** After the user releases, check the scorecard. If it still shows Caution, `!important` wasn't the deciding factor. Look at the scorecard's details next, not at more CSS.
