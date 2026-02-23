/**
 * SQLite database access for iOS (via @capacitor-community/sqlite).
 *
 * On iOS, the USDA food database is bundled as a pre-populated SQLite file
 * with FTS5 full-text search. On first launch, the Capacitor plugin copies
 * it from the app bundle to writable device storage (~1s one-time).
 *
 * Search uses FTS5 MATCH queries — ~1-5ms response time vs the O(n) cursor
 * scan used by the web/IndexedDB approach.
 */

import { Capacitor } from "@capacitor/core";
import type { UsdaStoredFood } from "./usdaDb";

const DB_NAME = "usda-foods";

// Use the actual types from @capacitor-community/sqlite
type SQLiteConnectionType = import("@capacitor-community/sqlite").SQLiteConnection;
type SQLiteDBConnectionType = import("@capacitor-community/sqlite/dist/esm/definitions").ISQLiteDBConnection;

let sqliteConn: SQLiteConnectionType | null = null;
let dbConn: SQLiteDBConnectionType | null = null;

/** Check if we should use the native SQLite path (iOS only) */
export function isNativeSqliteAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
}

/** Lazily import and initialize the SQLite connection wrapper */
async function getSqliteConnection(): Promise<SQLiteConnectionType> {
  if (sqliteConn) return sqliteConn;
  const mod = await import("@capacitor-community/sqlite");
  sqliteConn = new mod.SQLiteConnection(mod.CapacitorSQLite);
  return sqliteConn;
}

/**
 * Initialize the SQLite database:
 * 1. Copy the pre-populated DB from app assets to device storage (first launch only)
 * 2. Open a read-only connection
 */
export async function initSqliteDb(): Promise<void> {
  if (dbConn) return;

  const conn = await getSqliteConnection();

  // Copy bundled database from app assets to writable storage
  // This is a no-op if the file already exists (unless overwrite: true)
  await conn.copyFromAssets(false);

  dbConn = await conn.createConnection(DB_NAME, false, "no-encryption", 1, true);
  await dbConn.open();
}

/**
 * Search foods using FTS5 full-text search.
 * Supports prefix matching (e.g., "chick" matches "chicken").
 *
 * Returns results in ~1-5ms vs ~200-500ms for the IndexedDB cursor scan.
 */
export async function searchSqlite(query: string, limit = 10): Promise<UsdaStoredFood[]> {
  if (query.trim().length < 2) return [];

  await initSqliteDb();
  if (!dbConn) throw new Error("SQLite connection not initialized");

  // Escape FTS5 special characters and add prefix matching
  const escaped = query.replace(/['"*()]/g, "").trim();
  if (!escaped) return [];
  const ftsQuery = escaped.split(/\s+/).map((w) => `"${w}"*`).join(" ");

  const result = await dbConn.query(
    `SELECT f.fdc_id, f.name, f.calories, f.protein, f.carbs, f.fat,
            f.serving, f.serving_grams, f.category
     FROM foods_fts fts
     JOIN foods f ON f.fdc_id = fts.rowid
     WHERE foods_fts MATCH ?
     ORDER BY rank
     LIMIT ?`,
    [ftsQuery, limit]
  );

  return (result.values || []).map(mapRowToFood);
}

/** Get total food count from SQLite */
export async function getSqliteFoodCount(): Promise<number> {
  await initSqliteDb();
  if (!dbConn) return 0;

  const result = await dbConn.query("SELECT COUNT(*) as cnt FROM foods");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((result.values?.[0] as any)?.cnt as number) || 0;
}

/** Close the database connection (e.g., on app backgrounding) */
export async function closeSqliteDb(): Promise<void> {
  if (dbConn && sqliteConn) {
    await sqliteConn.closeConnection(DB_NAME, true);
    dbConn = null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRowToFood(row: any): UsdaStoredFood {
  return {
    fdcId: row.fdc_id as number,
    name: row.name as string,
    nameLower: (row.name as string).toLowerCase(),
    calories: row.calories as number,
    protein: row.protein as number,
    carbs: row.carbs as number,
    fat: row.fat as number,
    serving: row.serving as string,
    servingGrams: row.serving_grams as number,
    category: row.category as string,
  };
}
