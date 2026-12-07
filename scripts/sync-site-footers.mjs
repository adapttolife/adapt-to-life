import {
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC = join(ROOT, "public");
const CANONICAL = readFileSync(join(PUBLIC, "events.html"), "utf8");
const footerMatch = CANONICAL.match(/<footer class="footer">[\s\S]*?<\/footer>/);

if (!footerMatch) {
  throw new Error("public/events.html is missing the canonical site footer");
}

const footer = footerMatch[0];
const skip = new Set(["admin"]);

function htmlFiles(directory) {
  const files = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const relativePath = relative(PUBLIC, path).replaceAll("\\", "/");

    if (entry.isDirectory()) {
      if (!skip.has(entry.name)) files.push(...htmlFiles(path));
      continue;
    }

    if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push({ path, relativePath });
    }
  }

  return files;
}

let changed = 0;

for (const { path, relativePath } of htmlFiles(PUBLIC)) {
  if (relativePath === "events.html") continue;

  const html = readFileSync(path, "utf8");
  if (html.includes("noindex")) continue;

  let updated = html;
  const footerPattern = /<footer class="footer">[\s\S]*?<\/footer>/;

  if (footerPattern.test(updated)) {
    let firstFooter = true;
    updated = updated.replace(/<footer class="footer">[\s\S]*?<\/footer>/g, () => {
      if (!firstFooter) return "";
      firstFooter = false;
      return footer;
    });
  } else if (updated.includes("</main>")) {
    updated = updated.replace("</main>", `</main>\n\n${footer}`);
  } else {
    continue;
  }

  if (updated !== html) {
    writeFileSync(path, updated);
    changed++;
  }
}

console.log(`synchronized the shared footer on ${changed} public page(s)`);
