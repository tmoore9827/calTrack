import { Capacitor } from "@capacitor/core";
import type { UsdaStoredFood } from "./usdaDb";

let searchFn: ((q: string, limit: number) => Promise<UsdaStoredFood[]>) | null = null;
let readyFn: (() => Promise<boolean>) | null = null;
let initialized = false;

/**
 * Initialize the appropriate USDA search backend based on platform.
 * - iOS (Capacitor native): Uses SQLite with FTS5 for instant search
 * - Web: Uses IndexedDB with cursor-based search (existing behavior)
 */
export async function initUsdaSearch(): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (Capacitor.isNativePlatform()) {
    // Mobile: use bundled SQLite database with FTS5
    const mod = await import("./usdaSqlite");
    await mod.initUsdaSqlite();
    searchFn = mod.searchUsdaSqlite;
    readyFn = async () => mod.isUsdaSqliteReady();
  } else {
    // Web: use IndexedDB (existing approach)
    const db = await import("./usdaDb");
    searchFn = db.searchUsdaLocal;
    readyFn = async () => {
      const meta = await db.getUsdaMeta();
      return meta.synced && meta.syncVersion >= db.SYNC_VERSION;
    };
  }
}

/**
 * Search USDA foods. Automatically uses the correct backend
 * (SQLite on native, IndexedDB on web).
 */
export async function searchUsda(query: string, limit = 10): Promise<UsdaStoredFood[]> {
  if (!searchFn) await initUsdaSearch();
  return searchFn!(query, limit);
}

/**
 * Check if the USDA database is ready for searching.
 */
export async function isUsdaReady(): Promise<boolean> {
  if (!readyFn) await initUsdaSearch();
  return readyFn!();
}
