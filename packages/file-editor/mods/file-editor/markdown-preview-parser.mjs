import { readFileSync } from "node:fs";
import { imageBlockPlan } from "./markdown-images.mjs";

try {
  const input = process.argv[2];
  if (!input) throw new Error("Expected a Markdown file path");
  const source = readFileSync(input === "-" ? 0 : input, "utf8");
  process.stdout.write(JSON.stringify(imageBlockPlan(source)));
} catch (error) {
  process.stderr.write(`Markdown image parser: ${error.message ?? error}\n`);
  process.exitCode = 1;
}
