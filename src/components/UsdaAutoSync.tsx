"use client";

import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";

export default function UsdaAutoSync() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    (async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          // Mobile: initialize SQLite (copies bundled DB on first launch)
          const { initUsdaSearch } = await import("@/lib/usdaSearch");
          await initUsdaSearch();
          console.log("[USDA] SQLite database ready");
        } else {
          // Web: sync from static JSON into IndexedDB
          const { getUsdaMeta, SYNC_VERSION } = await import("@/lib/usdaDb");
          const { syncUsdaDatabase } = await import("@/lib/usdaApi");
          const meta = await getUsdaMeta();

          if (meta.synced && meta.syncVersion >= SYNC_VERSION) return;

          if (meta.synced && meta.syncVersion < SYNC_VERSION) {
            console.log(`[USDA Sync] Outdated version (v${meta.syncVersion} -> v${SYNC_VERSION}), re-syncing...`);
          } else {
            console.log("[USDA Sync] First sync, downloading food database...");
          }

          await syncUsdaDatabase(() => {});
        }
      } catch (err) {
        console.warn("[USDA Sync] Background sync failed:", err);
      }
    })();
  }, []);

  return null;
}
