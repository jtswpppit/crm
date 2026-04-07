import { json, error } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { qbTokens } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const [token] = await db.select({
		realmId: qbTokens.realmId,
		refreshTokenExpiresAt: qbTokens.refreshTokenExpiresAt,
		updatedAt: qbTokens.updatedAt
	}).from(qbTokens).limit(1);

	if (!token) return json({ connected: false });

	const expired = token.refreshTokenExpiresAt.getTime() < Date.now();
	return json({ connected: !expired, realmId: token.realmId, connectedAt: token.updatedAt });
};
