import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from "@capacitor-community/sqlite";
import type { UsdaStoredFood } from "./usdaDb";

const sqlite = new SQLiteConnection(CapacitorSQLite);
let db: SQLiteDBConnection | null = null;
const DB_NAME = "usda-foods";

// Must match the version written by scripts/build-usda-sqlite.mjs
export const SQLITE_DB_VERSION = 3;

/**
 * Initialize SQLite: copy the bundled database from app assets on first launch,
 * open a connection, and verify the version. On app updates with a newer database,
 * re-copies from assets automatically.
 */
export async function initUsdaSqlite(): Promise<boolean> {
  try {
    // Check if database already exists on device
    const exists = await sqlite.isDatabase(DB_NAME);

    if (!exists.result) {
      // First launch: copy pre-built DB from app bundle assets
      console.log("[USDA SQLite] First launch — copying database from assets...");
      await sqlite.copyFromAssets(false);
    } else {
      // Database exists — check if app update shipped a newer version
      const tempDb = await sqlite.createConnection(DB_NAME, false, "no-encryption", 1, false);
      await tempDb.open();
      const meta = await tempDb.query("SELECT value FROM meta WHERE key = 'version'");
      await tempDb.close();
      await sqlite.closeConnection(DB_NAME, false);

      const currentVersion = parseInt(meta.values?.[0]?.value ?? "0");
      if (currentVersion < SQLITE_DB_VERSION) {
        console.log(`[USDA SQLite] Outdated DB (v${currentVersion} -> v${SQLITE_DB_VERSION}), re-copying from assets...`);
        await sqlite.copyFromAssets(true); // overwrite existing
      }
    }

    // Open the database connection
    db = await sqlite.createConnection(DB_NAME, false, "no-encryption", 1, false);
    await db.open();
    console.log("[USDA SQLite] Database ready");
    return true;
  } catch (err) {
    console.error("[USDA SQLite] Init failed:", err);
    db = null;
    return false;
  }
}

/**
 * Sanitize user input for FTS5 MATCH queries.
 * Strips special characters and adds prefix wildcards for partial matching.
 * e.g. "chicken breast" -> "chicken* breast*"
 */
function sanitizeFtsQuery(raw: string): string {
  const cleaned = raw.replace(/[*"(){}[\]:^~!@#$%&]/g, "").trim();
  if (!cleaned) return "";
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => `${t}*`)
    .join(" ");
}

/**
 * Search USDA foods using FTS5 full-text search.
 * Returns results ranked by relevance in ~1-5ms.
 */
export async function searchUsdaSqlite(query: string, limit = 10): Promise<UsdaStoredFood[]> {
  if (!db || query.trim().length < 2) return [];

  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) return [];

  try {
    const result = await db.query(
      `SELECT f.fdc_id, f.name, f.calories, f.protein, f.carbs, f.fat,
              f.serving, f.serving_g, f.category
       FROM foods_fts
       JOIN foods f ON f.fdc_id = foods_fts.rowid
       WHERE foods_fts MATCH ?
       ORDER BY rank
       LIMIT ?`,
      [ftsQuery, limit]
    );

    return (result.values ?? []).map((row) => ({
      fdcId: row.fdc_id as number,
      name: row.name as string,
      nameLower: (row.name as string).toLowerCase(),
      calories: row.calories as number,
      protein: row.protein as number,
      carbs: row.carbs as number,
      fat: row.fat as number,
      serving: row.serving as string,
      servingGrams: row.serving_g as number,
      category: row.category as string,
    }));
  } catch (err) {
    console.error("[USDA SQLite] Search failed:", err);
    return [];
  }
}

/** Check if SQLite database is initialized and ready */
export function isUsdaSqliteReady(): boolean {
  return db !== null;
}
