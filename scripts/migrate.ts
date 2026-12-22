import { readFile } from 'node:fs/promises';
import { pool } from '../lib/db';

await pool().query(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
await pool().end();
console.log('Schema is up to date');
