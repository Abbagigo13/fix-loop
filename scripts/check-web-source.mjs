import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "web", "src");
const forbidden = [
  { label: "API_BASE", pattern: /\bAPI_BASE\b/ },
  { label: "localhost:8787", pattern: /localhost:8787/ },
];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

const violations = [];
for (const file of await walk(sourceDir)) {
  const content = await readFile(file, "utf8");
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of forbidden) {
      if (rule.pattern.test(line)) {
        violations.push(
          `${path.relative(root, file)}:${index + 1} contains forbidden "${rule.label}"`
        );
      }
    }
  });
}

if (violations.length > 0) {
  console.error("web/src source check failed:");
  for (const violation of violations) {
    console.error(`- ${violation}`);
  }
  process.exit(1);
}

console.log("web/src source check passed: no API_BASE or localhost:8787 references.");
