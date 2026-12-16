CREATE TABLE "course_location_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"preset_key" text,
	"zone_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_course_location_target" CHECK (("course_location_zones"."preset_key" IS NOT NULL AND "course_location_zones"."zone_id" IS NULL) OR ("course_location_zones"."preset_key" IS NULL AND "course_location_zones"."zone_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "user_location_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"radius_meters" integer DEFAULT 90 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "auto_attendance_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "auto_mark_absent_on_miss" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "course_location_zones" ADD CONSTRAINT "course_location_zones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_location_zones" ADD CONSTRAINT "course_location_zones_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_location_zones" ADD CONSTRAINT "course_location_zones_zone_id_user_location_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."user_location_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_location_zones" ADD CONSTRAINT "user_location_zones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_location_zones_user_course" ON "course_location_zones" USING btree ("user_id","course_id");--> statement-breakpoint
CREATE UNIQUE INDEX "course_location_zones_preset_unique" ON "course_location_zones" USING btree ("user_id","course_id","preset_key") WHERE "course_location_zones"."preset_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "course_location_zones_zone_unique" ON "course_location_zones" USING btree ("user_id","course_id","zone_id") WHERE "course_location_zones"."zone_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_user_location_zones_user" ON "user_location_zones" USING btree ("user_id");