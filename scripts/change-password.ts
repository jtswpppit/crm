import { drizzle } from 'drizzle-orm/node-postgres';
import { hash } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import * as schema from '../src/lib/db/schema.ts';

const email = process.argv[2];
const newPassword = process.argv[3];

if (!email || !newPassword) {
	console.error('Usage: npx tsx scripts/change-password.ts <email> <newpassword>');
	process.exit(1);
}

const db = drizzle(process.env.DATABASE_URL!, { schema });
const passwordHash = await hash(newPassword, { memoryCost: 19456, timeCost: 2, outputLen: 32, parallelism: 1 });
await db.update(schema.users).set({ passwordHash }).where(eq(schema.users.email, email));
console.log(`Password updated for ${email}`);
process.exit(0);
