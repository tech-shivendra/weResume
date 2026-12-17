import { env } from "../config/env.js";
import { SqliteWeResumeStore } from "./sqliteStore.js";
import { SupabaseWeResumeStore } from "./supabaseStore.js";
import type { WeResumeStore } from "./types.js";

let storeInstance: WeResumeStore | null = null;

export function getStore(): WeResumeStore {
  if (!storeInstance) {
    storeInstance =
      env.databaseMode === "supabase" ? new SupabaseWeResumeStore() : new SqliteWeResumeStore(env.sqlitePath);
  }
  return storeInstance;
}

export function setStoreForTesting(store: WeResumeStore) {
  storeInstance = store;
}
