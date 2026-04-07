import { json, error } from '@sveltejs/kit';
import { auth } from '$lib/auth/index';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const { currentPassword, newPassword } = await request.json();

	if (!currentPassword || !newPassword) {
		return json({ error: 'Missing fields' }, { status: 400 });
	}
	if (newPassword.length < 8) {
		return json({ error: 'Password must be at least 8 characters' }, { status: 400 });
	}

	const response = await auth.api.changePassword({
		headers: request.headers,
		body: {
			currentPassword,
			newPassword,
			revokeOtherSessions: false
		}
	});

	if (!response) {
		return json({ error: 'Current password is incorrect' }, { status: 400 });
	}

	return json({ ok: true });
};
