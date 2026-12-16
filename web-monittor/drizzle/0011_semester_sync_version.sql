ALTER TABLE "semesters" ADD COLUMN "sync_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "bump_semester_sync_version_on_update"() RETURNS trigger AS $$
BEGIN
	IF NEW."name" IS DISTINCT FROM OLD."name"
		OR NEW."start_date" IS DISTINCT FROM OLD."start_date"
		OR NEW."end_date" IS DISTINCT FROM OLD."end_date"
		OR NEW."is_shared" IS DISTINCT FROM OLD."is_shared"
		OR NEW."share_code" IS DISTINCT FROM OLD."share_code"
		OR NEW."user_id" IS DISTINCT FROM OLD."user_id"
		OR NEW."deleted_at" IS DISTINCT FROM OLD."deleted_at"
	THEN
		NEW."sync_version" := OLD."sync_version" + 1;
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "trg_semesters_sync_version"
BEFORE UPDATE ON "semesters"
FOR EACH ROW EXECUTE FUNCTION "bump_semester_sync_version_on_update"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "bump_shared_semester_sync_version"() RETURNS trigger AS $$
DECLARE
	target_semester_id uuid;
BEGIN
	target_semester_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."semester_id" ELSE NEW."semester_id" END;
	UPDATE "semesters"
	SET "sync_version" = "sync_version" + 1
	WHERE "id" = target_semester_id
		AND "is_shared" = true;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "bump_shared_semester_sync_version_from_course"() RETURNS trigger AS $$
DECLARE
	target_course_id uuid;
BEGIN
	target_course_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."course_id" ELSE NEW."course_id" END;
	UPDATE "semesters" s
	SET "sync_version" = s."sync_version" + 1
	FROM "courses" c
	WHERE c."id" = target_course_id
		AND s."id" = c."semester_id"
		AND s."is_shared" = true;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "trg_courses_sync_version"
AFTER INSERT OR UPDATE OR DELETE ON "courses"
FOR EACH ROW EXECUTE FUNCTION "bump_shared_semester_sync_version"();--> statement-breakpoint
CREATE TRIGGER "trg_shared_cancellations_sync_version"
AFTER INSERT OR UPDATE OR DELETE ON "shared_cancellations"
FOR EACH ROW EXECUTE FUNCTION "bump_shared_semester_sync_version"();--> statement-breakpoint
CREATE TRIGGER "trg_semester_members_sync_version"
AFTER INSERT OR UPDATE OR DELETE ON "semester_members"
FOR EACH ROW EXECUTE FUNCTION "bump_shared_semester_sync_version"();--> statement-breakpoint
CREATE TRIGGER "trg_semester_admin_courses_sync_version"
AFTER INSERT OR UPDATE OR DELETE ON "semester_admin_courses"
FOR EACH ROW EXECUTE FUNCTION "bump_shared_semester_sync_version"();--> statement-breakpoint
CREATE TRIGGER "trg_class_schedules_sync_version"
AFTER INSERT OR UPDATE OR DELETE ON "class_schedules"
FOR EACH ROW EXECUTE FUNCTION "bump_shared_semester_sync_version_from_course"();
