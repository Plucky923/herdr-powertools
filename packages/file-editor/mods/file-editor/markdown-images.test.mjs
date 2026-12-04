import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { imageBlockPlan } from "./markdown-images.mjs";

test("a linked image preserves its Unicode source range and cross-block references", () => {
  const image = "[![图 &amp; 📷][figure]][example]";
  const text = [
    "\ufeffSee the [guide] and ![remote][badge].",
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
  assert.deepEqual(before.definitions.map(index => text.slice(...definitions[index])), [
    "[guide]: https://example.com/guide", "[badge]: https://example.com/badge.svg",
  ]);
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
