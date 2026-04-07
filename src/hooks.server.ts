import { auth } from '$lib/auth/index';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import type { Handle } from '@sveltejs/kit';
import { building } from '$app/environment';

export const handle: Handle = async ({ event, resolve }) => {
	// Populate locals.user and locals.session from the Better Auth session cookie
	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = (session?.user ?? null) as App.Locals['user'];
	event.locals.session = session?.session ?? null;

	// Let Better Auth handle its own /api/auth/* routes
	return svelteKitHandler({ auth, event, resolve, building });
};
