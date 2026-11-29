/* eslint-disable @typescript-eslint/no-require-imports -- Use Node built-in test runner with bundled TypeScript helpers. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load.cjs');

const { extractCodeBlocksFromSection, extractCodeBlocksFromAdmonition, getBlockLine, getHtmlCodeBlockData, findHtmlCodeBlocks, escapeHtml, updateBeforeOutputClass } = load('src/ReadingView/ReadingViewUtils.ts', 'src/HtmlCodeBlocks.ts');

test('blocks of a list section get their own line, not the section start', () => {
  const section = [
    '- item one',
    '  ```python title:"A"',
    '  a',
    '  ```',
    '- item two',
    '  ```js',
    '  b',
    '  ```',
  ];
  const blocks = extractCodeBlocksFromSection(section);

  assert.deepEqual(blocks.map(b => [b.firstLine, b.startLine, b.endLine]), [['```python title:"A"', 1, 3], ['```js', 5, 7]]);
  // the section starts on file line 10, the editor queues edits under the fence lines 11 and 15
  assert.deepEqual(blocks.map(b => getBlockLine(10, b)), [11, 15]);
});

test('blocks of a callout section get their own line', () => {
  const section = [
    '> [!note]',
    '> text',
    '> ```python hl:1',
    '> x',
    '> ```',
  ];
  const blocks = extractCodeBlocksFromSection(section);

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].firstLine, '```python hl:1');
  assert.deepEqual(blocks[0].contentLines, ['```python hl:1', 'x', '```']);
  assert.equal(getBlockLine(3, blocks[0]), 5);
});

test('a standalone block keeps the section start as its line (remembered folds stay valid)', () => {
  const fenced = extractCodeBlocksFromSection(['```cpp fold', 'int a;', '```']);
  const indented = extractCodeBlocksFromSection(['    int a;', '    int b;']);

  assert.equal(getBlockLine(7, fenced[0]), 7);
  assert.equal(indented[0].isIndentedBlock, true);
  assert.equal(getBlockLine(7, indented[0]), 7);
});

test('HTML blocks use the line of the opening <code> tag, like the editor', () => {
  const section = [
    '<pre>',
    '<code class="language-python">x = 1',
    '</code>',
    '</pre>',
  ];
  const [block] = findHtmlCodeBlocks(i => section[i], section.length);
  const data = getHtmlCodeBlockData(block, i => section[i]);

  assert.equal(data.startLine, 0);
  assert.equal(data.firstLineOffset, 1);
  assert.equal(getBlockLine(20, data), 21);
});

test('escapeHtml: plain text (e.g. Execute Code output) stays text when parsed as HTML', () => {
  assert.equal(escapeHtml('a<b & c>d'), 'a&lt;b &amp; c&gt;d');
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(escapeHtml('&lt;'), '&amp;lt;', 'an entity in the output is shown as typed');
  assert.equal(escapeHtml('a b'), 'a&nbsp;b');
});

test('code blocks inside a nested admonition are returned, not the nested admonition itself (#190)', () => {
  const admonition = [
    '`````ad-note',
    'title: Outer',
    '```js',
    'a',
    '```',
    '````ad-tip',
    'title: Nested',
    '```sql',
    'SELECT 1;',
    '```',
    '~~~ad-info',
    '```py',
    'x',
    '```',
    '~~~',
    '````',
    '`````',
  ];
  const blocks = extractCodeBlocksFromAdmonition(admonition);

  assert.deepEqual(blocks.map(b => [b.firstLine, b.startLine, b.endLine]), [['```js', 2, 4], ['```sql', 7, 9], ['```py', 11, 13]]);
  assert.deepEqual(blocks[1].contentLines, ['```sql', 'SELECT 1;', '```']);
});

test('a backtick line with backticks in the info string (```f```) is inline code, not a fence (#PDF export mismatch)', () => {
  // lazy continuation lines of a list item: Obsidian renders them as inline code
  assert.equal(extractCodeBlocksFromSection(['- sd', '```f```', '- sfd', '- ', '```test```']).length, 0);

  const blocks = extractCodeBlocksFromSection(['- sd', '```f```', '- item', '  ```js', '  a', '  ```']);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].firstLine, '```js');

  // tilde fences may contain backticks in the info string
  assert.equal(extractCodeBlocksFromSection(['~~~js `x`', 'a', '~~~']).length, 1);
});

// fake reading view sections (.el-pre.codeblock-customizer-pre-parent) with a <pre> that has the given classes
function preParent(...preClasses) {
  const classes = new Set(['codeblock-customizer-pre-parent']);
  return {
    classes,
    classList: { contains: c => classes.has(c) },
    toggleClass: (c, value) => value ? classes.add(c) : classes.delete(c),
    querySelector: selector => preClasses.includes(selector.match(/pre\.(\S+)$/)?.[1]) ? {} : null,
  };
}
function siblings(...els) {
  els.forEach((el, i) => { el.previousElementSibling = els[i - 1] ?? null; el.nextElementSibling = els[i + 1] ?? null; });
}
const beforeOutput = el => el.classes.has('is-before-output');

test('output parameter: the block before an output block gets is-before-output, in any render order', () => {
  const a = preParent(), b = preParent(), out = preParent('is-output');
  siblings(a, b, out);
  updateBeforeOutputClass(out);
  assert.deepEqual([a, b, out].map(beforeOutput), [false, true, false]);

  // the block before is rendered after the output block
  const c = preParent(), out2 = preParent('is-output');
  siblings(c, out2);
  updateBeforeOutputClass(c);
  assert.equal(beforeOutput(c), true);

  // the output block is re-rendered without the output parameter
  const d = preParent(), normal = preParent();
  siblings(d, normal);
  d.toggleClass('is-before-output', true);
  updateBeforeOutputClass(normal);
  assert.equal(beforeOutput(d), false);
});

test('output parameter: all blocks of the group directly before the output block, not an earlier group', () => {
  const earlier = preParent('displayedInGroup'), text = preParent(), g1 = preParent('displayedInGroup'), g2 = preParent('displayedInGroup'), out = preParent('is-output');
  siblings(earlier, text, g1, g2, out);
  updateBeforeOutputClass(g2); // called by the grouped renderer for the last block of the group
  assert.deepEqual([earlier, text, g1, g2, out].map(beforeOutput), [false, false, true, true, false]);
});
