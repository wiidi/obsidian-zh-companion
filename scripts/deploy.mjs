import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const manifestPath = path.join(rootDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
const pluginId = manifest.id;
const FILES = ["main.js", "manifest.json", "styles.css"];

const envVaults = (process.env.OBSIDIAN_VAULTS || "")
  .split(path.delimiter)
  .map((s) => s.trim())
  .filter(Boolean);

const targetVaults = process.argv.slice(2).length > 0 ? process.argv.slice(2) : envVaults;

if (targetVaults.length === 0) {
  console.error(
    'Please pass one or more vault paths as arguments or set OBSIDIAN_VAULTS.\nExample: node scripts/deploy.mjs "/path/to/vault"'
  );
  process.exit(1);
}

for (const file of FILES) {
  const src = path.join(rootDir, file);
  if (!fs.existsSync(src)) {
    console.error(`Missing build artifact: ${src}. Run "npm run build" first.`);
    process.exit(1);
  }
}

for (const vault of targetVaults) {
  if (!fs.existsSync(vault)) {
    console.warn(`Skipping missing vault: ${vault}`);
    continue;
  }
  const pluginDir = path.join(vault, ".obsidian", "plugins", pluginId);
  fs.mkdirSync(pluginDir, { recursive: true });
  for (const file of FILES) {
    fs.copyFileSync(path.join(rootDir, file), path.join(pluginDir, file));
  }
  console.log(`Deployed ${pluginId} -> ${pluginDir}`);
}
