import type { Session } from 'better-auth';

// Extend Better Auth's User with our app-specific fields
interface AppUser {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	image?: string | null;
	createdAt: Date;
	updatedAt: Date;
	// App-specific
	role: 'admin' | 'supervisor' | 'sales' | 'field' | 'builder';
	phone?: string | null;
	archivedAt?: Date | null;
	companyId?: string | null;
}

declare global {
	namespace App {
		interface Locals {
			user: AppUser | null;
			session: Session | null;
		}
	}
}

export {};
