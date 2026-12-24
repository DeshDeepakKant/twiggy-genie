import pg from 'pg';
import { expect, it } from 'vitest';
import { rows } from '@/lib/db';

it('survives a database that closes idle connections', async () => {
  const [{ pid }] = await rows<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  const other = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await other.connect();
  await other.query('SELECT pg_terminate_backend($1)', [pid]);
  await other.end();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(await rows('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
});
