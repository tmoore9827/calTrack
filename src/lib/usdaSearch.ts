/**
 * Unified USDA food search — automatically picks the right backend:
 *
 * - iOS (Capacitor): SQLite with FTS5 (~1-5ms queries, bundled database)
 * - Web (Vercel/browser): IndexedDB with cursor scan (existing approach)
 *
 * Usage:
 *   import { searchUsda, getUsdaCount } from "@/lib/usdaSearch";
 *   const results = await searchUsda("chicken breast", 20);
 */

import { searchUsdaLocal, getUsdaFoodCount } from "./usdaDb";
import type { UsdaStoredFood } from "./usdaDb";

let useSqlite: boolean | null = null;
let sqliteModule: typeof import("./sqliteDb") | null = null;

async function shouldUseSqlite(): Promise<boolean> {
  if (useSqlite !== null) return useSqlite;

  try {
    const mod = await import("./sqliteDb");
    sqliteModule = mod;
    useSqlite = mod.isNativeSqliteAvailable();
  } catch {
    useSqlite = false;
  }

  return useSqlite;
}

/** Search USDA foods using the best available backend */
export async function searchUsda(query: string, limit = 10): Promise<UsdaStoredFood[]> {
  if (await shouldUseSqlite()) {
    return sqliteModule!.searchSqlite(query, limit);
  }
  return searchUsdaLocal(query, limit);
}

/** Get total food count from the active backend */
export async function getUsdaCount(): Promise<number> {
  if (await shouldUseSqlite()) {
    return sqliteModule!.getSqliteFoodCount();
  }
  return getUsdaFoodCount();
}
