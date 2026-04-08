import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { auth } from '$lib/auth/index';
import { db } from '$lib/db/index';
import { users } from '$lib/db/schema';
import type { RequestHandler } from './$types';

type UserRole = 'admin' | 'supervisor' | 'sales' | 'field' | 'builder';

const VALID_ROLES: UserRole[] = ['admin', 'supervisor', 'sales', 'field', 'builder'];

function normalizeRole(role: string): UserRole | null {
	if (role === 'staff') return 'field';
	return VALID_ROLES.includes(role as UserRole) ? (role as UserRole) : null;
}

// GET — list all users (admin only)
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const rows = await db
		.select({ id: users.id, name: users.name, email: users.email, role: users.role, phone: users.phone, createdAt: users.createdAt, archivedAt: users.archivedAt })
		.from(users)
		.orderBy(users.createdAt);

	return json({ users: rows });
};

// POST — create a new user via Better Auth (admin only)
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const body = await request.json();
	const { name, email, password, role, phone } = body as {
		name: string; email: string; password: string;
		role: string; phone?: string;
	};

	if (!name || !email || !password) throw error(400, 'name, email and password are required');
	const normalizedRole = normalizeRole(role);
	if (!normalizedRole) throw error(400, `role must be one of: ${VALID_ROLES.join(', ')}`);
	if (password.length < 6) throw error(400, 'password must be at least 6 characters');

	const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
	if (existing.length > 0) throw error(409, 'Email already in use');

	// Create via Better Auth (creates users + accounts rows)
	const result = await auth.api.signUpEmail({
		body: { email, password, name }
	});

	if (!result?.user?.id) throw error(500, 'Failed to create user');

	// Set role and phone (Better Auth doesn't allow client-set role)
	const [updated] = await db
		.update(users)
		.set({ role: normalizedRole, phone: phone || null })
		.where(eq(users.id, result.user.id))
		.returning({ id: users.id, name: users.name, email: users.email, role: users.role, phone: users.phone, createdAt: users.createdAt });

	return json({ user: updated }, { status: 201 });
};
