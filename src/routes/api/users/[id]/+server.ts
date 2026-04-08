import { json, error } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { hash } from '@node-rs/argon2';
import { db } from '$lib/db/index';
import { users, sessions, checkins, checkouts, jobTasks, jobNotes, photos, accountingRecords, assignments } from '$lib/db/schema';
import type { RequestHandler } from './$types';

type UserRole = 'admin' | 'supervisor' | 'sales' | 'field' | 'builder';

const VALID_ROLES: UserRole[] = ['admin', 'supervisor', 'sales', 'field', 'builder'];

function normalizeRole(role: string): UserRole | null {
	if (role === 'staff') return 'field';
	return VALID_ROLES.includes(role as UserRole) ? (role as UserRole) : null;
}

// PATCH — update name, email, role, phone, password, or archivedAt
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id } = params;
	const body = await request.json();
	const { name, email, role, phone, password, archive, restore } = body as {
		name?: string; email?: string; role?: string; phone?: string;
		password?: string; archive?: boolean; restore?: boolean;
	};

	const normalizedRole = role ? normalizeRole(role) : null;
	if (role && !normalizedRole) throw error(400, `role must be one of: ${VALID_ROLES.join(', ')}`);

	const update: Record<string, unknown> = {};
	if (name !== undefined) update.name = name;
	if (email !== undefined) {
		const dup = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
		if (dup.length > 0 && dup[0].id !== id) throw error(409, 'Email already in use');
		update.email = email;
	}
	if (role !== undefined) update.role = normalizedRole;
	if (phone !== undefined) update.phone = phone || null;
	if (password !== undefined) {
		if (password.length < 6) throw error(400, 'password must be at least 6 characters');
		update.passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, outputLen: 32, parallelism: 1 });
	}
	if (archive) {
		if (locals.user.id === id) throw error(400, 'Cannot archive your own account');
		update.archivedAt = new Date();
		// Invalidate sessions so archived user is logged out
		await db.delete(sessions).where(eq(sessions.userId, id));
	}
	if (restore) {
		update.archivedAt = null;
	}

	if (Object.keys(update).length === 0) throw error(400, 'Nothing to update');

	const [updated] = await db.update(users).set(update).where(eq(users.id, id)).returning({
		id: users.id, name: users.name, email: users.email, role: users.role,
		phone: users.phone, createdAt: users.createdAt, archivedAt: users.archivedAt
	});

	if (!updated) throw error(404, 'User not found');

	return json({ user: updated });
};

// DELETE — hard delete (permanent, only for already-archived users)
export const DELETE: RequestHandler = async ({ params, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id } = params;

	if (locals.user.id === id) throw error(400, 'Cannot delete your own account');

	// Only allow hard delete of archived users
	const [target] = await db.select({ archivedAt: users.archivedAt }).from(users).where(eq(users.id, id)).limit(1);
	if (!target) throw error(404, 'User not found');
	if (!target.archivedAt) throw error(400, 'Archive the user first before permanently deleting');

	// Delete in FK dependency order
	const userCheckins = await db.select({ id: checkins.id }).from(checkins).where(eq(checkins.userId, id));
	if (userCheckins.length > 0) {
		const checkinIds = userCheckins.map(c => c.id);
		await db.delete(accountingRecords).where(inArray(accountingRecords.checkinId, checkinIds));
		await db.delete(checkouts).where(inArray(checkouts.checkinId, checkinIds));
		await db.delete(jobTasks).where(inArray(jobTasks.checkinId, checkinIds));
		await db.delete(jobNotes).where(inArray(jobNotes.checkinId, checkinIds));
		await db.delete(photos).where(inArray(photos.checkinId, checkinIds));
		await db.delete(checkins).where(eq(checkins.userId, id));
	}
	await db.delete(assignments).where(eq(assignments.userId, id));
	await db.delete(sessions).where(eq(sessions.userId, id));
	await db.delete(users).where(eq(users.id, id));

	return json({ ok: true });
};
