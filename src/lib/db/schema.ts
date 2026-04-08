import {
	pgTable, pgEnum, text, integer, real, boolean,
	timestamp, uuid, date, unique, jsonb
} from 'drizzle-orm/pg-core';

// ─── Role enum ────────────────────────────────────────────────────────────────
export const roleEnum = pgEnum('user_role', ['admin', 'supervisor', 'sales', 'field', 'builder']);

// ─── Better Auth core tables ──────────────────────────────────────────────────

export const users = pgTable('users', {
	id: text('id').primaryKey(),                          // Better Auth uses text IDs
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	emailVerified: boolean('email_verified').notNull().default(false),
	image: text('image'),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull(),
	// App-specific fields
	role: roleEnum('role').notNull().default('field'),    // was: text 'admin'|'staff'
	phone: text('phone'),
	archivedAt: timestamp('archived_at'),
	companyId: uuid('company_id')                         // for builder accounts
});

export const sessions = pgTable('sessions', {
	id: text('id').primaryKey(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	token: text('token').notNull().unique(),
	expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
	ipAddress: text('ip_address'),
	userAgent: text('user_agent'),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull()
});

// Better Auth accounts table (stores credentials per provider)
export const accounts = pgTable('accounts', {
	id: text('id').primaryKey(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	accountId: text('account_id').notNull(),
	providerId: text('provider_id').notNull(),
	accessToken: text('access_token'),
	refreshToken: text('refresh_token'),
	accessTokenExpiresAt: timestamp('access_token_expires_at'),
	refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
	scope: text('scope'),
	idToken: text('id_token'),
	password: text('password'),                           // hashed password for email provider
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull()
});

// Better Auth verifications table (email verification, password reset)
export const verifications = pgTable('verifications', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: timestamp('expires_at').notNull(),
	createdAt: timestamp('created_at').defaultNow(),
	updatedAt: timestamp('updated_at').defaultNow()
});

// ─── CRM: Companies (renamed from builders) ───────────────────────────────────

export const companies = pgTable('companies', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	type: text('type'),                                   // lookup: company_type
	website: text('website'),
	phone: text('phone'),
	email: text('email'),
	notes: text('notes'),
	createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull()
});

export const contacts = pgTable('contacts', {
	id: uuid('id').primaryKey().defaultRandom(),
	companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
	name: text('name').notNull(),
	phone: text('phone'),
	email: text('email'),
	role: text('role'),
	isPrimary: boolean('is_primary').notNull().default(false),
	createdAt: timestamp('created_at').defaultNow().notNull()
});

// ─── CRM: Leads ───────────────────────────────────────────────────────────────

export const leads = pgTable('leads', {
	id: uuid('id').primaryKey().defaultRandom(),
	companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
	contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
	companyName: text('company_name').notNull(),
	contactName: text('contact_name'),
	phone: text('phone'),
	email: text('email'),
	website: text('website'),
	state: text('state'),
	city: text('city'),
	projectType: text('project_type'),
	stage: text('stage'),                                 // lookup: lead_stage
	source: text('source'),                               // lookup: lead_source
	warmth: text('warmth'),                               // lookup: lead_warmth
	address: text('address'),
	zip: text('zip'),
	rating: real('rating'),
	reviewCount: integer('review_count'),
	scrapedAt: timestamp('scraped_at'),
	downloadedAt: timestamp('downloaded_at'),
	permitNumber: text('permit_number'),
	assignedTo: text('assigned_to').references(() => users.id, { onDelete: 'set null' }),
	notes: text('notes'),
	nextActionDate: timestamp('next_action_date'),
	estimatedValue: real('estimated_value'),
	convertedAt: timestamp('converted_at'),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull()
});

// ─── Lookup Values ────────────────────────────────────────────────────────────

export const lookupValues = pgTable('lookup_values', {
	id: uuid('id').primaryKey().defaultRandom(),
	category: text('category').notNull(),                 // lead_stage, lead_source, etc.
	key: text('key').notNull(),
	label: text('label').notNull(),
	sortOrder: integer('sort_order').notNull().default(0),
	isActive: boolean('is_active').notNull().default(true),
	metadata: jsonb('metadata')                           // badge color, icon, etc.
}, (t) => ({
	uniqueCategoryKey: unique().on(t.category, t.key)
}));

// ─── Audit / Security ─────────────────────────────────────────────────────────

export const authLogs = pgTable('auth_logs', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id'),                              // nullable — failed logins may have no user
	eventType: text('event_type').notNull(),
	ip: text('ip'),
	userAgent: text('user_agent'),
	success: boolean('success').notNull(),
	failReason: text('fail_reason'),
	createdAt: timestamp('created_at').defaultNow().notNull()
});

export const auditLogs = pgTable('audit_logs', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id'),
	action: text('action').notNull(),
	entityType: text('entity_type'),
	entityId: text('entity_id'),
	before: jsonb('before'),
	after: jsonb('after'),
	ip: text('ip'),
	createdAt: timestamp('created_at').defaultNow().notNull()
	// append-only: never UPDATE or DELETE rows
});

