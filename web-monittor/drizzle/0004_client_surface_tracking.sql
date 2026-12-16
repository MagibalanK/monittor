ALTER TABLE "sessions" ADD COLUMN "client_surface" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_client_surface" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pwa_installed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_seen_at" timestamp with time zone;