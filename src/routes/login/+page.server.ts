import { fail, redirect } from '@sveltejs/kit';
import { auth } from '$lib/auth/index';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		const role = locals.user.role;
		if (role === 'admin' || role === 'supervisor') throw redirect(302, '/admin');
		if (role === 'sales') throw redirect(302, '/crm/leads');
		if (role === 'builder') throw redirect(302, '/portal');
		throw redirect(302, '/app');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const data = await request.formData();
		const email = data.get('email') as string;
		const password = data.get('password') as string;

		if (!email || !password) {
			return fail(400, { error: 'Email and password required.' });
		}

		const response = await auth.api.signInEmail({
			body: { email, password },
			asResponse: true
		});

		if (!response.ok) {
			return fail(400, { error: 'Invalid email or password.' });
		}

		// Read user role from the response body to determine redirect destination
		const body = await response.json() as { user?: { role?: string } };
		const role = body?.user?.role;

		// Forward the raw Set-Cookie from Better Auth
		// Use encode: (v) => v to prevent SvelteKit from double-encoding the already-encoded value
		const setCookieHeader = response.headers.get('set-cookie');
		if (setCookieHeader) {
			const parts = setCookieHeader.split(';').map(s => s.trim());
			const [nameVal] = parts;
			const eqIdx = nameVal.indexOf('=');
			const name = nameVal.slice(0, eqIdx);
			const rawValue = nameVal.slice(eqIdx + 1); // already URL-encoded by Better Auth

			const attrsMap: Record<string, string | boolean> = {};
			for (const part of parts.slice(1)) {
				const eIdx = part.indexOf('=');
				if (eIdx === -1) {
					attrsMap[part.toLowerCase()] = true;
				} else {
					attrsMap[part.slice(0, eIdx).toLowerCase()] = part.slice(eIdx + 1);
				}
			}

			// Pass raw value — Better Auth already URL-encodes it
			cookies.set(name, rawValue, {
				path: (attrsMap['path'] as string) ?? '/',
				httpOnly: 'httponly' in attrsMap,
				secure: 'secure' in attrsMap,
				sameSite: (attrsMap['samesite'] as 'lax' | 'strict' | 'none') ?? 'lax',
				maxAge: attrsMap['max-age'] ? Number(attrsMap['max-age']) : undefined,
				encode: (v) => v  // prevent SvelteKit from double-encoding
			});
		}

		// Redirect based on role
		if (role === 'admin' || role === 'supervisor') throw redirect(302, '/admin');
		if (role === 'sales') throw redirect(302, '/crm/leads');
		if (role === 'builder') throw redirect(302, '/portal');
		throw redirect(302, '/app');
	}
};
