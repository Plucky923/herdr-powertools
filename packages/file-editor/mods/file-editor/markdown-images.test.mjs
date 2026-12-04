import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blockDisplayOffset, blockSourceOffset, renderImageBlocks } from "./markdown-blocks.js";
import { imageBlockPlan } from "./markdown-images.mjs";
import { fromMarkdown } from "./vendor/markdown-parser.mjs";

test("a linked image preserves its Unicode source range and cross-block references", () => {
  const image = "[![图 &amp; 📷][figure]][example]";
  const text = [
    "\ufeff# See the [guide] and ![remote][badge].",
    "",
    image,
    "",
    "[guide]: https://example.com/guide",
    "[badge]: https://example.com/badge.svg",
    "[figure]: <../images/示例%20(2).PNG> \"Example figure\"",
    "[example]: https://example.com/figure",
  ].join("\r\n");
  const { blocks, definitions } = imageBlockPlan(text);
  assert.deepEqual(blocks.map(block => block.type), ["text", "image", "text"]);
  const [before, figure, after] = blocks;
  assert.equal(before.start, 0);
  assert.equal(before.end, figure.start);
  assert.equal(after.start, figure.end);
  assert.equal(after.end, text.length);
  assert.equal(text.slice(figure.start, figure.end), image);
  assert.equal(figure.path, "../images/示例 (2).PNG");
  assert.equal(figure.alt, "图 & 📷");
  assert.equal(figure.href, "https://example.com/figure");
  assert.deepEqual(before.definitions.map(index => definitions[index].trimEnd()), [
    "[guide]: https://example.com/guide", "[badge]: https://example.com/badge.svg",
  ]);
  const [rendered] = renderImageBlocks(text, { blocks, definitions });
  assert.equal(fromMarkdown(rendered.text).children.at(-1).type, "heading");
  assert.equal(blockSourceOffset(rendered, rendered.text.indexOf("See")), text.indexOf("See"));
});

test("the first definition wins across images, including multiline definitions inside quotes", () => {
  const text = [
    "> [guide]:\n>   https://example.com/first\n>   \"First title\"",
    "![Figure](figure.png)",
    "Read the [manual][guide].",
    "[guide]: https://example.com/second",
  ].join("\n\n");
  const [before, figure, after] = renderImageBlocks(text, imageBlockPlan(text));
  assert.equal(before.text, text.slice(0, figure.start));
  const ast = fromMarkdown(after.text);
  assert.equal(ast.children[0].type, "definition");
  assert.equal(ast.children[0].url, "https://example.com/first");
  assert.equal(ast.children[0].title, "First title");
  assert.equal(ast.children[1].children[1].type, "linkReference");
  assert.equal(ast.children[2].url, "https://example.com/second");
  const offset = text.indexOf("manual");
  assert.equal(after.text.slice(blockDisplayOffset(after, offset), blockDisplayOffset(after, offset + 6)), "manual");
  assert.equal(blockSourceOffset(after, blockDisplayOffset(after, offset)), offset);
  assert.equal(blockSourceOffset(after, 2), after.start);
});

test("footnote definitions and images stay in order, with only out-of-block labels rendered as plain text", () => {
  const text = [
    "Intro 📖[^NOTE] and [guide]. Keep the literal \x60[^local]\x60.",
    "![Figure](figure.png)",
    "After the figure[^local].",
    "[^note]: The first note.\r\n\r\n    Its second paragraph.",
    "[^local]: The nearby note.",
    "[guide]: https://example.com/guide",
  ].join("\r\n\r\n");
  const blocks = renderImageBlocks(text, imageBlockPlan(text));
  assert.deepEqual(blocks.map(block => block.type), ["text", "image", "text"]);
  const [before, figure, after] = blocks;
  const lead = fromMarkdown(before.text).children[1].children;
  assert.equal(lead[0].value, "Intro 📖[note] and ");
  assert.equal(lead[1].type, "linkReference");
  assert.equal(lead[3].type, "inlineCode");
  assert.equal(lead[3].value, "[^local]");
  assert.equal(after.text, text.slice(figure.end));
  const tail = fromMarkdown(after.text).children;
  assert.equal(tail[0].children[1].type, "footnoteReference");
  assert.deepEqual(tail.filter(node => node.type === "footnoteDefinition").map(node => node.identifier), ["note", "local"]);
  const start = text.indexOf("[^NOTE]"), end = start + "[^NOTE]".length;
  assert.equal(before.text.slice(blockDisplayOffset(before, start), blockDisplayOffset(before, end)), "\\[note]");
  for (const offset of [start, start + 2, end, text.indexOf("guide")]) {
    assert.equal(blockSourceOffset(before, blockDisplayOffset(before, offset)), offset);
  }
  assert.equal(blockSourceOffset({ start: 0, end: 20 }, 7), 7);
});

test("embedded images and unsupported destinations stay together in Markdown", () => {
  const markdown = [
    "- ![List](list.png)",
    "> ![Quote](quote.png)",
    "| Status |\n| --- |\n| ![Table](table.png) |",
    "[Read more ![Label](label.png)](https://example.com)",
    "[![Linked elsewhere](image.png)](relative.md)",
    "~~~\n![Code](nested.png)\n~~~",
    "`![Inline code](code.png)`",
    "![Vector](figure.svg)",
    "![Absolute](/absolute.png)",
    "![Encoded absolute](%2fabsolute.png)",
    "![Home](~/image.png)",
    "![File](file:local.png)",
    "![HTTPS](https://example.com/image.png)",
    "![Network](//example.com/image.png)",
  ].join("\n\n");
  assert.deepEqual(imageBlockPlan(markdown), { blocks: [], definitions: [] });
  const text = `${markdown}\n\n![Caption](local.png)`;
  const { blocks } = imageBlockPlan(text);
  assert.deepEqual(blocks.map(block => block.type), ["text", "image"]);
  assert.equal(text.slice(blocks[0].start, blocks[0].end), `${markdown}\n\n`);
});

test("the Power Tools README supplies real figures at their original offsets", () => {
  const text = readFileSync(new URL("../../../../README.md", import.meta.url), "utf8");
  const { blocks } = imageBlockPlan(text);
  const images = blocks.filter(block => block.type === "image");
  assert.ok(images.length > 1);
  for (const block of images) assert.match(text.slice(block.start, block.end), /^!?\[/);
  assert.equal(blocks[0].start, 0);
  assert.equal(blocks.at(-1).end, text.length);
  for (let i = 1; i < blocks.length; i++) assert.equal(blocks[i - 1].end, blocks[i].start);
});
