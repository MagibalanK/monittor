CREATE TYPE "public"."attendance_status" AS ENUM('ATTENDED', 'ABSENT', 'OD', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."day_of_week" AS ENUM('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');--> statement-breakpoint
CREATE TYPE "public"."schedule_type" AS ENUM('REPEATING', 'AD_HOC');--> statement-breakpoint
CREATE TABLE "attendance_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"date" date NOT NULL,
	"status" "attendance_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_records_schedule_date_unique" UNIQUE("schedule_id","date")
);
--> statement-breakpoint
CREATE TABLE "class_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"schedule_type" "schedule_type" DEFAULT 'REPEATING' NOT NULL,
	"day" "day_of_week",
	"specific_date" date,
	"start_time" time,
	"end_time" time,
	CONSTRAINT "check_schedule_type_fields" CHECK (("class_schedules"."schedule_type" = 'REPEATING' AND "class_schedules"."day" IS NOT NULL AND "class_schedules"."specific_date" IS NULL) OR ("class_schedules"."schedule_type" = 'AD_HOC' AND "class_schedules"."specific_date" IS NOT NULL AND "class_schedules"."day" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"semester_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#86EFAC' NOT NULL,
	"icon_svg" text DEFAULT 'book-open',
	"threshold" numeric(5, 2) DEFAULT '75.00' NOT NULL,
	"od_is_present" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "semesters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"avatar_url" text,
	"roll_number" text,
	"department" text,
	"google_id" text,
	"dauth_id" text,
	"exclude_weekends" boolean DEFAULT true NOT NULL,
	"default_threshold" numeric(5, 2) DEFAULT '75.00' NOT NULL,
	"default_od_is_present" boolean DEFAULT true NOT NULL,
	"compact_mode" boolean DEFAULT false NOT NULL,
	"active_semester_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_google_id_unique" UNIQUE("google_id"),
	CONSTRAINT "users_dauth_id_unique" UNIQUE("dauth_id")
);
--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_schedule_id_class_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."class_schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_semester_id_semesters_id_fk" FOREIGN KEY ("semester_id") REFERENCES "public"."semesters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_active_semester_id_semesters_id_fk" FOREIGN KEY ("active_semester_id") REFERENCES "public"."semesters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_records_course_date" ON "attendance_records" USING btree ("course_id","date");--> statement-breakpoint
CREATE INDEX "idx_records_schedule" ON "attendance_records" USING btree ("schedule_id");--> statement-breakpoint
CREATE INDEX "idx_schedules_course" ON "class_schedules" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_schedules_ad_hoc_date" ON "class_schedules" USING btree ("specific_date") WHERE "class_schedules"."schedule_type" = 'AD_HOC';--> statement-breakpoint
CREATE INDEX "idx_courses_semester" ON "courses" USING btree ("semester_id");--> statement-breakpoint
CREATE INDEX "idx_semesters_user" ON "semesters" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "sessions" USING btree ("user_id");