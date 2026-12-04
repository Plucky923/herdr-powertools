import { blockSourceOffset } from "./markdown-blocks.js";

const selections = new WeakMap();
const DRAG_FRAME_MS = 100;

function samePoint(a, b) {
  return a && b && a.x === b.x && a.y === b.y;
}

class MarkdownSelection {
  constructor(doc, blocks, links) {
    this.doc = doc;
    this.source = doc.text;
    this.blocks = blocks;
    this.links = links;
    this.fragments = new Map();
    this.place = null;
    this.pressPoint = null;
    this.dragged = false;
    this.lastFrame = 0;
    this.cursor = null;
  }

  current() {
    return selections.get(this.doc) === this && this.doc.preview && this.doc.text === this.source;
  }

  press(event) {
    if (!this.current()) return;
    this.pressPoint = event.click_count === 1 ? event.position : null;
    this.dragged = false;
    this.lastFrame = 0;
    this.cursor = null;
    this.fragments.clear();
    this.publish(false);
  }

  move(event) {
    if (!this.pressPoint || !this.current() || event.pressed_button !== "left" || samePoint(this.pressPoint, event.position)) return false;
    this.dragged = true;
    const now = Date.now();
    if (now - this.lastFrame < DRAG_FRAME_MS) return false;
    this.lastFrame = now;
    return true;
  }

  release() {
    const redraw = this.pressPoint && this.dragged && this.current();
    this.pressPoint = null;
    return redraw;
  }

  pressOutside(event) {
    if (event.button !== "left") return;
    this.pressPoint = null;
    this.dragged = false;
  }

  report(block, selection) {
    if (!this.current()) return;
    if (!selection) {
      if (this.fragments.delete(block.start)) this.publish(false);
      return;
    }

    // Siblings from the same native drag report the same window cursor.
    const cursor = this.dragged ? selection.position : null;
    if (!samePoint(this.cursor, cursor)) this.fragments.clear();
    this.cursor = cursor;
    const original = position => {
      const offset = blockSourceOffset(block, position);
      return this.links?.source(offset) ?? offset;
    };
    const range = selection.range && {
      start: original(selection.range.start), end: original(selection.range.end),
    };
    this.fragments.set(block.start, { text: selection.text, range });
    this.publish(true);
  }

  publish(replace) {
    const keepFindPlace = !replace && this.doc.place !== this.place;
    const parts = [...this.fragments].sort(([a], [b]) => a - b).map(([, part]) => part);
    const first = parts[0]?.range, last = parts[parts.length - 1]?.range;
    this.place = first && last ? { start: first.start, end: last.end } : null;
    if (!keepFindPlace) this.doc.place = this.place;
    this.doc.picked = parts.map(part => part.text).join("\n\n");
  }
}

export function markdownSelection(doc, blocks, links) {
  let selection = selections.get(doc);
  if (!selection || selection.source !== doc.text || selection.blocks !== blocks || selection.links !== links) {
    selection = new MarkdownSelection(doc, blocks, links);
    selections.set(doc, selection);
  }
  return selection;
}
