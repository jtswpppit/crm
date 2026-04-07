import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import * as schema from '../src/lib/db/schema.ts';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const db = drizzle(pool, { schema });

await db.update(schema.users)
	.set({ email: 'admin@jtswppp.com' })
	.where(eq(schema.users.email, 'admin@fieldops.com'));

console.log('Email updated to admin@jtswppp.com');
await pool.end();
