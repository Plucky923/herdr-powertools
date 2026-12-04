export function renderImageBlocks(display, { blocks, definitions }) {
  return blocks.map(block => {
    if (block.type === "image") return block;
    const { start, end, definitions: needed, footnotes } = block;
    const prefix = needed?.length ? `${needed.map(index => definitions[index]).join("")}\n` : "";
    const bom = start === 0 && display.startsWith("\uFEFF") ? 1 : 0;
    const chunks = [display.slice(start, start + bom), prefix], edits = [];
    let source = start + bom, local = prefix.length + bom;
    for (const [first, last, replacement] of footnotes ?? []) {
      chunks.push(display.slice(source, first), replacement);
      local += first - source;
      edits.push({ first, last, from: local, to: local + replacement.length });
      source = last;
      local += replacement.length;
    }
    chunks.push(display.slice(source, end));
    return { type: "text", start, end, text: chunks.join(""), prefixLength: prefix.length, edits };
  });
}

function preceding(edits, position, key) {
  let left = 0, right = edits?.length ?? 0;
  while (left < right) {
    const middle = (left + right) >>> 1;
    if (edits[middle][key] <= position) left = middle + 1;
    else right = middle;
  }
  return left > 0 ? edits[left - 1] : null;
}

export function blockSourceOffset(block, local) {
  const edit = preceding(block.edits, local, "from");
  if (edit && local < edit.to) {
    return edit.first + Math.round((local - edit.from) * (edit.last - edit.first) / (edit.to - edit.from));
  }
  const offset = edit ? edit.last + local - edit.to : block.start + local - (block.prefixLength ?? 0);
  return Math.max(block.start, Math.min(block.end, offset));
}

export function blockDisplayOffset(block, source) {
  source = Math.max(block.start, Math.min(block.end, source));
  const edit = preceding(block.edits, source, "first");
  if (edit && source < edit.last) {
    return edit.from + Math.round((source - edit.first) * (edit.to - edit.from) / (edit.last - edit.first));
  }
  return edit ? edit.to + source - edit.last : (block.prefixLength ?? 0) + source - block.start;
}
