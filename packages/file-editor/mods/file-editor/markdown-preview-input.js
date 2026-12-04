import { appHome, exec } from "herdr";
import { writeFile } from "fs/promises";
import { directory, discard } from "./preview.js";

const NODE = `
path_node=$(command -v node 2>/dev/null || :)
nvm_dir=\${NVM_DIR:-"$HOME/.nvm"}
for candidate in "$path_node" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.local/bin/node" \\
  "$nvm_dir/current/bin/node" "$nvm_dir"/versions/node/v*/bin/node; do
  [ -x "$candidate" ] || continue
  version=$("$candidate" --version 2>/dev/null) || continue
  major=\${version#v}; major=\${major%%.*}
  if [ "$major" -ge 18 ] 2>/dev/null; then exec "$candidate" "$@"; fi
done
printf '%s\\n' 'Markdown image preview needs Node.js 18 or newer on this computer.' >&2
exit 127`;

export async function readImageBlocks(display) {
  if (!display.includes("![")) return [];
  let dir;
  try {
    dir = await directory();
    const input = `${dir}/document.md`;
    await writeFile(input, display);
    const parser = `${appHome()}/mods/file-editor/markdown-preview-parser.mjs`;
    const result = await exec("sh", ["-c", NODE, "markdown-image-preview", parser, input], { timeout: 15000 });
    if (result.code !== 0) throw new Error(result.stderr.trim().split("\n")[0] || "The local Markdown parser failed");
    const { blocks, definitions } = JSON.parse(result.stdout);
    const suffixes = definitions.map(([start, end]) => display.slice(start, end));
    return blocks.map(block => {
      if (block.type === "image") return block;
      const { start, end, definitions: included } = block;
      const suffix = included?.length ? `\n\n${included.map(index => suffixes[index]).join("\n")}\n` : "";
      return { type: "text", text: display.slice(start, end) + suffix, start, end };
    });
  } catch (error) {
    throw new Error(`Could not prepare Markdown images: ${error.message ?? error}`);
  } finally {
    await discard(dir);
  }
}
