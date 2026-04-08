import { drizzle } from 'drizzle-orm/neon-serverless';
import { Pool } from '@neondatabase/serverless';
import * as schema from './schema';
import { eq } from 'drizzle-orm';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import 'dotenv/config';

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
const db = drizzle(pool, { schema });

const auth = betterAuth({
	database: drizzleAdapter(db, { provider: 'pg', usePlural: true }),
	emailAndPassword: { enabled: true },
	secret: process.env.BETTER_AUTH_SECRET ?? 'seed-secret',
	baseURL: 'http://localhost:5173',
	user: {
		additionalFields: {
			role: { type: 'string', required: true, defaultValue: 'field', input: false },
			phone: { type: 'string', required: false },
			archivedAt: { type: 'date', required: false },
			companyId: { type: 'string', required: false }
		}
	}
});

const projectData = [
	{ builderName: 'J2 Construction', projectName: 'Abbott' },
	{ builderName: 'J2 Construction', projectName: 'Jacoway' },
	{ builderName: 'J2 Construction', projectName: 'Twietemeyer' },
	{ builderName: 'J2 Construction', projectName: 'Bernath' },
	{ builderName: 'J2 Construction', projectName: 'Hershowitz' },
	{ builderName: 'J2 Construction', projectName: 'Fellows' },
	{ builderName: 'J2 Construction', projectName: 'Schuster' },
	{ builderName: 'South Haven Homes', projectName: 'Tilia Court' },
	{ builderName: 'Ra Dev', projectName: 'Larsen Residence' },
	{ builderName: 'Skyline Homes', projectName: 'Aggie Apart' },
	{ builderName: 'Anchor Construction', projectName: 'Higgs Residence' },
	{ builderName: 'Anchor Construction', projectName: 'Granite Eagle Mountain' },
	{ builderName: 'Master Craft Homes', projectName: 'Kayenta' },
	{ builderName: 'Davies Design & Build', projectName: 'Gauss' },
	{ builderName: 'Davies Design & Build', projectName: 'Wilcox' },
	{ builderName: 'Mckinley', projectName: 'Barrio' },
	{ builderName: 'Mckinley', projectName: 'Gould' },
	{ builderName: 'Harley Construction', projectName: 'Carols Countryside' },
	{ builderName: 'Harley Construction', projectName: 'Lopina Residence' },
	{ builderName: 'Arrow Ridge Homes', projectName: 'Jones' },
	{ builderName: 'Arrow Ridge Homes', projectName: 'Black Hawk 12' },
	{ builderName: 'Arrow Ridge Homes', projectName: 'Davis Farms 19' },
	{ builderName: 'Dalsing Construction', projectName: 'Welcome to Glamp' },
	{ builderName: 'Dutchboy Construction', projectName: 'Mayra Residence' },
	{ builderName: 'Dutchboy Construction', projectName: 'Smith Zemple Residence' },
	{ builderName: 'Grove Homes', projectName: 'Elk North' },
	{ builderName: 'Grove Homes', projectName: 'Elk South' },
	{ builderName: 'Grove Homes', projectName: 'Archibald Residence' },
	{ builderName: 'Grove Homes', projectName: 'Dumke' },
	{ builderName: 'Deserts Best', projectName: 'Flint Residence' },
	{ builderName: 'Gordon Milar', projectName: 'Alpine Cove' },
	{ builderName: 'Gordon Milar', projectName: 'Ridgeview' },
	{ builderName: 'Gordon Milar', projectName: '11 Orchards' },
	{ builderName: 'Gordon Milar', projectName: '16 Val Johnson' },
	{ builderName: 'Gordon Milar', projectName: '23 Country Living' },
	{ builderName: 'Alloy Homes', projectName: 'Gish' },
	{ builderName: 'Alloy Homes', projectName: 'Henrie' },
	{ builderName: 'Walton Construction', projectName: 'The Smart Tire Inc' },
	{ builderName: 'PSI Construction', projectName: 'Mountain View Estates' },
	{ builderName: 'PSI Construction', projectName: 'Hillside Estates' },
	{ builderName: 'Bluroc Construction', projectName: 'Harvest Hills' },
	{ builderName: 'Platinum', projectName: 'Carlson Home' },
	{ builderName: 'Shadow Rock', projectName: 'Discovery Ridge' },
	{ builderName: 'The Housley Group', projectName: 'Tuhaye' },
	{ builderName: 'Superior Custom Homes', projectName: 'Wykoff Residence' },
	{ builderName: 'CV Construction', projectName: 'Kuni' },
	{ builderName: 'Squires Construction', projectName: 'Tooele Zoopas' },
	{ builderName: 'RS Construction', projectName: 'Hess Residence' },
	{ builderName: 'Premier Constructors', projectName: 'Lot 5 Rock Loft' },
	{ builderName: 'New Wave Construction', projectName: 'Solace Townhomes' },
	{ builderName: 'Kolar Construction', projectName: 'The Overlook at Green Valley Lot 22' },
	{ builderName: 'Peak to Peak Real Estate', projectName: 'Provo 4 Units' },
	{ builderName: 'Aspen Creek Construction', projectName: 'Jordan Credit Union' },
	{ builderName: 'Metropolitan Partners', projectName: 'Lot 210 Golden Eagle' },
	{ builderName: 'Titan Constructors', projectName: 'Bernal Residence' },
	{ builderName: 'Rute Construction', projectName: 'Henrie Residence' },
	{ builderName: 'TC Homes', projectName: 'Kinney Residence' },
];

