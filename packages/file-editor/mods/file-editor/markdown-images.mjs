import { fromMarkdown } from "./vendor/markdown-parser.mjs";

// The same raster extensions as the editor's image preview in preview.js.
const RASTER = /\.(png|jpe?g|gif|webp|bmp|ico|icns|tiff?|hei[cf]|avif)$/i;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;

function relativeRaster(url) {
  if (!url || SCHEME.test(url)) return null;
  let path = url.split(/[?#]/, 1)[0];
  try { path = decodeURIComponent(path); } catch { /* Leave literal percent characters intact. */ }
  if (SCHEME.test(path) || /^(?:\/|~\/)|[\\\u0000-\u001f\u007f]/.test(path) || !RASTER.test(path)) return null;
  return path;
}

function url(node, definitions) {
  return node.url ?? definitions.get(node.identifier)?.url;
}

function standaloneImage(paragraph, definitions) {
  if (paragraph.type !== "paragraph" || paragraph.children.length !== 1) return null;
  const [child] = paragraph.children;
  let image = child, href;
  if (child.type === "link" || child.type === "linkReference") {
    if (child.children.length !== 1) return null;
    href = url(child, definitions);
    if (!href || !/^https?:\/\/[^\s]+$/i.test(href)) return null;
    [image] = child.children;
  }
  if (image.type !== "image" && image.type !== "imageReference") return null;
  const path = relativeRaster(url(image, definitions));
  if (!path) return null;
  const alt = image.alt?.replace(/\s+/g, " ").trim() ?? "";
  return { type: "image", path, alt, ...(href ? { href } : {}) };
}

export function imageBlockPlan(text) {
  const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const document = fromMarkdown(text.slice(bom));
  const range = node => [node.position.start.offset + bom, node.position.end.offset + bom];
  const definitions = new Map(), references = [];
  const pending = [...document.children].reverse();
  while (pending.length) {
    const node = pending.pop();
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
    if (node.type === "linkReference" || node.type === "imageReference") references.push(node);
    if (node.children) for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]);
  }

  const images = [];
  for (const paragraph of document.children) {
    const image = standaloneImage(paragraph, definitions);
    if (!image) continue;
    const [start, end] = range(paragraph.children[0]);
    images.push({ ...image, start, end });
  }
  if (!images.length) return { blocks: [], definitions: [] };

  const blocks = [], definitionRanges = [], indexes = new Map();
  let cursor = 0;
  function appendText(start, end) {
    if (start >= end) return;
    const outside = new Set();
    while (cursor < references.length && range(references[cursor])[0] < end) {
      const reference = references[cursor++];
      const [first, last] = range(reference);
      if (first < start || last > end) continue;
      const key = reference.identifier, definition = definitions.get(key);
      if (!definition) continue;
      const [definitionStart, definitionEnd] = range(definition);
      if (definitionStart >= start && definitionEnd <= end) continue;
      // Each native text view has its own Markdown reference scope.
      if (!indexes.has(key)) {
        indexes.set(key, definitionRanges.length);
        definitionRanges.push([definitionStart, definitionEnd]);
      }
      outside.add(indexes.get(key));
    }
    blocks.push({ type: "text", start, end, ...(outside.size ? { definitions: [...outside] } : {}) });
  }

  let offset = 0;
  for (const image of images) {
    appendText(offset, image.start);
    blocks.push(image);
    offset = image.end;
  }
  appendText(offset, text.length);
  return { blocks, definitions: definitionRanges };
}
