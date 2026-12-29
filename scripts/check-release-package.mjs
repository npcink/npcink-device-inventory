import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const zipPath = path.resolve(repoRoot, process.argv[2] || "release/npcink-device-inventory.zip");
const slug = "npcink-device-inventory";

if (!existsSync(zipPath)) {
  console.error(`Release package not found: ${path.relative(repoRoot, zipPath)}`);
  process.exit(1);
}

const entries = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
  .split(/\r?\n/)
  .filter(Boolean);

const requiredEntries = [
  `${slug}/bin/npcink-inventory.mjs`,
  `${slug}/npcink-device-inventory.php`,
  `${slug}/includes/v3/class-npcink-device-inventory-v3-rest.php`,
  `${slug}/includes/v3/class-npcink-device-inventory-cli.php`,
  `${slug}/includes/v3/services/class-npcink-device-inventory-query.php`,
  `${slug}/includes/v3/class-npcink-device-inventory-assistant-auth.php`,
  `${slug}/includes/v3/rest/class-npcink-device-inventory-assistant-controller.php`,
  `${slug}/includes/v3/services/class-npcink-device-inventory-collection-service.php`,
  `${slug}/includes/v3/services/class-npcink-device-inventory-facts.php`,
  `${slug}/admin/partials/npcink-device-inventory-admin-menu.php`,
  `${slug}/vite-admin/dist/index.js`,
  `${slug}/vite-admin/dist/index.css`,
  `${slug}/vite-admin/src/main.tsx`,
  `${slug}/vite-admin/src/pages/index.tsx`,
  `${slug}/vite-admin/package.json`,
  `${slug}/vite-admin/package-lock.json`,
  `${slug}/vite-admin/vite.config.ts`,
  `${slug}/README.txt`,
  `${slug}/LICENSE.txt`,
];

const forbiddenPatterns = [
  /(^|\/)\.git(\/|$)/,
  /(^|\/)\.DS_Store$/,
  /(^|\/)__MACOSX(\/|$)/,
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)vendor(\/|$)/,
  /(^|\/)release(\/|$)/,
  /(^|\/)设备数据备份(\/|$)/,
  /device-inventory-current\.png$/,
  /vite-admin\/tests(\/|$)/,
  /vite-admin\/scripts(\/|$)/,
  /ele-rs(\/|$)/,
  /sj\/.*\.zip$/,
];

const missingRequired = requiredEntries.filter((entry) => !entries.includes(entry));
const outsideRoot = entries.filter((entry) => !entry.startsWith(`${slug}/`));
const forbidden = entries.filter((entry) => forbiddenPatterns.some((pattern) => pattern.test(entry)));

if (missingRequired.length || outsideRoot.length || forbidden.length) {
  console.error("Release package check failed.");
  if (missingRequired.length) {
    console.error(`Missing required entries:\n${missingRequired.join("\n")}`);
  }
  if (outsideRoot.length) {
    console.error(`Entries outside plugin root:\n${outsideRoot.join("\n")}`);
  }
  if (forbidden.length) {
    console.error(`Forbidden entries:\n${forbidden.join("\n")}`);
  }
  process.exit(1);
}

console.log(`Release package check passed: ${entries.length} entries in ${path.relative(repoRoot, zipPath)}`);