async function seed() {
	console.log('Seeding companies...');

	const companyNames = ['FieldOps', ...new Set(projectData.map(p => p.builderName))];
	const insertedCompanies = await db
		.insert(schema.companies)
		.values(companyNames.map(name => ({ name })))
		.onConflictDoNothing()
		.returning();

	const allCompanies = insertedCompanies.length === companyNames.length
		? insertedCompanies
		: await db.select().from(schema.companies);

	const companyMap = new Map(allCompanies.map(c => [c.name, c.id]));

	console.log('Seeding projects...');

	await db
		.insert(schema.projects)
		.values(projectData.map(p => ({
			companyId: companyMap.get(p.builderName)!,
			projectName: p.projectName,
		})))
		.onConflictDoNothing();

	console.log('Seeding tasks...');

	await db
		.insert(schema.tasks)
		.values([
			{ name: 'Inspections', requiresQuantity: false },
			{ name: 'Cleanup Projects', requiresQuantity: false },
			{ name: 'Common Plan SWPPP', requiresQuantity: false },
			{ name: 'General Plan SWPPP', requiresQuantity: false },
			{ name: 'NOI Only', requiresQuantity: false },
			{ name: 'Camera Install', requiresQuantity: true, unitLabel: 'units' },
			{ name: 'Sign Install', requiresQuantity: true, unitLabel: 'units' },
			{ name: 'Inlet Protection Install', requiresQuantity: true, unitLabel: 'units' },
			{ name: 'Straw Waddle (25 ft)', requiresQuantity: true, unitLabel: 'units' },
			{ name: 'Extra Projects (Hourly)', requiresQuantity: true, unitLabel: 'hours' }
		])
		.onConflictDoNothing();

	console.log('Seeding admin user via Better Auth...');

	// Check if admin already exists
	const [existing] = await db.select({ id: schema.users.id }).from(schema.users)
		.where(eq(schema.users.email, 'admin@jtswppp.com')).limit(1);

	if (!existing) {
		// Create user via Better Auth (creates both users + accounts rows)
		const result = await auth.api.signUpEmail({
			body: {
				email: 'admin@jtswppp.com',
				password: 'superadmin**123',
				name: 'Admin User'
			}
		});

		if (result?.user?.id) {
			// Set role to admin (Better Auth won't allow client to set this)
			await db.update(schema.users)
				.set({ role: 'admin' })
				.where(eq(schema.users.id, result.user.id));
			console.log('Admin user created:', result.user.id);
		}
	} else {
		console.log('Admin user already exists, skipping.');
	}

	console.log('Seeding lookup_values...');

	const lookups = [
		// lead_stage
		{ category: 'lead_stage', key: 'new', label: 'New', sortOrder: 1, metadata: { color: 'slate' } },
		{ category: 'lead_stage', key: 'contacted', label: 'Contacted', sortOrder: 2, metadata: { color: 'blue' } },
		{ category: 'lead_stage', key: 'qualified', label: 'Qualified', sortOrder: 3, metadata: { color: 'indigo' } },
		{ category: 'lead_stage', key: 'proposal', label: 'Proposal Sent', sortOrder: 4, metadata: { color: 'violet' } },
		{ category: 'lead_stage', key: 'won', label: 'Won', sortOrder: 5, metadata: { color: 'emerald' } },
		{ category: 'lead_stage', key: 'lost', label: 'Lost', sortOrder: 6, metadata: { color: 'rose' } },
		// lead_source
		{ category: 'lead_source', key: 'scraper', label: 'Lead Engine (Scraper)', sortOrder: 1, metadata: { color: 'teal' } },
		{ category: 'lead_source', key: 'referral', label: 'Referral', sortOrder: 2, metadata: { color: 'green' } },
		{ category: 'lead_source', key: 'website', label: 'Website', sortOrder: 3, metadata: { color: 'blue' } },
		{ category: 'lead_source', key: 'cold_call', label: 'Cold Call', sortOrder: 4, metadata: { color: 'slate' } },
		{ category: 'lead_source', key: 'repeat', label: 'Repeat Client', sortOrder: 5, metadata: { color: 'amber' } },
		// lead_warmth
		{ category: 'lead_warmth', key: 'cold', label: 'Cold', sortOrder: 1, metadata: { color: 'slate' } },
		{ category: 'lead_warmth', key: 'warm', label: 'Warm', sortOrder: 2, metadata: { color: 'amber' } },
		{ category: 'lead_warmth', key: 'hot', label: 'Hot', sortOrder: 3, metadata: { color: 'rose' } },
		// issue_severity
		{ category: 'issue_severity', key: 'low', label: 'Low', sortOrder: 1, metadata: { color: 'slate' } },
		{ category: 'issue_severity', key: 'medium', label: 'Medium', sortOrder: 2, metadata: { color: 'amber' } },
		{ category: 'issue_severity', key: 'high', label: 'High', sortOrder: 3, metadata: { color: 'rose' } },
		{ category: 'issue_severity', key: 'critical', label: 'Critical', sortOrder: 4, metadata: { color: 'red' } },
		// project_status
		{ category: 'project_status', key: 'active', label: 'Active', sortOrder: 1, metadata: { color: 'emerald' } },
		{ category: 'project_status', key: 'on_hold', label: 'On Hold', sortOrder: 2, metadata: { color: 'amber' } },
		{ category: 'project_status', key: 'completed', label: 'Completed', sortOrder: 3, metadata: { color: 'slate' } },
		// company_type
		{ category: 'company_type', key: 'builder', label: 'Builder / Contractor', sortOrder: 1, metadata: {} },
		{ category: 'company_type', key: 'developer', label: 'Developer', sortOrder: 2, metadata: {} },
		{ category: 'company_type', key: 'owner', label: 'Property Owner', sortOrder: 3, metadata: {} },
		{ category: 'company_type', key: 'other', label: 'Other', sortOrder: 4, metadata: {} },
	];

	await db.insert(schema.lookupValues).values(lookups).onConflictDoNothing();

	console.log('Done.');
	await pool.end();
	process.exit(0);
}

seed().catch((e) => {
	console.error(e);
	process.exit(1);
});
