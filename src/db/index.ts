import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { key } from "../model.ts";
import type { Item } from "../model.ts";

export type StoreData = {
  entries: Record<string, Item>;
  state: Record<string, unknown>;
};

const DATA_FILE =
  process.env.DATA_FILE || path.join(process.cwd(), "data", "store.json");

const g = globalThis as typeof globalThis & {
  __tenderScanStore?: StoreData;
  __tenderScanLoad?: Promise<StoreData>;
  __tenderScanWriteChain?: Promise<void>;
};

async function flush(serialized: string): Promise<void> {
  const tmp = `${DATA_FILE}.tmp`;
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  await writeFile(tmp, serialized, "utf8");
  for (let i = 0; i < 4; i++) {
    try {
      await rename(tmp, DATA_FILE);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if ((code === "EPERM" || code === "EBUSY") && i < 3) {
        await new Promise((r) => setTimeout(r, 50 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
}

function persist(store: StoreData): Promise<void> {
  const serialized = JSON.stringify(store, null, 2);
  const next = (g.__tenderScanWriteChain ?? Promise.resolve())
    .catch(() => {})
    .then(() => flush(serialized));
  g.__tenderScanWriteChain = next;
  return next;
}

async function loadFromDisk(): Promise<StoreData> {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const store: StoreData = {
      entries:
        parsed.entries && typeof parsed.entries === "object"
          ? parsed.entries
          : {},
      state:
        parsed.state && typeof parsed.state === "object" ? parsed.state : {},
    };
    g.__tenderScanStore = store;
    return store;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      const empty: StoreData = { entries: {}, state: {} };
      g.__tenderScanStore = empty;
      await persist(empty);
      return empty;
    }
    throw err;
  }
}

export async function ensureStore(): Promise<StoreData> {
  if (g.__tenderScanStore) return g.__tenderScanStore;
  return (g.__tenderScanLoad ??= loadFromDisk().catch((err) => {
    g.__tenderScanLoad = undefined;
    throw err;
  }));
}

export async function readState<T>(id: string, fallback: T): Promise<T> {
  const store = await ensureStore();
  return id in store.state ? (store.state[id] as T) : fallback;
}

export async function writeState(id: string, value: unknown): Promise<void> {
  const store = await ensureStore();
  store.state[id] = value;
  await persist(store);
}

export async function deleteState(id: string): Promise<void> {
  const store = await ensureStore();
  if (!(id in store.state)) return;
  delete store.state[id];
  await persist(store);
}

export async function readAllState(): Promise<Record<string, unknown>> {
  const store = await ensureStore();
  return store.state;
}

export async function readAllItems(): Promise<Item[]> {
  const store = await ensureStore();
  return Object.values(store.entries);
}

export async function saveItems(items: Item[]): Promise<void> {
  if (!items.length) return;
  const store = await ensureStore();
  for (const item of items) {
    store.entries[key(item)] = item;
  }
  await persist(store);
}

export async function clearEntries(): Promise<void> {
  const store = await ensureStore();
  store.entries = {};
  delete store.state.at;
  delete store.state.logs;
  delete store.state.seed;
  await persist(store);
}

export async function tryAcquireLock(ttlMs = 900000): Promise<boolean> {
  const store = await ensureStore();
  const now = Date.now();
  const current = Number(store.state.lock ?? 0);
  if (current && current >= now - ttlMs) {
    return false;
  }
  store.state.lock = now;
  await persist(store);
  return true;
}
