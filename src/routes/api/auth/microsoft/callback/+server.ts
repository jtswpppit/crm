import { redirect, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exchangeCodeForTokens } from '$lib/msGraph';
import { db } from '$lib/db/index';
import { appSettings } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const GET: RequestHandler = async ({ url, locals }) => {
	// Only admins can complete the OAuth flow
	if (locals.user?.role !== 'admin') throw error(403, 'Forbidden');

	const code = url.searchParams.get('code');
	const errorParam = url.searchParams.get('error');

	if (errorParam) {
		const desc = url.searchParams.get('error_description') ?? errorParam;
		throw error(400, `Microsoft auth error: ${desc}`);
	}

	if (!code) throw error(400, 'No auth code received');

	const tokens = await exchangeCodeForTokens(code);

	if (!tokens.refresh_token) {
		throw error(500, 'No refresh token received — ensure offline_access scope is requested');
	}

	// Store refresh token in appSettings
	await db
		.insert(appSettings)
		.values({ key: 'msRefreshToken', value: tokens.refresh_token })
		.onConflictDoUpdate({ target: appSettings.key, set: { value: tokens.refresh_token } });

	// Redirect back to admin Reports view
	throw redirect(302, '/admin?view=reports&msauth=success');
};
