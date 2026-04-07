import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	return json({
		AZURE_CLIENT_ID: process.env.AZURE_CLIENT_ID ?? 'MISSING',
		AZURE_REDIRECT_URI: process.env.AZURE_REDIRECT_URI ?? 'MISSING',
		AZURE_TENANT_ID: process.env.AZURE_TENANT_ID ?? 'MISSING',
	});
};
