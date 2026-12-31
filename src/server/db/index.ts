import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzleNodePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { config } from "@/server/config";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

let pool: Pool;
let database: AppDatabase;

if (config.DEMO_MODE) {
  // Static demo builds run against an in-process Postgres (PGlite). Migrations
  // and demo rows are applied lazily on the first query, so every build worker
  // starts from the same deterministic dataset without an external database or
  // credentials.
  const pglite = new PGlite();
  let ready: Promise<void> | undefined;

  const ensureReady = (): Promise<void> => {
    if (!ready) {
      ready = (async () => {
        await pglite.waitReady;
        const { applyDemoMigrations, seedDemoData } = await import("@/server/demo/seed");
        await applyDemoMigrations(pglite);
        const seedDb = drizzlePglite(pglite, { schema });
        await seedDemoData(seedDb);
      })();
    }
    return ready;
  };

  const demoClient = {
    query: async (query: string, params?: unknown[], options?: unknown) => {
      await ensureReady();
      return pglite.query(query, params, options as never);
    },
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      await ensureReady();
      return pglite.transaction(callback as never);
    },
  };

  database = drizzlePglite(demoClient as never, { schema }) as unknown as AppDatabase;
  pool = undefined as unknown as Pool;
} else {
  pool = new Pool({ connectionString: config.DATABASE_URL });
  database = drizzleNodePg(pool, { schema });
}

export const db = database;
export { pool };
