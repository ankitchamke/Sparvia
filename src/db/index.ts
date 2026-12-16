import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  assertValidPostgresConnectionParams,
  getRequiredServerEnvVar,
} from "@/lib/env";
import * as schema from "./schema";

export type SparviaDatabase = NodePgDatabase<typeof schema>;
export type SparviaTransaction = Parameters<
  Parameters<SparviaDatabase["transaction"]>[0]
>[0];
export type SparviaDbOrTx = SparviaDatabase | SparviaTransaction;

const globalForDb = globalThis as unknown as {
  sparviaPool?: Pool;
  sparviaDb?: SparviaDatabase;
};

/**
 * Returns a shared node-postgres Pool bound to the pooled DATABASE_URL.
 * Reuses a global singleton in development so hot reload does not leak pools.
 */
export function getDbPool(): Pool {
  if (!globalForDb.sparviaPool) {
    const connectionString = getRequiredServerEnvVar("DATABASE_URL");
    assertValidPostgresConnectionParams(connectionString, "DATABASE_URL");
    globalForDb.sparviaPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  return globalForDb.sparviaPool;
}

/**
 * Returns the Drizzle ORM database instance backed by the pooled connection.
 */
export function getDb(): SparviaDatabase {
  if (!globalForDb.sparviaDb) {
    globalForDb.sparviaDb = drizzle(getDbPool(), { schema });
  }

  return globalForDb.sparviaDb;
}
