import { env } from '$env/dynamic/private';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

let cachedDb: PostgresJsDatabase<typeof schema> | null = null;
let cachedUrl: string | undefined;

export function isDatabaseConfigured(): boolean {
	return Boolean(env.DATABASE_URL && env.DATABASE_URL.trim().length > 0);
}

export function getDb(): PostgresJsDatabase<typeof schema> {
	const url = env.DATABASE_URL?.trim();
	if (!url) {
		throw new Error(
			'DATABASE_URL is not configured. Please set DATABASE_URL in your .env file.'
		);
	}

	if (!cachedDb || cachedUrl !== url) {
		const client = postgres(url, {
			prepare: false,
			max: 10,
			// Keep pooled clients warm between frequent forward actions while sending
			// periodic TCP keepalives so routers/poolers do not silently drop sockets.
			idle_timeout: 180,
			connect_timeout: 15,
			keep_alive: 30
		});
		cachedDb = drizzle(client, { schema });
		cachedUrl = url;
	}

	return cachedDb;
}
