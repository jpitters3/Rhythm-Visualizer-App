-- Storage access rules, copied from production. Staging was missing all of them,
-- which blocked every private bucket. Each is created only if absent, so this is a
-- no-op where they already exist.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Admin Delete Access') THEN
    CREATE POLICY "Admin Delete Access" ON "storage"."objects" FOR DELETE TO "authenticated" USING (("bucket_id" = 'lesson-videos'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Admin Upload Access') THEN
    CREATE POLICY "Admin Upload Access" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK (("bucket_id" = 'lesson-videos'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Admin can delete submission files') THEN
    CREATE POLICY "Admin can delete submission files" ON "storage"."objects" FOR DELETE TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND ("public"."current_user_role"() = 'admin'::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Admin can read all submission files') THEN
    CREATE POLICY "Admin can read all submission files" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND ("public"."current_user_role"() = 'admin'::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Course Thumbnails Authenticated Upload Access') THEN
    CREATE POLICY "Course Thumbnails Authenticated Upload Access" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK (("bucket_id" = 'course-thumbnails'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Course Thumbnails Delete Access') THEN
    CREATE POLICY "Course Thumbnails Delete Access" ON "storage"."objects" FOR DELETE TO "authenticated" USING (("bucket_id" = 'course-thumbnails'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Course Thumbnails Public Read Access') THEN
    CREATE POLICY "Course Thumbnails Public Read Access" ON "storage"."objects" FOR SELECT USING (("bucket_id" = 'course-thumbnails'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public Access to Handpan Images') THEN
    CREATE POLICY "Public Access to Handpan Images" ON "storage"."objects" FOR SELECT USING (("bucket_id" = 'handpan-images'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public Read Access') THEN
    CREATE POLICY "Public Read Access" ON "storage"."objects" FOR SELECT USING (("bucket_id" = 'lesson-videos'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Student can delete their own submission files') THEN
    CREATE POLICY "Student can delete their own submission files" ON "storage"."objects" FOR DELETE TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Student can read their own submission files') THEN
    CREATE POLICY "Student can read their own submission files" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Student can update their own submission files') THEN
    CREATE POLICY "Student can update their own submission files" ON "storage"."objects" FOR UPDATE TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text"))) WITH CHECK ((("bucket_id" = 'assignment-submissions'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Student can upload their own submission files') THEN
    CREATE POLICY "Student can upload their own submission files" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK ((("bucket_id" = 'assignment-submissions'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Teacher can read their students submission files') THEN
    CREATE POLICY "Teacher can read their students submission files" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'assignment-submissions'::"text") AND (EXISTS ( SELECT 1
       FROM "public"."student_assignments" "sa"
      WHERE (("sa"."student_id" = (("storage"."foldername"("objects"."name"))[1])::"uuid") AND ("sa"."assigned_by" = "auth"."uid"()))))));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Users can update their handpan images') THEN
    CREATE POLICY "Users can update their handpan images" ON "storage"."objects" FOR UPDATE USING ((("bucket_id" = 'handpan-images'::"text") AND ("auth"."uid"() = "owner")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Users can upload handpan images') THEN
    CREATE POLICY "Users can upload handpan images" ON "storage"."objects" FOR INSERT WITH CHECK ((("bucket_id" = 'handpan-images'::"text") AND ("auth"."uid"() = "owner")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'composition_audio_delete') THEN
    CREATE POLICY "composition_audio_delete" ON "storage"."objects" FOR DELETE TO "authenticated" USING ((("bucket_id" = 'composition-audio'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'composition_audio_insert') THEN
    CREATE POLICY "composition_audio_insert" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK ((("bucket_id" = 'composition-audio'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'composition_audio_select') THEN
    CREATE POLICY "composition_audio_select" ON "storage"."objects" FOR SELECT TO "authenticated" USING ((("bucket_id" = 'composition-audio'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'handpan-audio authenticated insert') THEN
    CREATE POLICY "handpan-audio authenticated insert" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK (("bucket_id" = 'handpan-audio'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'handpan-audio read: owner or shared') THEN
    CREATE POLICY "handpan-audio read: owner or shared" ON "storage"."objects" FOR SELECT USING ((("bucket_id" = 'handpan-audio'::"text") AND (EXISTS ( SELECT 1
       FROM "public"."handpan_audio_recordings" "r"
      WHERE ("r"."storage_path" = "objects"."name")))));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'post-media owner delete') THEN
    CREATE POLICY "post-media owner delete" ON "storage"."objects" FOR DELETE TO "authenticated" USING ((("bucket_id" = 'post-media'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'post-media owner insert') THEN
    CREATE POLICY "post-media owner insert" ON "storage"."objects" FOR INSERT TO "authenticated" WITH CHECK ((("bucket_id" = 'post-media'::"text") AND (("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text")));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'post-media public read') THEN
    CREATE POLICY "post-media public read" ON "storage"."objects" FOR SELECT USING (("bucket_id" = 'post-media'::"text"));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'user_clips_delete') THEN
    CREATE POLICY "user_clips_delete" ON "storage"."objects" FOR DELETE USING ((("bucket_id" = 'user-clips'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'user_clips_insert') THEN
    CREATE POLICY "user_clips_insert" ON "storage"."objects" FOR INSERT WITH CHECK ((("bucket_id" = 'user-clips'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'user_clips_select') THEN
    CREATE POLICY "user_clips_select" ON "storage"."objects" FOR SELECT USING ((("bucket_id" = 'user-clips'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'user_clips_update') THEN
    CREATE POLICY "user_clips_update" ON "storage"."objects" FOR UPDATE USING ((("bucket_id" = 'user-clips'::"text") AND (("auth"."uid"())::"text" = ("storage"."foldername"("name"))[1])));
  END IF;
END $$;
