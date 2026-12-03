import { env } from "../config/env.js";
import { SqliteNovaStore } from "./sqliteStore.js";
import { SupabaseNovaStore } from "./supabaseStore.js";
import type { NovaStore } from "./types.js";

let storeInstance: NovaStore | null = null;

export function getStore(): NovaStore {
  if (!storeInstance) {
    storeInstance =
      env.databaseMode === "supabase" ? new SupabaseNovaStore() : new SqliteNovaStore(env.sqlitePath);
  }
  return storeInstance;
}

export function setStoreForTesting(store: NovaStore) {
  storeInstance = store;
}
