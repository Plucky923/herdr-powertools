import { dirname, resolve } from "path";
import { discard, format, readMarkdownImage } from "./preview.js";

const documents = new WeakMap();
const CONCURRENT_IMAGES = 2;
const MAX_IMAGES = 32;

function imagePath(folder, path) {
  if (!path || /[\0\r\n]/.test(path) || path.startsWith("/") || /^[a-z][a-z\d+.-]*:/i.test(path)) return null;
  return resolve(folder, path);
}

function unchanged(state) {
  return documents.get(state.doc) === state && state.machine === (state.doc.on ?? null)
    && state.folder === dirname(state.doc.path);
}

async function discardAll(dirs) {
  await Promise.all(dirs.map(dir => discard(dir)));
}

function nextEntry(state) {
  while (state.queueHead < state.queue.length) {
    const entry = state.queue[state.queueHead++];
    if (state.entries.get(entry.path) === entry) return entry;
  }
  state.queue = [];
  state.queueHead = 0;
  return null;
}

function pump(state, cx) {
  while (unchanged(state) && state.running < CONCURRENT_IMAGES) {
    const entry = nextEntry(state);
    if (!entry) break;
    ++state.running;
    const current = () => unchanged(state) && state.entries.get(entry.path) === entry;
    const settled = new Promise(done => {
      // Let a copy already staging finish its cleanup when the owning pane closes.
      cx.spawn(async cx => {
        await cx.sleep(0);
        try {
          const media = current() ? await readMarkdownImage(state.folder, entry.path, state.machine, current) : null;
          if (current()) entry.media = media;
          else if (media?.dir) await discard(media.dir);
        } catch (error) {
          if (current()) entry.error = String(error?.message ?? error);
        } finally {
          --state.running;
          done();
        }
      }, { owner: null });
    });
    cx.spawn(async cx => {
      await settled;
      await cx.sleep(0);
      if (!unchanged(state)) return;
      cx.notify();
      pump(state, cx);
    });
  }
}

function removeEntries(state, keep) {
  const dirs = [];
  for (const [absolute, entry] of state.entries) {
    if (keep.has(absolute)) continue;
    state.entries.delete(absolute);
    if (entry.media?.dir) dirs.push(entry.media.dir);
  }
  return dirs;
}

export function prepareMedia(doc, paths, cx, refresh = false) {
  const folder = dirname(doc.path);
  const machine = doc.on ?? null;
  let state = documents.get(doc);
  const clear = [];
  if (!state || state.folder !== folder || state.machine !== machine) {
    if (state) clear.push(...removeEntries(state, new Set()));
    state = { doc, folder, machine, references: new Map(), entries: new Map(), running: 0, queue: [], queueHead: 0 };
    documents.set(doc, state);
  } else if (refresh) clear.push(...removeEntries(state, new Set()));

  const references = new Map();
  for (const path of paths) {
    if (typeof path === "string") references.set(path, imagePath(folder, path));
  }
  const files = new Set([...references.values()].filter(path => path && format(path) === "image"));
  const sources = new Set([...files].slice(0, MAX_IMAGES));
  clear.push(...removeEntries(state, sources));
  state.references = references;
  for (const path of sources) {
    if (state.entries.has(path)) continue;
    const entry = { path, media: null, error: null };
    state.entries.set(path, entry);
    state.queue.push(entry);
  }
  if (clear.length) cx.spawn(async cx => { await cx.sleep(0); await discardAll(clear); }, { owner: null });
  pump(state, cx);
}

export function mediaFor(doc, path) {
  const state = documents.get(doc);
  if (!state || !unchanged(state) || !state.references.has(path)) return null;
  const absolute = state.references.get(path);
  if (!absolute) return { error: "Use a path relative to this document for inline images.", retryable: false };
  if (format(absolute) !== "image") return { error: "Only raster files can be previewed inline.", retryable: false };
  const entry = state.entries.get(absolute);
  if (!entry) return { error: `Only the first ${MAX_IMAGES} distinct images are loaded inline.`, retryable: false };
  if (entry.error) return { error: entry.error, retryable: true };
  if (!entry.media) return null;
  const { asset, width, height, displayWidth, displayHeight } = entry.media;
  return { asset, width, height, displayWidth, displayHeight };
}

export function retryMedia(doc, path, cx) {
  const state = documents.get(doc);
  if (!state || !unchanged(state)) return;
  const entry = state.entries.get(state.references.get(path));
  if (!entry?.error) return;
  entry.error = null;
  state.queue.push(entry);
  pump(state, cx);
}

export async function closeMedia(doc, renderContext) {
  const state = documents.get(doc);
  if (!state) return;
  documents.delete(doc);
  state.queue = [];
  state.references.clear();
  const dirs = removeEntries(state, new Set());
  if (!dirs.length) return;
  if (renderContext) {
    // Capture the old directories now. A later preview can own this document again.
    renderContext.spawn(async cx => { await cx.sleep(0); await discardAll(dirs); }, { owner: null });
  } else {
    await discardAll(dirs);
  }
}
