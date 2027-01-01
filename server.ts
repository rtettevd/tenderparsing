import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearEntries,
  deleteState,
  ensureStore,
  readAllItems,
  readAllState,
  readState,
  saveItems,
  tryAcquireLock,
  writeState,
} from "./src/db/index.ts";
import { collect } from "./src/collect.ts";
import { automatic, defaults } from "./src/model.ts";
import type { Log, Settings } from "./src/model.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";

async function initStore() {
  await ensureStore();
  // Clean up legacy auto-seeded snapshot data only if the user never ran a real search
  const wasSeeded = await readState<boolean>("seed", false);
  const existingLogs = await readState<Log[]>("logs", []);
  if (wasSeeded && (!Array.isArray(existingLogs) || !existingLogs.length)) {
    await clearEntries();
  }
}

let ready: Promise<void> | undefined;
async function startStore() {
  await (ready ??= initStore().catch((err) => {
    ready = undefined;
    throw err;
  }));
}

async function main() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      await ensureStore();
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  app.get("/api/data", async (_req, res) => {
    try {
      await startStore();
      const meta = await readAllState();
      const savedSettings =
        meta.settings && typeof meta.settings === "object"
          ? (meta.settings as Partial<Settings>)
          : {};
      res.json({
        settings: { ...defaults, ...savedSettings },
        favorites: meta.favorites ?? [],
        workStatuses:
          meta.workStatuses && typeof meta.workStatuses === "object"
            ? meta.workStatuses
            : {},
        logs: meta.logs ?? [],
        at: typeof meta.at === "string" ? meta.at : "",
        items: await readAllItems(),
      });
    } catch (err) {
      console.error("GET /api/data error:", err);
      res.status(500).json({ error: "Failed to read local store" });
    }
  });

  app.post("/api/data", async (req, res) => {
    try {
      await startStore();
      const { action, value } = req.body ?? {};

      if (
        action === "favorites" ||
        action === "settings" ||
        action === "workStatuses"
      ) {
        await writeState(action, value);
        res.json({ ok: true });
        return;
      }

      if (action === "clear") {
        await clearEntries();
        res.json({ ok: true });
        return;
      }

      if (action !== "run" && action !== "tick" && action !== "test") {
        res.status(400).end();
        return;
      }

      const saved = await readState<Partial<Settings>>("settings", {});
      const s: Settings =
        action === "run" && value
          ? { ...defaults, ...saved, ...value }
          : { ...defaults, ...saved };
      const now = new Date();
      const day = now.toDateString();

      if (
        action === "tick" &&
        (!s.daily ||
          now.toTimeString().slice(0, 5) < s.time ||
          (await readState("lastDay", "")) === day)
      ) {
        res.json({ skip: true });
        return;
      }

      const acquired = await tryAcquireLock(900000);
      if (!acquired) {
        res.json({ busy: true });
        return;
      }

      try {
        if (action === "tick") await writeState("lastDay", day);
        const sources = automatic.filter((a) =>
          action === "test" ? a === value : s.enabled.includes(a),
        );
        const logs = [...(await readState<Log[]>("logs", []))];
        let total = 0;

        await Promise.all(
          sources.map(async (source) => {
            const r = await collect(
              source,
              action === "test"
                ? { ...defaults, searchMode: "keywords", words: "кадастр" }
                : s,
            );
            await saveItems(r.items);
            total += r.items.length;
            logs.unshift(r.log);
          }),
        );

        await writeState("logs", logs.slice(0, 300));
        if (sources.length) await writeState("at", new Date().toISOString());

        res.json({
          total,
          issues: logs.slice(0, sources.length).filter((l) => !l.ok).length,
        });
      } finally {
        await deleteState("lock");
      }
    } catch (err) {
      console.error("POST /api/data error:", err);
      res.status(500).json({ error: "Failed to process request" });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`TenderScan server running on http://127.0.0.1:${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
