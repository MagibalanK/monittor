CREATE TYPE "public"."semester_member_role" AS ENUM('ADMIN', 'MEMBER');--> statement-breakpoint
CREATE TABLE "semester_admin_courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"semester_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "semester_admin_courses_unique" UNIQUE("semester_id","user_id","course_id")
);
--> statement-breakpoint
CREATE TABLE "semester_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"semester_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "semester_member_role" DEFAULT 'MEMBER' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "semester_members_sem_user_unique" UNIQUE("semester_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "shared_cancellations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"semester_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"date" date NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_cancellations_schedule_date_unique" UNIQUE("schedule_id","date")
);
--> statement-breakpoint
CREATE TABLE "user_course_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"custom_name" text,
	"custom_color" text,
	"custom_icon_svg" text,
	"custom_threshold" numeric(5, 2),
	"custom_od_is_present" boolean,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_course_prefs_user_course_unique" UNIQUE("user_id","course_id")
);
--> statement-breakpoint
ALTER TABLE "attendance_records" DROP CONSTRAINT "attendance_records_schedule_date_unique";--> statement-breakpoint
ALTER TABLE "class_notes" DROP CONSTRAINT "class_notes_schedule_date_unique";--> statement-breakpoint
ALTER TABLE "day_notes" DROP CONSTRAINT "day_notes_semester_date_unique";--> statement-breakpoint
DROP INDEX "idx_records_course_date";--> statement-breakpoint
DROP INDEX "idx_notes_course_date";--> statement-breakpoint
DROP INDEX "idx_day_notes_semester_date";--> statement-breakpoint
ALTER TABLE "attendance_records" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "attendance_records" AS ar SET "user_id" = s."user_id" FROM "courses" AS c INNER JOIN "semesters" AS s ON c."semester_id" = s."id" WHERE ar."course_id" = c."id" AND ar."user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "attendance_records" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD COLUMN "cleared_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "class_notes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "class_notes" AS cn SET "user_id" = s."user_id" FROM "courses" AS c INNER JOIN "semesters" AS s ON c."semester_id" = s."id" WHERE cn."course_id" = c."id" AND cn."user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "class_notes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "day_notes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "day_notes" AS dn SET "user_id" = s."user_id" FROM "semesters" AS s WHERE dn."semester_id" = s."id" AND dn."user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "day_notes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "semesters" ADD COLUMN "is_shared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "semesters" ADD COLUMN "share_code" text;--> statement-breakpoint
ALTER TABLE "semester_admin_courses" ADD CONSTRAINT "semester_admin_courses_semester_id_semesters_id_fk" FOREIGN KEY ("semester_id") REFERENCES "public"."semesters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_admin_courses" ADD CONSTRAINT "semester_admin_courses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_admin_courses" ADD CONSTRAINT "semester_admin_courses_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_members" ADD CONSTRAINT "semester_members_semester_id_semesters_id_fk" FOREIGN KEY ("semester_id") REFERENCES "public"."semesters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_members" ADD CONSTRAINT "semester_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_cancellations" ADD CONSTRAINT "shared_cancellations_semester_id_semesters_id_fk" FOREIGN KEY ("semester_id") REFERENCES "public"."semesters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_cancellations" ADD CONSTRAINT "shared_cancellations_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_cancellations" ADD CONSTRAINT "shared_cancellations_schedule_id_class_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."class_schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_course_preferences" ADD CONSTRAINT "user_course_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_course_preferences" ADD CONSTRAINT "user_course_preferences_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_semester_admin_courses_sem_user" ON "semester_admin_courses" USING btree ("semester_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_semester_members_user" ON "semester_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_shared_cancellations_sem_date" ON "shared_cancellations" USING btree ("semester_id","date");--> statement-breakpoint
CREATE INDEX "idx_shared_cancellations_course" ON "shared_cancellations" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_user_course_prefs_user" ON "user_course_preferences" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_notes" ADD CONSTRAINT "class_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_notes" ADD CONSTRAINT "day_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_records_user_course_date" ON "attendance_records" USING btree ("user_id","course_id","date");--> statement-breakpoint
CREATE INDEX "idx_notes_user_course_date" ON "class_notes" USING btree ("user_id","course_id","date");--> statement-breakpoint
CREATE INDEX "idx_day_notes_user_semester_date" ON "day_notes" USING btree ("user_id","semester_id","date");--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_user_schedule_date_unique" UNIQUE("user_id","schedule_id","date");--> statement-breakpoint
ALTER TABLE "class_notes" ADD CONSTRAINT "class_notes_user_schedule_date_unique" UNIQUE("user_id","schedule_id","date");--> statement-breakpoint
ALTER TABLE "day_notes" ADD CONSTRAINT "day_notes_user_semester_date_unique" UNIQUE("user_id","semester_id","date");--> statement-breakpoint
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_share_code_unique" UNIQUE("share_code");