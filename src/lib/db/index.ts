import { env } from '$env/dynamic/private';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { Pool } from '@neondatabase/serverless';
import * as schema from './schema';

const databaseUrl = env.DATABASE_URL;

if (!databaseUrl) {
	throw new Error('DATABASE_URL is not configured');
}

const pool = new Pool({ connectionString: databaseUrl });

export const db = drizzle(pool, { schema });
