import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { db } from '$lib/db/index';

export const auth = betterAuth({
	database: drizzleAdapter(db, {
		provider: 'pg',
		usePlural: true // our tables are 'users', 'sessions' (plural)
	}),
	emailAndPassword: {
		enabled: true
	},
	secret: process.env.BETTER_AUTH_SECRET,
	baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:5173',
	// Expose our custom user fields via the session
	user: {
		additionalFields: {
			role: {
				type: 'string',
				required: true,
				defaultValue: 'field',
				input: false // don't allow client to set role directly
			},
			phone: {
				type: 'string',
				required: false
			},
			archivedAt: {
				type: 'date',
				required: false
			},
			companyId: {
				type: 'string',
				required: false
			}
		}
	}
});

export type Auth = typeof auth;
