import { readFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";

async function collect(dir: string): Promise<string[]> { const output: string[] = []; for (const item of await readdir(dir, { withFileTypes: true })) { const path = `${dir}/${item.name}`; if (item.isDirectory()) output.push(...await collect(path)); else if (/\.(ts|vue|js)$/.test(item.name)) output.push(path); } return output; }
const files = [...await collect("src"), ...await collect("server"), ...await collect("scripts")];
const violations: string[] = [];
for (const file of files) {
  if (file === "scripts/check-security.ts") continue;
  const text = await readFile(file, "utf8");
  if (/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(text)) violations.push(`${file}: external URL`);
  if (/v-html|navigator\.clipboard|mediaDevices|getUserMedia|serviceWorker/.test(text)) violations.push(`${file}: forbidden browser capability`);
  if (/console\.(log|error|warn)\([^\n]*(secret|password|token|code)/i.test(text)) violations.push(`${file}: sensitive logging`);
}
if (violations.length) { console.error(violations.join("\n")); process.exit(1); }
console.log(`security check passed: ${files.length} files`);
