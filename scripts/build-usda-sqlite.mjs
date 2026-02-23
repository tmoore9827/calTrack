#!/usr/bin/env node
/**
 * Download the full USDA FoodData Central database via bulk CSV downloads
 * and output a SQLite database with FTS5 full-text search.
 *
 * This is the mobile-optimized counterpart of download-usda.mjs (JSON for web).
 * The SQLite file is bundled in the iOS app via Capacitor for instant offline search.
 *
 * Usage:
 *   node scripts/build-usda-sqlite.mjs
 *
 * Output: public/assets/databases/usda-foods.db (~25-35MB)
 */

import { mkdirSync, createReadStream, rmSync, statSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";
import { createInterface } from "readline";
import Database from "better-sqlite3";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = resolve(__dirname, "../public/assets/databases");
const OUTPUT_PATH = join(OUTPUT_DIR, "usda-foods.db");
const TEMP_DIR = resolve(__dirname, "../.usda-temp");

const BASE_URL = "https://fdc.nal.usda.gov/fdc-datasets";
const DATASETS = [
  { name: "SR Legacy", file: "FoodData_Central_sr_legacy_food_csv_2018-04.zip", dataType: "sr_legacy_food" },
  { name: "Foundation", file: "FoodData_Central_foundation_food_csv_2024-10-31.zip", dataType: "foundation_food" },
  { name: "Branded", file: "FoodData_Central_branded_food_csv_2024-10-31.zip", dataType: "branded_food" },
];

const ENERGY = 1008, PROTEIN = 1003, FAT = 1004, CARBS = 1005;
const NUTRIENT_IDS = [ENERGY, PROTEIN, FAT, CARBS];
const NUTRIENT_SET = new Set(NUTRIENT_IDS);

const MAX_NAME_LENGTH = 80;
const DB_VERSION = 3;

// Full category names (SQLite has plenty of space, no need for single-char codes)
function mapCategory(cat) {
  if (!cat) return "usda";
  const c = cat.toLowerCase();
  if (/poultry|beef|pork|lamb|fish|seafood|meat/.test(c)) return "protein";
  if (/dairy|cheese|milk|yogurt/.test(c)) return "dairy";
  if (/cereal|grain|bread|pasta|baked|rice/.test(c)) return "grain";
  if (/fruit/.test(c)) return "fruit";
  if (/vegetable|legume/.test(c)) return "vegetable";
  if (/nut|seed/.test(c)) return "snack";
  if (/beverage/.test(c)) return "beverage";
  if (/bean|pea|lentil/.test(c)) return "legume";
  if (/restaurant|fast food/.test(c)) return "restaurant";
  return "usda";
}

function cleanName(str) {
  let name = str.toLowerCase().split(/[\s,]+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const words = name.split(" ");
  if (words.length >= 3) {
    const first = words[0].toLowerCase();
    const second = words[1].toLowerCase();
    if (first === second) {
      name = words.slice(1).join(" ");
    }
  }
  if (name.length > MAX_NAME_LENGTH) {
    name = name.slice(0, MAX_NAME_LENGTH - 1) + "\u2026";
  }
  return name;
}

function parseCSVLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

async function streamCSV(filePath, fn) {
  const rl = createInterface({
    input: createReadStream(filePath, "utf8"),
    crlfDelay: Infinity,
  });
  let headerIdx = null;
  let count = 0;
  for await (const line of rl) {
    if (!headerIdx) {
      const headers = parseCSVLine(line).map((h) => h.replace(/^\uFEFF/, "").trim());
      headerIdx = {};
      for (let i = 0; i < headers.length; i++) headerIdx[headers[i]] = i;
      continue;
    }
    const fields = parseCSVLine(line);
    fn(fields, headerIdx);
    count++;
  }
  return { headerIdx, count };
}

function findFile(dir, name) {
  try {
    const result = execSync(`find "${dir}" -name "${name}" -type f`, {
      encoding: "utf8",
      timeout: 10_000,
    }).trim().split("\n")[0];
    return result || null;
  } catch {
    return null;
  }
}

function prefilterNutrientCSV(inputPath, outputPath) {
  const header = execSync(`head -1 "${inputPath}"`, { encoding: "utf8" }).trim();
  const cols = header.replace(/^\uFEFF/, "").split(",").map((h) => h.replace(/"/g, "").trim());
  const nutrientColIdx = cols.indexOf("nutrient_id") + 1;

  if (nutrientColIdx === 0) {
    throw new Error(`nutrient_id column not found in ${inputPath}. Headers: ${cols.join(", ")}`);
  }

  console.log(`  Pre-filtering nutrient CSV (column ${nutrientColIdx})...`);
  const ids = NUTRIENT_IDS.join("|");
  execSync(
    `head -1 "${inputPath}" > "${outputPath}" && awk -F',' '$${nutrientColIdx} ~ /^"?(${ids})"?$/' "${inputPath}" >> "${outputPath}"`,
    { timeout: 300_000, maxBuffer: 10 * 1024 * 1024 }
  );

  const origSize = (statSync(inputPath).size / 1024 / 1024).toFixed(1);
  const filtSize = (statSync(outputPath).size / 1024 / 1024).toFixed(1);
  console.log(`  Filtered: ${origSize} MB -> ${filtSize} MB`);
}

function downloadAndExtract(file, extractDir) {
  const url = `${BASE_URL}/${file}`;
  const zipPath = join(TEMP_DIR, file);

  console.log(`  Downloading ${url}...`);
  execSync(`curl -fSL --retry 3 --retry-delay 5 -o "${zipPath}" "${url}"`, {
    stdio: "inherit",
    timeout: 600_000,
  });

  const zipSizeMB = (statSync(zipPath).size / 1024 / 1024).toFixed(1);
  console.log(`  Downloaded (${zipSizeMB} MB). Extracting...`);

  mkdirSync(extractDir, { recursive: true });
  execSync(`unzip -o "${zipPath}" -d "${extractDir}"`, {
    stdio: "inherit",
    timeout: 300_000,
  });

  rmSync(zipPath, { force: true });
  console.log("  Extracted.");
}

async function main() {
  const startTime = Date.now();
  let totalFoods = 0;

  rmSync(TEMP_DIR, { recursive: true, force: true });
  mkdirSync(TEMP_DIR, { recursive: true });
  mkdirSync(OUTPUT_DIR, { recursive: true });

  // Remove old database if exists
  rmSync(OUTPUT_PATH, { force: true });

  // Create SQLite database with performance pragmas
  const db = new Database(OUTPUT_PATH);
  db.pragma("journal_mode = OFF");
  db.pragma("synchronous = OFF");
  db.pragma("cache_size = -64000"); // 64MB cache

  // Create main foods table
  db.exec(`
    CREATE TABLE foods (
      fdc_id    INTEGER PRIMARY KEY,
      name      TEXT NOT NULL,
      calories  INTEGER NOT NULL,
      protein   INTEGER NOT NULL,
      carbs     INTEGER NOT NULL,
      fat       INTEGER NOT NULL,
      serving   TEXT NOT NULL,
      serving_g INTEGER NOT NULL,
      category  TEXT NOT NULL
    )
  `);

  // Prepare insert statement
  const insertFood = db.prepare(`
    INSERT OR IGNORE INTO foods (fdc_id, name, calories, protein, carbs, fat, serving, serving_g, category)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Batch insert transaction for performance
  const BATCH_SIZE = 10000;
  let batch = [];

  function flushBatch() {
    if (batch.length === 0) return;
    const insertMany = db.transaction((rows) => {
      for (const row of rows) {
        insertFood.run(...row);
      }
    });
    insertMany(batch);
    batch = [];
  }

  for (const dataset of DATASETS) {
    console.log(`\n=== ${dataset.name} ===`);
    const datasetStart = Date.now();

    const extractDir = join(TEMP_DIR, dataset.dataType);
    downloadAndExtract(dataset.file, extractDir);

    const foodCsv = findFile(extractDir, "food.csv");
    if (!foodCsv) throw new Error(`food.csv not found for ${dataset.name}`);
    const csvDir = dirname(foodCsv);

    // Step 1: Read categories
    const categories = new Map();
    const catFile = findFile(csvDir, "food_category.csv");
    if (catFile) {
      await streamCSV(catFile, (fields, idx) => {
        categories.set(fields[idx.id], fields[idx.description]);
      });
      console.log(`  ${categories.size} categories`);
    }

    // Step 2: Read servings for branded foods
    const servings = new Map();
    if (dataset.dataType === "branded_food") {
      const brandedFile = findFile(csvDir, "branded_food.csv");
      if (brandedFile) {
        console.log("  Reading serving sizes...");
        await streamCSV(brandedFile, (fields, idx) => {
          const size = parseFloat(fields[idx.serving_size]);
          if (size > 0) {
            servings.set(fields[idx.fdc_id], [size, (fields[idx.serving_size_unit] || "g").toLowerCase()]);
          }
        });
        console.log(`  ${servings.size} serving sizes`);
      }
    }

    // Step 3: Pre-filter nutrient CSV with awk, then read into compact Map
    const nutrientFile = findFile(csvDir, "food_nutrient.csv");
    if (!nutrientFile) throw new Error(`food_nutrient.csv not found for ${dataset.name}`);

    const filteredPath = join(TEMP_DIR, `${dataset.dataType}_nutrients_filtered.csv`);
    prefilterNutrientCSV(nutrientFile, filteredPath);

    console.log("  Reading filtered nutrients...");
    const nutrients = new Map();
    let nutrientMatches = 0;

    await streamCSV(filteredPath, (fields, idx) => {
      const nutrientId = parseInt(fields[idx.nutrient_id]);
      if (!NUTRIENT_SET.has(nutrientId)) return;
      const fdcId = fields[idx.fdc_id];
      let arr = nutrients.get(fdcId);
      if (!arr) {
        arr = new Float64Array(4);
        nutrients.set(fdcId, arr);
      }
      const amount = parseFloat(fields[idx.amount]) || 0;
      if (nutrientId === ENERGY) arr[0] = amount;
      else if (nutrientId === PROTEIN) arr[1] = amount;
      else if (nutrientId === FAT) arr[2] = amount;
      else if (nutrientId === CARBS) arr[3] = amount;
      nutrientMatches++;
    });
    console.log(`  ${nutrientMatches.toLocaleString()} nutrient values matched`);
    rmSync(filteredPath, { force: true });

    // Step 4: Stream food.csv -> insert into SQLite
    console.log("  Inserting foods into SQLite...");
    let datasetCount = 0;

    await streamCSV(foodCsv, (fields, idx) => {
      const fdcId = fields[idx.fdc_id];
      const n = nutrients.get(fdcId);
      if (!n) return;

      const cal100 = n[0], pro100 = n[1], fat100 = n[2], carb100 = n[3];
      if (cal100 <= 0) return;

      const srv = servings.get(fdcId);
      const sg = srv ? Math.round(srv[0]) : 100;
      const unit = srv ? srv[1] : "g";
      const serving = unit === "ml" ? `${sg}ml` : `${sg}g`;
      const scale = sg / 100;

      const catDesc = categories.get(fields[idx.food_category_id]) || "";

      batch.push([
        parseInt(fdcId),
        cleanName(fields[idx.description]),
        Math.round(cal100 * scale),
        Math.round(pro100 * scale),
        Math.round(carb100 * scale),
        Math.round(fat100 * scale),
        serving,
        sg,
        mapCategory(catDesc),
      ]);

      if (batch.length >= BATCH_SIZE) {
        flushBatch();
      }

      datasetCount++;
    });

    // Flush remaining batch
    flushBatch();

    totalFoods += datasetCount;
    const dsElapsed = ((Date.now() - datasetStart) / 1000).toFixed(0);
    console.log(`  Added ${datasetCount.toLocaleString()} foods in ${dsElapsed}s (${totalFoods.toLocaleString()} total)`);

    // Free memory before next dataset
    nutrients.clear();
    servings.clear();
    categories.clear();
    rmSync(extractDir, { recursive: true, force: true });
  }

  // Create FTS5 full-text search index
  console.log("\nBuilding FTS5 full-text search index...");
  db.exec(`
    CREATE VIRTUAL TABLE foods_fts USING fts5(
      name,
      content='foods',
      content_rowid='fdc_id',
      tokenize='unicode61 remove_diacritics 2'
    )
  `);
  db.exec("INSERT INTO foods_fts(foods_fts) VALUES('rebuild')");

  // Create category index for filtered searches
  db.exec("CREATE INDEX idx_foods_category ON foods(category)");

  // Write metadata
  db.exec(`
    CREATE TABLE meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  db.prepare("INSERT INTO meta VALUES (?, ?)").run("version", String(DB_VERSION));
  db.prepare("INSERT INTO meta VALUES (?, ?)").run("count", String(totalFoods));
  db.prepare("INSERT INTO meta VALUES (?, ?)").run("created_at", new Date().toISOString());

  // Optimize: VACUUM to compact the file
  console.log("Compacting database (VACUUM)...");
  db.exec("VACUUM");
  db.close();

  const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
  const sizeBytes = statSync(OUTPUT_PATH).size;
  const sizeMB = (sizeBytes / 1024 / 1024).toFixed(1);
  console.log(`\nBuilt SQLite database with ${totalFoods.toLocaleString()} foods in ${elapsed} minutes`);
  console.log(`Output: ${OUTPUT_PATH} (${sizeMB} MB)`);

  rmSync(TEMP_DIR, { recursive: true, force: true });
  console.log("Done!");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  try { rmSync(TEMP_DIR, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
