#!/usr/bin/env node
/**
 * iOS pre-build script: builds the Next.js static export and syncs it to
 * the Capacitor iOS project with the bundled SQLite database.
 *
 * Usage:
 *   npm run ios:prebuild
 *
 * Prerequisites:
 *   - Run `npm run build-usda-sqlite` first to generate the SQLite database
 *   - Xcode and CocoaPods must be installed
 *
 * What this does:
 *   1. Verifies the SQLite database exists in public/assets/databases/
 *   2. Builds Next.js with static export (output: out/)
 *   3. Syncs everything to the Capacitor iOS project
 */

import { existsSync, statSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DB_PATH = resolve(ROOT, "public/assets/databases/usda-foods.db");

function run(cmd, label, env = {}) {
  console.log(`\n=== ${label} ===`);
  execSync(cmd, { cwd: ROOT, stdio: "inherit", timeout: 600_000, env: { ...process.env, ...env } });
}

async function main() {
  // 1. Check that the SQLite database exists
  if (!existsSync(DB_PATH)) {
    console.error("ERROR: SQLite database not found at:");
    console.error(`  ${DB_PATH}`);
    console.error("\nRun this first:");
    console.error("  npm run build-usda-sqlite");
    process.exit(1);
  }

  const dbSizeMB = (statSync(DB_PATH).size / 1024 / 1024).toFixed(1);
  console.log(`Found USDA SQLite database (${dbSizeMB} MB)`);

  // 2. Build Next.js static export (NEXT_OUTPUT=export triggers output: "export" in next.config.ts)
  run("npx next build", "Building Next.js static export", { NEXT_OUTPUT: "export" });

  // 3. Sync to Capacitor iOS
  run("npx cap sync ios", "Syncing to Capacitor iOS");

  console.log("\n=== Done! ===");
  console.log("The iOS project is ready. Open it with:");
  console.log("  npm run ios:open");
  console.log("\nOr run directly on a simulator:");
  console.log("  npm run ios:run");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
