import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';

// Reuse one pool across hot reloads and warm serverless invocations.
const globalForPg = globalThis as unknown as { pool?: pg.Pool };

export function pool(): pg.Pool {
  if (!globalForPg.pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    const created = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
    // A sleeping database closes idle connections. Without a listener, Node treats that as a crash.
    created.on('error', (error) => console.error('Idle database connection closed:', error.message));
    attachDatabasePool(created); // on Vercel: closes idle connections before the function is frozen
    globalForPg.pool = created;
  }
  return globalForPg.pool;
}

export type Db = Pick<pg.PoolClient, 'query'>;

export async function rows<T>(sql: string, params: unknown[] = [], db: Db = pool()): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}

/** Run fn in one transaction: everything commits, or nothing does. */
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
