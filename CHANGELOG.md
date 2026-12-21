# Changelog

## 1.5.3 (2026.12.21)

### BugFix

- Unwrapped lines got a huge height in popped out windows (#191)
- Grouped code blocks were displayed without tabs in reading view, if the pane was not active (e.g. after loading a workspace layout)
- The `unfold` parameter was ignored by "Auto semi-fold long code blocks"
- Code blocks with a saved fold state stayed folded without a header, if the header was not displayed anymore (e.g. after disabling "Always display codeblock language")
- Slow scrolling in editing mode, when semi-folded code blocks were visible

## 1.5.2 (2026.12.07)

### Modified

- Removed all `:has()` from CSS to improve the Obsidian community review score
- Removed almost every CSS `!important` flag

### BugFix

- Annotation types are not case sensitive anymore (`NOTE` vs `note`)
- In reading view, the buttons overlapped the "Plain text" language tag on code blocks without a language when "Always display codeblock language" or "Always display codeblock icon" was enabled
- Smaller CSS fixes in multiple themes

## 1.5.1 (2026.11.29)

### Modified

- Generated styles are no longer added as a `<style>` element (required by the Obsidian community review). This should not change how anything looks
- Required minimum Obsidian version increased to 1.6.5 from 1.4.4

## 1.5.0 (2026.11.29)

### New

- `expand` parameter: Expands code blocks to the full width when readable line length is enabled (#161)
- Text styling for highlighted lines and inline code: text color, bold, italic, underline, strikethrough and font family. Highlighted text can also be set to subscript (#162)
- Line and text highlight in inline code, e.g. `{python hl} code`, `{info} code`, `{js hlt:word} code` or `{js infot:word} code` (#162)
- Added option to disable syntax highlighting in editing mode (#164)
- Added support for HTML code blocks (`<pre><code class="language-xxx">`) and inline code (`<code>`). Parameters can be set in the `data-cbc` attribute (#167)
- Syntax themes are applied to inline code as well (#168)
- Complete SVG files can be used for custom SVGs. Removing the `<svg>` tag is not necessary anymore (#175)
- Added option to specify "Additional Execute Code languages" for forks of Execute Code that support more languages (#181)

### Modified

- Parameter values can contain the other type of quote (e.g. `title:"It's mine"`) and multiple quoted values can be given for a parameter (e.g.: `hlt:"const &","return;"`) (#162)
- Text highlight: dashes can be highlighted (`hlt:"-"`), numbers and ranges can be highlighted as text with a backslash (`hlt:\5`, `hlt:\1-3`) (#165)
- Terminal prompts simulate commands more realistically: `su -` / `su -l` go to the home folder, `su -c` does not switch user, `exit` returns to the previous folder, `cd` works with chained commands (e.g.: `cd app && npm i`), escaped spaces (`cd My\ Docs`), `cd /d` and drive changes on Windows, `git checkout -b` / `git switch -c`, msf `back`
- Custom and on-the-fly prompts switch `$` to `#` for root
- Required minimum Obsidian version increased to 1.4.4 from 0.15.0

### BugFix

- Copying inline code with a modifier key copied only a backtick (#163)
- Inconsistent syntax highlighting between editing and reading mode (#169)
- Page did not scroll when the mouse was over a code block in reading mode (PR #184 fixes #177)
- Folding issues when multiple folding options were enabled (saved fold state was ignored for blocks that auto semi-fold) (#179)
- `Unwrap code` setting only affected reading mode. Now it affects editing mode as well (PR #182, #186)
- Copying inline code that starts with whitespace (#185)
- Custom prompt names were case sensitive (#188)
- Per-line scrollbars of unwrapped code blocks were visible in editing mode on MacOS (PR #189)
- Nested admonitions (#190)
- Several fold state bugs: fold commands, code blocks in the same section sharing their fold state, a deleted block passing its fold state to the next one, saved fold states lost after renaming or deleting a file
- Reading view now re-renders after changing the separator and semi-fold settings
- Reading view fixes: PDF export of embedded headings, `hide` + `ln` with semi-fold, grouped code blocks
- Grouped code blocks: saving the selected tab, group names with special characters
- Edge cases during renaming links
- Execute Code output HTML was not escaped, observers piled up
- Color picker bugs (updated to Pickr 1.10.2), colors written as `rgb(r g b / a)` or `hsl(h s l / a)` showed black in the picker
- Annotations and PrismJS styling stayed visible in source mode
- Custom prompts crashed after a restart, prompts with spaces in their names didn't get colors, copying in editing mode with prompts, edited `msf` prompt and the `{module}` placeholder, edited default git branch was ignored
- PDF export incorrectly used some light/dark colors, missing highlight color on Obsidian 1.14+
- Resetting a color saved an empty or fixed value instead of the default
- Deleted colors came back after restarting Obsidian
- "Update theme" on a built-in theme removed all prompt colors until restart

## 1.4.7 (2026.04.18)

### Modified

- Newly inserted code blocks will not automatically fold anymore, when inverse-fold is enabled. (#159)

### BugFix

- Inline code syntax highlighting now also works in headings in editing mode (#160)

## 1.4.6 (2026.04.05)

### BugFix

- Fixed switching to the first tab of grouped code blocks, when the "Save active tab state" setting was off (#158)

## 1.4.5 (2026.03.31)

### New

- Added option to define PrismJS syntax highlighting rules for custom languages (#157)

## 1.4.4 (2026.03.25)

### Modified

- Added Mac support for modifier keys

### BugFix

- Inline code not rendering in tables in editing mode when PDF printing was not enabled (#156)
- Scrolling over unwrapped code blocks did not work in editing mode
- Added fix to exclude all code blocks which use MarkdownPreviewRenderer during PDF Printing (#155)
- Fixed "Enable print to PDF" toggle. It didn't had any effect. Accidently broke it during a refactor

## 1.4.3 (2026.03.23)

### New

- Added customizable frontmatter syntax coloring in editing mode

## 1.4.2 (2026.03.23)

### New

- Added Syntax Themes. Using this, it is possible to define the color of each token in syntax highlighting. Read more in the README.

### Modified

- The header now only display the default "Collapsed Code" text, when the code block is either fully folded, or semi-folded.

### BugFix

- The background color in bracket matching wasn't working. It is fixed now.

## 1.4.1 (2026.03.11)

### New

- Added option to use PrismJS for syntax highlighting in editor mode. This means more languages get syntax highlight and same syntax highlight between editor and reading mode (#82,#134,#140)

## 1.4.0 (2026.03.10)

### New

- Wrap code now also works in editor mode
- Added compatibility with Execute Code Plugin (#129, #149)
- Added option "Only apply inverse fold to semi-foldable blocks" to exclude code blocks when inverse fold and semi-fold are both enabled (#138)
- Added option "Auto semi-fold long code blocks" (#133)
- Added Modifier keys for buttons and inline code (#132)
- Added new `parse` parameter to parse raw CLI output fro prompts, and apply colors to them (#131)
- Added new Themes (Dracula, Gruvbox, Nord, Tokyo Night)
- Added "Copy as image" button to create snapshot of code blocks
- Added option to display an additional "+" and "x" for grouped code blocks for easier adding/removing blocks
- Added option to search for settings on the settings page
- Added new option to select alternative collapse indicators
- Added option to hide lines or ranges using the `hide` parameter
- Added blur effect for semi-fold

### Modified

- It is now possible to define "line number jumps" for the `ln` parameter (#143)
- CSS refactored into SCSS. Also fixed slow selectors (#136)
- Settings are **NOT** stored in the Themes anymore. They are completely independent from themes (#135)
- For text highlight now occurences can also be specified to highlight specifc occurence(s) of the text

### BugFix

- Fixed a bug, where the copy button copies white spaces (#148)
- PDF export now correctly uses the specified text color override (#145)
- Fixed a bug, which led to plugin crash when editing tables (probably #139, and also #144)
- Fixed a bug where code blocks in lists were padding missing (#128)
- Prompt names are **NOT** case sensitive now
- Fixed inline code mustache syntax (#147)
- Fixed a bug, where uncollapsing code blocks sometimes resulted in no decorations at all

## 1.3.1 (2025.08.21)

### BugFix

- Fixed immediate rerender. Current release of Obsidian broke this feature.

## 1.3.0 (2025.08.15)

### New

- Semi-interactive prompts
- Code blocks can now be displayed as groups
- Annotations
- Added colors for frontmatter
- Syntax highlight for inline code
- Added an option to hide the fence lines in editing mode (they will reappear when the cursor is inside a code block)
- Added an option for avoiding page break during PDF printing

### Modified

- Code block fold states can now be optionally stored in session or permanently
- Modifying code block parameters now immediately rerenders the code block in ReadeingView to reflect the changes. Works even when the document is side by side opened in editing and reading mode as well
- Code blocks now support `~~~` blocks as well, not just ```` ``` ```` blocks
- UI updated and reorganized

### BugFix

- Fixed a small CSS problem with buttons
- Fixed a small problem with alternative highlight colors (probably wasn't even noticeable)
- Fixed a bug, which caused Obsidian file explorer to be laggy
- Fold commands now work correctly, even in large documents
- Performance improvements
- Fixed a bug, where empty lines were not rendering in ReadingView, when using `ln:false`
- Fixed admonitions

## 1.2.8 (2024.09.23)

### New

- `lsep` (line separator), and `tsep` (text separator) parameter for text highlight
- Default themes are modifiable now. You also have two options for restoring the selected or all default theme
- Added two command for indenting and unindenting the code block, where the cursor is in
- Added a button for selecting all the code block content in editing mode
- Added a button for wrapping/unwrapping code block content in reading mode
- Added option to always display the Copy code button
- Added option to disable folding for code blocks, where `fold` or `unfold` was NOT defined

### Modified

- Line highlight and text highlight has been separated! Please read the README for more details
- For text highlight and header title it is now possible to define a `"` or `'` inside the text. To do this you have to escape it with a backslash e.g.: `file:"Hello \" World!"`
- Folded code blocks in editing mode now display the Copy code button in the header when hovering over the header.

### BugFix

- Fixed, if the first line of the code block was too long, it was not displayed correctly. The end was cut off.
- Fixed an issue with Tasks plugin, where the Tasks plugin kept refreshing the tasks, when editing the document
- Fixed a bug, where leading spaces (3 or less) were automatically removed in reading mode
- Fixed a bug in reading mode, which wrapped lines incorrectly

## 1.2.7 (2024.06.13)

### New

- Custom SVGs
- Option to uncollapse all codeblock on printing
- Bracket highlight (click next to a bracket to highlight it and its opening/closing pair)
- Selection matching (select text to highlight the where the text is found in the document)
- Inverse fold behavior
- Option to unwrap code in reading view
- Text highlight with from and to markers

### Modified

- Semi-fold does not count start and end lines (line with opening and closing backticks) in editing mode anymore
- Hide inactive options on settings page
- Performance improvements
- CSS copy and delete code positioning fix
- Moved border colors to language specific colors
- Language specific colors can now be set for code blocks without a language as well (specify `nolang` as a language)
- Fixed a few smaller bugs

## 1.2.6 (2024.02.08)

### New

- Option to set colors language specifically. This means, you can customize now (almost) every color for Python, and totally different colors for C. Please read the README
- Added option to highlight text, not just lines. Please read the README
- It is possible now to automatically update links, if a file is renamed. Please read the README

### Modified

- Settingstab reorganized a little, because there are a lot of settings now
- Every parameter works now with `=` or `:` (Example: `hl:7` or `hl=7`)
- All sorts of links work now (markdown link, wiki link, normal http or https), BUT they only work if they are marked as comments. You have to mark them as comment according to the current code block language (For example `//` in C/C++, `#` in Python etc.). This change was necessary as the processing of the HTML in Reading mode was too resource intensive
- Fixed indented code blocks
- Fixed minimal theme incompatibility
- Moved Copy code and delete code buttons to the header (if it is present)
- Improved performance in edit mode and reading mode as well
- Fixed a case where in reading mode the syntax highlighting was incorrect

## 1.2.5 (2023.09.26)

### BugFix

- Obsidian handles indentation differently when something is indented using TAB or 4 spaces, and this caused that the indented code block was not displayed correctly. Now it should work correctly.

## 1.2.4 (2023.09.25)

### New

- You can use now links inside code blocks, and the header
- Code blocks in a list are now indented properly in editing mode as well. Read more here

### BugFix

- Fixed a bug, which caused that the copy code button did not copy the whole text from a code block

## 1.2.3 (2023.09.11)

### BugFix

- content of code blocks without a language specified are now copied correctly

## 1.2.2 (2023.09.10)

### New

- You can now exclude specific code blocks by defining the `exclude` parameter
- You can now enable/disable the plugin in source mode
- Added option to display indentation lines in reading view
- Lines in reading view can now be collapsed
- Added option to display a copy code button. This is very similar to the default Obsidian copy code button, with the difference that it will be always shown, even if you click inside a code block

## 1.2.1 (2023.08.31)

### BugFix

- Nested code blocks are handled correctly now
- Fixed some CSS problems with themes
- Fixed display problem in embedded code blocks
- Fixed not displaying code blocks in call outs in editing mode
- Fixed that annoying bug, where the cursor jumps before the header when the header is clicked and a few other smaller problems

### New

- Semi-folding!

### Note

- Commands need a little tweaking. Next release will fix them.

## 1.2.0 (2023.08.11)

Unfortunately, you'll have to remove the `data.json` file or reinstall the plugin, but this was necessary. Thanks for your understanding.

### New

- option to show a delete code button (this actually deletes the code!)
- collapse icon position
- collapsed code text
- active line number color
- PDF print settings
- inline code styling
- border colors
- Bug fixing: a lot...

## 1.1.9 (2023.05.20)

- Mostly styling

## 1.1.8 (2023.05.13)

### BugFix

- Fixed a bug, where under Linux the color picker was not displayed.

## 1.1.7 (2023.05.04)

### BugFix

- Incorrect display of the header when using minimal theme and "Readable line length" was enabled
- Printing to a PDF did not work until now. Now it works.

### New

- It is possible to use wildcard (`*`) for excluding languages. e.g.: `ad-*` will exclude every codeblock where the language starts with `ad-` (`ad-example`, `ad-bug`, `ad-summary` etc.). The wildcard can be either at the beginning or at the end.

## 1.1.6 (2023.04.23)

### BugFix

- Incorrectly handled inline code in ReadingView

## 1.1.5 (2023.03.21)

### BugFix

- Fixed the bug I mentioned last time, and a few other things, rewrote and removed unnecessary code. Everything should work as it should

## 1.1.4 (2023.03.19)

- Found a very strange bug, but most people won't even notice it. I added a workaround which unfortunately is not a 100% percent solution (maybe around 90%). This bug however originates either from Obsidian or CodeMirror itself. I am still investigating.
- The bug: if a document is opened (only in editing mode), then in very rare cases the viewport is not processed to the end. This results, that the linenumbers, background colors, and other styles are not set for those code block lines. As I said, it occurs in very rare cases, and the workaround helps, but it is not a permanent solution.

## 1.1.3 (2023.03.18)

### BugFix

- Fixed a minor bug in ReadingView

## 1.1.2 (2023.03.17)

### BugFix

- corrected minor bug in ReadingView.

## 1.1.1 (2023.03.16)

### BugFix

- Corrected two small bugs in reading mode:
  - line number was displayed incorrectly when a very long line was displayed which overflowed to multiple lines.
  - When the header was collapsed and below another codeblock was displayed without header, it appeared as it belonged to the header.

## 1.1.0 (2023.03.14)

### New

- Display codeblock language icon in header
- Add alternative highlight colors

### Modified

- Line numbers in editing mode are displayed just as line numbers in reading mode. This change was necessary.

### BugFix

- Fixed a bug, which caused the text in the header to be displayed always in lower case.
- Fixed a bug, which caused unnecessary execution.

## 1.0.2 (2023.02.07)

- Implemented changes recommended by the Obsidian team.

## 1.0.1 (2023.01.29)

- Corrected that empty lines were not shown in reading mode, and the theme is set now automatically according to the Obsidian theme.

## 1.0.0 (2023.01.26)

- Initial release
