// The same raster extensions as the editor's image preview in preview.js.
const RASTER = /\.(png|jpe?g|gif|webp|bmp|ico|icns|tiff?|hei[cf]|avif)$/i;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const BLANK = /^[ \t]*$/;
const FENCE = /^ {0,3}(\x60{3,}|~{3,}|\${2,})/;
const HTML = /^ {0,3}(<!--|<!\[CDATA\[|<\?|<![a-z]|<(script|pre|style|textarea)(?=[ \t/>]|$))/i;
const HTML_END = { "<!--": /-->/, "<![CDATA[": /\]\]>/, "<?": /\?>/ };
const PATH = String.raw`(?:<([^<>\\]+)>|((?:[^\s()<>\\]|\([^\s()<>\\]*\))+))`;
const TITLE = String.raw`(?:[ \t]+(?:"[^"\\]*"|'[^'\\]*'|\([^()\\]*\)))?`;
const IMAGE = new RegExp(String.raw`^!\[([^\[\]\\]*)\]\([ \t]*` + PATH + TITLE + String.raw`[ \t]*\)[ \t]*$`);
const DEFINITION = new RegExp(String.raw`^\[([A-Za-z0-9_.: -]{1,999})\]:[ \t]*` + PATH + TITLE + String.raw`[ \t]*$`);
const MAX_MARKUP_LINE = 4096;
const MAX_IMAGES = 32;
const SCAN_BUDGET_MS = 250;

function relativeRaster(destination) {
  if (SCHEME.test(destination) || /&(?:#\w+|[a-z][a-z0-9]+);/i.test(destination)) return null;
  let path = destination.split(/[?#]/, 1)[0];
  try { path = decodeURIComponent(path); } catch { /* Leave literal percent characters intact. */ }
  if (SCHEME.test(path) || /^(?:\/|~\/)|[\\\u0000-\u001f\u007f]/.test(path) || !RASTER.test(path)) return null;
  return path;
}

// Promote only single-line paragraphs whose surrounding context is clear.
// Let TextView parse every other Markdown construct in the original source.
export function scanMarkdownImages(display) {
  if (!display.includes("![")) return null;
  const breaks = /[\r\n]+/g, nextBlank = /[ \t]*(?:\r|\n|$)/y;
  const images = [], definitions = [];
  const deadline = performance.now() + SCAN_BUDGET_MS;
  let previousBlank = true, previousDefinition = false, fence = null, htmlEnd = null;

  for (let offset = 0, lines = 0; offset < display.length;) {
    // Leave time for the rest of the editor's task before Herdr's interrupt.
    if ((++lines & 511) === 0 && performance.now() >= deadline) return null;
    const start = offset === 0 && display.charCodeAt(0) === 0xfeff ? 1 : offset;
    const lineBreak = breaks.exec(display);
    const end = lineBreak?.index ?? display.length;
    offset = lineBreak ? breaks.lastIndex : display.length;
    const line = display.slice(start, end);
    const separator = lineBreak?.[0] ?? "";
    const blankAfter = separator.length > (separator.startsWith("\r\n") ? 2 : 1);
    const afterBlank = previousBlank, afterDefinition = previousDefinition;
    const blank = BLANK.test(line);
    previousBlank = blank || blankAfter;
    previousDefinition = false;
    if (blank) continue;

    if (htmlEnd) {
      if (htmlEnd.test(line)) htmlEnd = null;
      continue;
    }
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && BLANK.test(line.trimStart().slice(marker.length))) fence = null;
      continue;
    }
    if (marker) { fence = marker; continue; }
    const html = HTML.exec(line);
    if (html) {
      const close = html[2] ? new RegExp('</' + html[2] + '[ \t]*>', "i") : (HTML_END[html[1].toUpperCase()] ?? />/);
      if (!close.test(line.slice(html[0].length))) htmlEnd = close;
      continue;
    }

    if (afterDefinition && /^[ \t]*["'(]/.test(line)) return null;
    if (line.includes("]:")) {
      // Footnotes, multiline definitions and uncertain containers need the whole document.
      if (line.length > MAX_MARKUP_LINE || !(afterBlank || afterDefinition) || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(line)) return null;
      if (!DEFINITION.exec(line)?.[1].trim()) return null;
      definitions.push(line);
      previousDefinition = !blankAfter;
      continue;
    }

    // Keep the remaining images inside the native text view after the last image block.
    if (images.length === MAX_IMAGES || !afterBlank || !line.startsWith("![") || line.length > MAX_MARKUP_LINE) continue;
    if (!blankAfter) {
      nextBlank.lastIndex = offset;
      if (!nextBlank.test(display)) continue;
    }
    const image = IMAGE.exec(line);
    if (!image) continue;
    const path = relativeRaster(image[2] ?? image[3]);
    if (!path) continue;
    images.push({ type: "image", start, end, path, alt: image[1].trim() });
  }
  if (!images.length || performance.now() >= deadline) return null;

  // TextViews have independent reference scopes. Copy the original definitions in order,
  // with a linear bound on total copied text even in documents with many images and links.
  const prefix = definitions.length ? definitions.join("\n") + "\n\n" : "";
  if (prefix.length * (images.length + 1) > Math.max(display.length, 16384)) return null;
  const blocks = [];
  function appendText(start, end) {
    if (start === end) return;
    const bom = start === 0 && display.charCodeAt(0) === 0xfeff ? 1 : 0;
    const text = display.slice(start, start + bom) + prefix + display.slice(start + bom, end);
    blocks.push({ type: "text", start, end, text, prefixLength: prefix.length });
  }
  let start = 0;
  for (const image of images) {
    appendText(start, image.start);
    blocks.push(image);
    start = image.end;
  }
  appendText(start, display.length);
  return blocks;
}