// ─── FieldOps: Projects (extended, builders → companies) ─────────────────────

export const projects = pgTable('projects', {
	id: uuid('id').primaryKey().defaultRandom(),
	companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
	projectName: text('project_name').notNull(),
	address: text('address'),
	lat: real('lat'),
	lng: real('lng'),
	siteType: text('site_type'),
	status: text('status').notNull().default('active'),   // lookup: project_status
	createdAt: timestamp('created_at').defaultNow().notNull()
});

// ─── FieldOps: Tasks & Time Tracking ─────────────────────────────────────────

export const tasks = pgTable('tasks', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	requiresQuantity: boolean('requires_quantity').notNull().default(false),
	unitLabel: text('unit_label'),
	rate: real('rate')
});

export const assignments = pgTable('assignments', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	projectId: uuid('project_id')
		.notNull()
		.references(() => projects.id, { onDelete: 'cascade' }),
	date: timestamp('date').notNull()
});

export const checkins = pgTable('checkins', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	projectId: uuid('project_id')
		.notNull()
		.references(() => projects.id, { onDelete: 'cascade' }),
	timestamp: timestamp('timestamp').defaultNow().notNull(),
	lat: real('lat'),
	lng: real('lng'),
	accuracy: real('accuracy'),
	locationName: text('location_name'),
	address: text('address'),
	city: text('city'),
	state: text('state'),
	startMiles: integer('start_miles'),
	endMiles: integer('end_miles'),
	syncedAt: timestamp('synced_at')
});

export const checkouts = pgTable('checkouts', {
	id: uuid('id').primaryKey().defaultRandom(),
	checkinId: uuid('checkin_id')
		.notNull()
		.references(() => checkins.id, { onDelete: 'cascade' }),
	timestamp: timestamp('timestamp').defaultNow().notNull(),
	lat: real('lat'),
	lng: real('lng'),
	locationName: text('location_name'),
	address: text('address'),
	city: text('city'),
	state: text('state'),
	durationMins: real('duration_mins'),
	distanceKm: real('distance_km')
});

export const jobTasks = pgTable('job_tasks', {
	id: uuid('id').primaryKey().defaultRandom(),
	checkinId: uuid('checkin_id')
		.notNull()
		.references(() => checkins.id, { onDelete: 'cascade' }),
	taskId: uuid('task_id')
		.notNull()
		.references(() => tasks.id, { onDelete: 'cascade' }),
	projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
	quantity: real('quantity'),
	notes: text('notes'),
	lat: real('lat'),
	lng: real('lng'),
	accuracy: real('accuracy'),
	locationName: text('location_name'),
	address: text('address'),
	completedAt: timestamp('completed_at')
});

export const photos = pgTable('photos', {
	id: uuid('id').primaryKey().defaultRandom(),
	checkinId: uuid('checkin_id')
		.notNull()
		.references(() => checkins.id, { onDelete: 'cascade' }),
	jobTaskId: uuid('job_task_id').references(() => jobTasks.id, { onDelete: 'cascade' }),
	filePath: text('file_path').notNull(),
	fileSize: integer('file_size'),
	timestamp: timestamp('timestamp').defaultNow().notNull()
});

export const jobNotes = pgTable('job_notes', {
	id: uuid('id').primaryKey().defaultRandom(),
	checkinId: uuid('checkin_id')
		.notNull()
		.references(() => checkins.id, { onDelete: 'cascade' }),
	issues: text('issues'),
	materials: text('materials'),
	generalNotes: text('general_notes')
});

export const qbTokens = pgTable('qb_tokens', {
	id: uuid('id').primaryKey().defaultRandom(),
	realmId: text('realm_id').notNull(),
	accessToken: text('access_token').notNull(),
	refreshToken: text('refresh_token').notNull(),
	accessTokenExpiresAt: timestamp('access_token_expires_at').notNull(),
	refreshTokenExpiresAt: timestamp('refresh_token_expires_at').notNull(),
	updatedAt: timestamp('updated_at').defaultNow().notNull()
});

export const appSettings = pgTable('app_settings', {
	key: text('key').primaryKey(),
	value: text('value')
});

export const weeklyReports = pgTable('weekly_reports', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	weekStart: date('week_start').notNull(),
	taskId: uuid('task_id')
		.notNull()
		.references(() => tasks.id, { onDelete: 'cascade' }),
	quantity: integer('quantity').notNull().default(0),
	submittedAt: timestamp('submitted_at').defaultNow().notNull()
}, (t) => ({
	uniqueUserWeekTask: unique().on(t.userId, t.weekStart, t.taskId)
}));

export const accountingRecords = pgTable('accounting_records', {
	id: uuid('id').primaryKey().defaultRandom(),
	checkinId: uuid('checkin_id')
		.notNull()
		.references(() => checkins.id, { onDelete: 'cascade' }),
	qbSyncStatus: text('qb_sync_status', { enum: ['pending', 'synced', 'failed'] })
		.notNull()
		.default('pending'),
	qbId: text('qb_id'),
	exportedAt: timestamp('exported_at')
});
