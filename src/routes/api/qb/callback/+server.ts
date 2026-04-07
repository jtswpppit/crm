import { redirect, error } from '@sveltejs/kit';
const QB_CLIENT_ID = process.env.QB_CLIENT_ID!;
const QB_CLIENT_SECRET = process.env.QB_CLIENT_SECRET!;
const QB_REDIRECT_URI = process.env.QB_REDIRECT_URI!;
import { db } from '$lib/db/index';
import { qbTokens } from '$lib/db/schema';
import type { RequestHandler } from './$types';

const QB_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const code = url.searchParams.get('code');
	const realmId = url.searchParams.get('realmId');

	if (!code || !realmId) throw error(400, 'Missing code or realmId');

	const credentials = Buffer.from(`${QB_CLIENT_ID}:${QB_CLIENT_SECRET}`).toString('base64');

	const tokenRes = await fetch(QB_TOKEN_URL, {
		method: 'POST',
		headers: {
			'Authorization': `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded',
			'Accept': 'application/json'
		},
		body: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: QB_REDIRECT_URI
		})
	});

	if (!tokenRes.ok) {
		const text = await tokenRes.text();
		throw error(502, `QB token exchange failed: ${text}`);
	}

	const tokens = await tokenRes.json();

	const now = Date.now();
	const accessExpiresAt = new Date(now + tokens.expires_in * 1000);
	const refreshExpiresAt = new Date(now + tokens.x_refresh_token_expires_in * 1000);

	// Upsert — only store one token row (replace any existing)
	await db.delete(qbTokens);
	await db.insert(qbTokens).values({
		realmId,
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token,
		accessTokenExpiresAt: accessExpiresAt,
		refreshTokenExpiresAt: refreshExpiresAt
	});

	throw redirect(302, '/admin?qb=connected');
};
