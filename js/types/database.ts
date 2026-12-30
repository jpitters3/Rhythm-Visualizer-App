export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      app_config: {
        Row: {
          key: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          value: string
        }
        Update: {
          key?: string
          value?: string
        }
        Relationships: []
      }
      assignment_folders: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      assignment_items: {
        Row: {
          assignment_id: string
          config: Json | null
          created_at: string | null
          id: string
          instructions: string | null
          item_type: string
          required: boolean
          sort_order: number
          title: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          config?: Json | null
          created_at?: string | null
          id?: string
          instructions?: string | null
          item_type: string
          required?: boolean
          sort_order?: number
          title: string
        }
        Update: {
          assignment_id?: string
          config?: Json | null
          created_at?: string | null
          id?: string
          instructions?: string | null
          item_type?: string
          required?: boolean
          sort_order?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignment_items_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_submissions: {
        Row: {
          feedback: string | null
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          student_assignment_id: string
          submitted_at: string | null
        }
        ComputedFields: never
        Insert: {
          feedback?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          student_assignment_id: string
          submitted_at?: string | null
        }
        Update: {
          feedback?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          student_assignment_id?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_submissions_student_assignment_id_fkey"
            columns: ["student_assignment_id"]
            isOneToOne: true
            referencedRelation: "student_assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          course_id: string | null
          created_at: string | null
          created_by: string
          default_due_date: string | null
          description: string | null
          folder_id: string | null
          id: string
          is_archived: boolean
          is_published: boolean
          lesson_id: string | null
          phrase_json: Json | null
          phrase_name: string | null
          sort_order: number | null
          title: string
          updated_at: string | null
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string | null
          created_by: string
          default_due_date?: string | null
          description?: string | null
          folder_id?: string | null
          id?: string
          is_archived?: boolean
          is_published?: boolean
          lesson_id?: string | null
          phrase_json?: Json | null
          phrase_name?: string | null
          sort_order?: number | null
          title: string
          updated_at?: string | null
          video_url?: string | null
        }
        Update: {
          course_id?: string | null
          created_at?: string | null
          created_by?: string
          default_due_date?: string | null
          description?: string | null
          folder_id?: string | null
          id?: string
          is_archived?: boolean
          is_published?: boolean
          lesson_id?: string | null
          phrase_json?: Json | null
          phrase_name?: string | null
          sort_order?: number | null
          title?: string
          updated_at?: string | null
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "assignment_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      client_errors: {
        Row: {
          created_at: string
          id: number
          message: string
          page: string | null
          stack: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          message: string
          page?: string | null
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: never
          message?: string
          page?: string | null
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      clips: {
        Row: {
          audio_url: string | null
          created_at: string
          duration_secs: number | null
          id: string
          title: string
          transcription: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          audio_url?: string | null
          created_at?: string
          duration_secs?: number | null
          id?: string
          title?: string
          transcription?: Json | null
          user_id: string
        }
        Update: {
          audio_url?: string | null
          created_at?: string
          duration_secs?: number | null
          id?: string
          title?: string
          transcription?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      coaching_sessions: {
        Row: {
          bpm: number | null
          correct_notes: number | null
          created_at: string | null
          id: number
          note_accuracy: number | null
          note_results: Json | null
          overall_score: number | null
          pattern_name: string | null
          problem_measures: Json | null
          timing_accuracy: number | null
          total_notes: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bpm?: number | null
          correct_notes?: number | null
          created_at?: string | null
          id?: number
          note_accuracy?: number | null
          note_results?: Json | null
          overall_score?: number | null
          pattern_name?: string | null
          problem_measures?: Json | null
          timing_accuracy?: number | null
          total_notes?: number | null
          user_id: string
        }
        Update: {
          bpm?: number | null
          correct_notes?: number | null
          created_at?: string | null
          id?: number
          note_accuracy?: number | null
          note_results?: Json | null
          overall_score?: number | null
          pattern_name?: string | null
          problem_measures?: Json | null
          timing_accuracy?: number | null
          total_notes?: number | null
          user_id?: string
        }
        Relationships: []
      }
      comment_likes: {
        Row: {
          comment_id: string
          created_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment_id: string
          created_at?: string | null
          user_id: string
        }
        Update: {
          comment_id?: string
          created_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_likes_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "comment_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      community_posts: {
        Row: {
          content: string | null
          created_at: string | null
          id: string
          likes_count: number | null
          media_type: string | null
          media_url: string | null
          shared_pattern_id: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string | null
          id?: string
          likes_count?: number | null
          media_type?: string | null
          media_url?: string | null
          shared_pattern_id?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          content?: string | null
          created_at?: string | null
          id?: string
          likes_count?: number | null
          media_type?: string | null
          media_url?: string | null
          shared_pattern_id?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_posts_shared_pattern_id_fkey"
            columns: ["shared_pattern_id"]
            isOneToOne: false
            referencedRelation: "shared_patterns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "community_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      composition_sections: {
        Row: {
          audio_url: string | null
          color: string | null
          composition_id: string
          created_at: string | null
          id: string
          note_text: string | null
          pattern_snapshot: Json | null
          phrase_name: string | null
          position: number
          title: string | null
          trim_end: number | null
          trim_start: number | null
          type: string
        }
        ComputedFields: never
        Insert: {
          audio_url?: string | null
          color?: string | null
          composition_id: string
          created_at?: string | null
          id?: string
          note_text?: string | null
          pattern_snapshot?: Json | null
          phrase_name?: string | null
          position?: number
          title?: string | null
          trim_end?: number | null
          trim_start?: number | null
          type: string
        }
        Update: {
          audio_url?: string | null
          color?: string | null
          composition_id?: string
          created_at?: string | null
          id?: string
          note_text?: string | null
          pattern_snapshot?: Json | null
          phrase_name?: string | null
          position?: number
          title?: string | null
          trim_end?: number | null
          trim_start?: number | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "composition_sections_composition_id_fkey"
            columns: ["composition_id"]
            isOneToOne: false
            referencedRelation: "compositions"
            referencedColumns: ["id"]
          },
        ]
      }
      compositions: {
        Row: {
          archived: boolean | null
          created_at: string | null
          folder_id: string | null
          id: string
          is_snapshot: boolean
          share_token: string | null
          title: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean | null
          created_at?: string | null
          folder_id?: string | null
          id?: string
          is_snapshot?: boolean
          share_token?: string | null
          title?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          archived?: boolean | null
          created_at?: string | null
          folder_id?: string | null
          id?: string
          is_snapshot?: boolean
          share_token?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compositions_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "library_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          category: string | null
          created_at: string | null
          description: string | null
          id: string
          intended_scale: string | null
          is_paid: boolean | null
          is_published: boolean | null
          level: number | null
          owner_id: string
          preview_lesson_id: string | null
          price: number | null
          progression_id: string | null
          tags: string[] | null
          thumbnail_url: string | null
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          intended_scale?: string | null
          is_paid?: boolean | null
          is_published?: boolean | null
          level?: number | null
          owner_id: string
          preview_lesson_id?: string | null
          price?: number | null
          progression_id?: string | null
          tags?: string[] | null
          thumbnail_url?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          intended_scale?: string | null
          is_paid?: boolean | null
          is_published?: boolean | null
          level?: number | null
          owner_id?: string
          preview_lesson_id?: string | null
          price?: number | null
          progression_id?: string | null
          tags?: string[] | null
          thumbnail_url?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_preview_lesson_id_fkey"
            columns: ["preview_lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_progression_id_fkey"
            columns: ["progression_id"]
            isOneToOne: false
            referencedRelation: "progressions"
            referencedColumns: ["id"]
          },
        ]
      }
      cpa_sessions: {
        Row: {
          bpm: number | null
          chord_results: NonNullable<Json>
          created_at: string
          id: string
          note_accuracy: number | null
          overall_score: number | null
          round_count: number
          scale_key: string
          timing_accuracy: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bpm?: number | null
          chord_results: NonNullable<Json>
          created_at?: string
          id?: string
          note_accuracy?: number | null
          overall_score?: number | null
          round_count: number
          scale_key: string
          timing_accuracy?: number | null
          user_id: string
        }
        Update: {
          bpm?: number | null
          chord_results?: NonNullable<Json>
          created_at?: string
          id?: string
          note_accuracy?: number | null
          overall_score?: number | null
          round_count?: number
          scale_key?: string
          timing_accuracy?: number | null
          user_id?: string
        }
        Relationships: []
      }
      exercise_categories: {
        Row: {
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      exercises: {
        Row: {
          category: string
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          name: string
          sort_order: number
          studio_pattern_json: Json | null
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          sort_order?: number
          studio_pattern_json?: Json | null
          video_url?: string | null
        }
        Update: {
          category?: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          sort_order?: number
          studio_pattern_json?: Json | null
          video_url?: string | null
        }
        Relationships: []
      }
      glossary_terms: {
        Row: {
          created_at: string
          definition: string
          id: string
          related_course_ids: string[] | null
          slug: string
          term: string
          updated_at: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          definition: string
          id?: string
          related_course_ids?: string[] | null
          slug: string
          term: string
          updated_at?: string
          video_url?: string | null
        }
        Update: {
          created_at?: string
          definition?: string
          id?: string
          related_course_ids?: string[] | null
          slug?: string
          term?: string
          updated_at?: string
          video_url?: string | null
        }
        Relationships: []
      }
      handpan_audio_recordings: {
        Row: {
          created_at: string
          id: string
          owner: string
          storage_path: string
          user_handpan_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          owner?: string
          storage_path: string
          user_handpan_id: string
        }
        Update: {
          created_at?: string
          id?: string
          owner?: string
          storage_path?: string
          user_handpan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "handpan_audio_recordings_user_handpan_id_fkey"
            columns: ["user_handpan_id"]
            isOneToOne: false
            referencedRelation: "user_handpans"
            referencedColumns: ["id"]
          },
        ]
      }
      handpan_audio_sequences: {
        Row: {
          next_seq: number
          seq_key: string
        }
        ComputedFields: never
        Insert: {
          next_seq?: number
          seq_key: string
        }
        Update: {
          next_seq?: number
          seq_key?: string
        }
        Relationships: []
      }
      handpan_sounds: {
        Row: {
          note_label: string
          sound_id: string
          user_handpan_id: string
        }
        ComputedFields: never
        Insert: {
          note_label: string
          sound_id: string
          user_handpan_id: string
        }
        Update: {
          note_label?: string
          sound_id?: string
          user_handpan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "handpan_sounds_sound_id_fkey"
            columns: ["sound_id"]
            isOneToOne: false
            referencedRelation: "sound_samples"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "handpan_sounds_user_handpan_id_fkey"
            columns: ["user_handpan_id"]
            isOneToOne: false
            referencedRelation: "user_handpans"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          announced_at: string | null
          app_link: string | null
          created_at: string | null
          description: string | null
          id: string
          order_index: number
          pattern_json: Json | null
          pattern_name: string | null
          section_id: string
          title: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          announced_at?: string | null
          app_link?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          order_index?: number
          pattern_json?: Json | null
          pattern_name?: string | null
          section_id: string
          title: string
          video_url?: string | null
        }
        Update: {
          announced_at?: string | null
          app_link?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          order_index?: number
          pattern_json?: Json | null
          pattern_name?: string | null
          section_id?: string
          title?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      library_folders: {
        Row: {
          created_at: string | null
          id: string
          name: string
          parent_id: string | null
          tab: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          parent_id?: string | null
          tab: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          tab?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_folders_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "library_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      method_rhythms: {
        Row: {
          active: boolean
          badge_emoji: string | null
          badge_text: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          order_index: number
          pattern_json: Json | null
          subtitle: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          badge_emoji?: string | null
          badge_text?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name: string
          order_index?: number
          pattern_json?: Json | null
          subtitle?: string | null
        }
        Update: {
          active?: boolean
          badge_emoji?: string | null
          badge_text?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          order_index?: number
          pattern_json?: Json | null
          subtitle?: string | null
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          email: boolean
          in_app: boolean
          notif_type: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email?: boolean
          in_app?: boolean
          notif_type: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          email?: boolean
          in_app?: boolean
          notif_type?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string | null
          data: Json | null
          id: string
          read_at: string | null
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string | null
          data?: Json | null
          id?: string
          read_at?: string | null
          title: string
          type: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string | null
          data?: Json | null
          id?: string
          read_at?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      pattern_likes: {
        Row: {
          created_at: string
          pattern_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          pattern_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          pattern_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pattern_likes_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "shared_patterns"
            referencedColumns: ["id"]
          },
        ]
      }
      pattern_versions: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          kind: string
          name: string
          pattern_id: string
          saved_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: NonNullable<Json>
          id?: string
          kind?: string
          name: string
          pattern_id: string
          saved_at: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind?: string
          name?: string
          pattern_id?: string
          saved_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pattern_versions_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "patterns"
            referencedColumns: ["id"]
          },
        ]
      }
      patterns: {
        Row: {
          archived: boolean | null
          created_at: string
          data: NonNullable<Json>
          folder_id: string | null
          id: string
          name: string
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean | null
          created_at?: string
          data: NonNullable<Json>
          folder_id?: string | null
          id?: string
          name: string
          source?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          archived?: boolean | null
          created_at?: string
          data?: NonNullable<Json>
          folder_id?: string | null
          id?: string
          name?: string
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "patterns_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "library_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      post_comments: {
        Row: {
          content: string | null
          created_at: string | null
          id: string
          is_deleted: boolean
          likes_count: number | null
          media_type: string | null
          media_url: string | null
          parent_comment_id: string | null
          post_id: string
          shared_pattern_id: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string | null
          id?: string
          is_deleted?: boolean
          likes_count?: number | null
          media_type?: string | null
          media_url?: string | null
          parent_comment_id?: string | null
          post_id: string
          shared_pattern_id?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          content?: string | null
          created_at?: string | null
          id?: string
          is_deleted?: boolean
          likes_count?: number | null
          media_type?: string | null
          media_url?: string | null
          parent_comment_id?: string | null
          post_id?: string
          shared_pattern_id?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_shared_pattern_id_fkey"
            columns: ["shared_pattern_id"]
            isOneToOne: false
            referencedRelation: "shared_patterns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "post_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string | null
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      practice_history: {
        Row: {
          bpm: number | null
          correct_notes: number | null
          created_at: string | null
          id: string
          note_accuracy: number | null
          note_results: Json | null
          overall_score: number | null
          pattern_name: string | null
          problem_measures: number[] | null
          timing_accuracy: number | null
          total_notes: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bpm?: number | null
          correct_notes?: number | null
          created_at?: string | null
          id?: string
          note_accuracy?: number | null
          note_results?: Json | null
          overall_score?: number | null
          pattern_name?: string | null
          problem_measures?: number[] | null
          timing_accuracy?: number | null
          total_notes?: number | null
          user_id: string
        }
        Update: {
          bpm?: number | null
          correct_notes?: number | null
          created_at?: string | null
          id?: string
          note_accuracy?: number | null
          note_results?: Json | null
          overall_score?: number | null
          pattern_name?: string | null
          problem_measures?: number[] | null
          timing_accuracy?: number | null
          total_notes?: number | null
          user_id?: string
        }
        Relationships: []
      }
      practice_items: {
        Row: {
          category: string
          created_at: string | null
          id: string
          item_type: string
          reference_id: string
          sort_order: number | null
          title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string | null
          id?: string
          item_type: string
          reference_id: string
          sort_order?: number | null
          title?: string | null
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string | null
          id?: string
          item_type?: string
          reference_id?: string
          sort_order?: number | null
          title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      practice_reminders: {
        Row: {
          created_at: string
          days_of_week: number[]
          enabled: boolean
          frequency: string
          id: string
          last_sent_date: string | null
          lead_minutes: number
          notify_email: boolean
          notify_push: boolean
          time_of_day: string
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          days_of_week?: number[]
          enabled?: boolean
          frequency: string
          id?: string
          last_sent_date?: string | null
          lead_minutes?: number
          notify_email?: boolean
          notify_push?: boolean
          time_of_day: string
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          days_of_week?: number[]
          enabled?: boolean
          frequency?: string
          id?: string
          last_sent_date?: string | null
          lead_minutes?: number
          notify_email?: boolean
          notify_push?: boolean
          time_of_day?: string
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          accent_color: string
          autosave: boolean
          avatar_url: string | null
          bio: string | null
          current_course_id: string | null
          dashboard_mute: boolean
          dream_goal: string | null
          first_name: string | null
          grid_label_notation: string | null
          handpan_scale: string
          label_preference: string | null
          last_name: string | null
          last_seen_at: string | null
          role: string | null
          short_term_goal: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_expires_at: string | null
          subscription_resumes_at: string | null
          subscription_source: string | null
          subscription_status: string | null
          subscription_tier: string | null
          updated_at: string | null
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          autosave?: boolean
          avatar_url?: string | null
          bio?: string | null
          current_course_id?: string | null
          dashboard_mute?: boolean
          dream_goal?: string | null
          first_name?: string | null
          grid_label_notation?: string | null
          handpan_scale?: string
          label_preference?: string | null
          last_name?: string | null
          last_seen_at?: string | null
          role?: string | null
          short_term_goal?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_expires_at?: string | null
          subscription_resumes_at?: string | null
          subscription_source?: string | null
          subscription_status?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
          user_id?: string
          username?: string | null
        }
        Update: {
          accent_color?: string
          autosave?: boolean
          avatar_url?: string | null
          bio?: string | null
          current_course_id?: string | null
          dashboard_mute?: boolean
          dream_goal?: string | null
          first_name?: string | null
          grid_label_notation?: string | null
          handpan_scale?: string
          label_preference?: string | null
          last_name?: string | null
          last_seen_at?: string | null
          role?: string | null
          short_term_goal?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_expires_at?: string | null
          subscription_resumes_at?: string | null
          subscription_source?: string | null
          subscription_status?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_current_course_id_fkey"
            columns: ["current_course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      progression_phrases: {
        Row: {
          created_at: string | null
          id: string
          phrase_name: string
          position: number
          progression_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          phrase_name: string
          position?: number
          progression_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          phrase_name?: string
          position?: number
          progression_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "progression_phrases_progression_id_fkey"
            columns: ["progression_id"]
            isOneToOne: false
            referencedRelation: "progressions"
            referencedColumns: ["id"]
          },
        ]
      }
      progressions: {
        Row: {
          category: string | null
          created_at: string | null
          id: string
          intended_scale: string | null
          level: number | null
          name: string
          preview_phrase_name: string | null
          tags: string[] | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string | null
          id?: string
          intended_scale?: string | null
          level?: number | null
          name?: string
          preview_phrase_name?: string | null
          tags?: string[] | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          category?: string | null
          created_at?: string | null
          id?: string
          intended_scale?: string | null
          level?: number | null
          name?: string
          preview_phrase_name?: string | null
          tags?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      scale_calibrations: {
        Row: {
          created_at: string | null
          frequency_map: NonNullable<Json>
          id: string
          scale_id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          frequency_map?: NonNullable<Json>
          id?: string
          scale_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          frequency_map?: NonNullable<Json>
          id?: string
          scale_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      sections: {
        Row: {
          course_id: string
          created_at: string | null
          id: string
          is_published: boolean | null
          order_index: number
          title: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string | null
          id?: string
          is_published?: boolean | null
          order_index?: number
          title: string
        }
        Update: {
          course_id?: string
          created_at?: string | null
          id?: string
          is_published?: boolean | null
          order_index?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "sections_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_patterns: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_public: boolean
          likes_count: number | null
          name: string
          pattern_json: NonNullable<Json>
          profile_id: string | null
          share_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_public?: boolean
          likes_count?: number | null
          name: string
          pattern_json: NonNullable<Json>
          profile_id?: string | null
          share_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_public?: boolean
          likes_count?: number | null
          name?: string
          pattern_json?: NonNullable<Json>
          profile_id?: string | null
          share_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_patterns_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "shared_patterns_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      silent_beat_scores: {
        Row: {
          avg_drift_ms: number
          created_at: string | null
          id: string
          level: number
          rounds: NonNullable<Json>
          style: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avg_drift_ms: number
          created_at?: string | null
          id?: string
          level: number
          rounds?: NonNullable<Json>
          style?: string | null
          user_id: string
        }
        Update: {
          avg_drift_ms?: number
          created_at?: string | null
          id?: string
          level?: number
          rounds?: NonNullable<Json>
          style?: string | null
          user_id?: string
        }
        Relationships: []
      }
      songs: {
        Row: {
          created_at: string
          id: string
          name: string
          pattern_json: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          pattern_json: NonNullable<Json>
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          pattern_json?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      sound_samples: {
        Row: {
          builder: string | null
          created_at: string
          id: string
          note: string | null
          octave: number | null
          recorded_by: string | null
          recorded_on_handpan: string | null
          scale_name: string | null
          sha256: string | null
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          builder?: string | null
          created_at?: string
          id?: string
          note?: string | null
          octave?: number | null
          recorded_by?: string | null
          recorded_on_handpan?: string | null
          scale_name?: string | null
          sha256?: string | null
          storage_path: string
        }
        Update: {
          builder?: string | null
          created_at?: string
          id?: string
          note?: string | null
          octave?: number | null
          recorded_by?: string | null
          recorded_on_handpan?: string | null
          scale_name?: string | null
          sha256?: string | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "sound_samples_recorded_on_handpan_fkey"
            columns: ["recorded_on_handpan"]
            isOneToOne: false
            referencedRelation: "user_handpans"
            referencedColumns: ["id"]
          },
        ]
      }
      student_assignments: {
        Row: {
          assigned_at: string | null
          assigned_by: string
          assignment_id: string
          due_date: string | null
          id: string
          status: string
          student_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_by: string
          assignment_id: string
          due_date?: string | null
          id?: string
          status?: string
          student_id: string
          updated_at?: string | null
        }
        Update: {
          assigned_at?: string | null
          assigned_by?: string
          assignment_id?: string
          due_date?: string | null
          id?: string
          status?: string
          student_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_assignments_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      student_exercise_progress: {
        Row: {
          completed_at: string | null
          current_bpm: number
          exercise_id: string
          id: string
          started_at: string | null
          status: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          current_bpm?: number
          exercise_id: string
          id?: string
          started_at?: string | null
          status?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          current_bpm?: number
          exercise_id?: string
          id?: string
          started_at?: string | null
          status?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_exercise_progress_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      student_lesson_settings: {
        Row: {
          custom_bpm: number | null
          custom_pattern_name: string | null
          id: string
          lesson_id: string
          previous_bpm: number | null
          previous_pattern_name: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          custom_bpm?: number | null
          custom_pattern_name?: string | null
          id?: string
          lesson_id: string
          previous_bpm?: number | null
          previous_pattern_name?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          custom_bpm?: number | null
          custom_pattern_name?: string | null
          id?: string
          lesson_id?: string
          previous_bpm?: number | null
          previous_pattern_name?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_lesson_settings_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      student_sessions: {
        Row: {
          completed: boolean[]
          count: number
          created_at: string
          id: string
          student_id: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          completed: boolean[]
          count: number
          created_at?: string
          id?: string
          student_id: string
          teacher_id: string
        }
        Update: {
          completed?: boolean[]
          count?: number
          created_at?: string
          id?: string
          student_id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_sessions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "student_sessions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "student_sessions_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "student_sessions_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      submission_item_responses: {
        Row: {
          id: string
          item_id: string
          responded_at: string | null
          response_data: NonNullable<Json>
          submission_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          responded_at?: string | null
          response_data?: NonNullable<Json>
          submission_id: string
        }
        Update: {
          id?: string
          item_id?: string
          responded_at?: string | null
          response_data?: NonNullable<Json>
          submission_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "submission_item_responses_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "assignment_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "submission_item_responses_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "assignment_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_invitations: {
        Row: {
          course_ids: string[] | null
          created_at: string | null
          id: string
          status: string
          student_email: string
          student_id: string | null
          teacher_id: string
          token: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          course_ids?: string[] | null
          created_at?: string | null
          id?: string
          status?: string
          student_email: string
          student_id?: string | null
          teacher_id: string
          token?: string | null
          updated_at?: string | null
        }
        Update: {
          course_ids?: string[] | null
          created_at?: string | null
          id?: string
          status?: string
          student_email?: string
          student_id?: string | null
          teacher_id?: string
          token?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      teacher_students: {
        Row: {
          created_at: string | null
          student_id: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          student_id: string
          teacher_id: string
        }
        Update: {
          created_at?: string | null
          student_id?: string
          teacher_id?: string
        }
        Relationships: []
      }
      technique_flash_cards: {
        Row: {
          category: string
          created_at: string | null
          id: string
          is_default_enabled: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string | null
          id?: string
          is_default_enabled?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          category?: string
          created_at?: string | null
          id?: string
          is_default_enabled?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      user_courses: {
        Row: {
          course_id: string
          enrolled_at: string | null
          id: string
          is_archived: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          enrolled_at?: string | null
          id?: string
          is_archived?: boolean
          user_id: string
        }
        Update: {
          course_id?: string
          enrolled_at?: string | null
          id?: string
          is_archived?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      user_handpans: {
        Row: {
          add_count: number
          bottom_image_rotation: number | null
          bottom_image_url: string | null
          builder: string | null
          copied_from: Json | null
          created_at: string | null
          id: string
          image_rotation: number | null
          is_active: boolean | null
          is_audio_shared: boolean
          is_scale_shared: boolean
          name: string
          note_map: Json | null
          scale_name: string | null
          share_token: string | null
          shared_at: string | null
          sort_order: number | null
          top_image_url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          add_count?: number
          bottom_image_rotation?: number | null
          bottom_image_url?: string | null
          builder?: string | null
          copied_from?: Json | null
          created_at?: string | null
          id?: string
          image_rotation?: number | null
          is_active?: boolean | null
          is_audio_shared?: boolean
          is_scale_shared?: boolean
          name: string
          note_map?: Json | null
          scale_name?: string | null
          share_token?: string | null
          shared_at?: string | null
          sort_order?: number | null
          top_image_url: string
          user_id: string
        }
        Update: {
          add_count?: number
          bottom_image_rotation?: number | null
          bottom_image_url?: string | null
          builder?: string | null
          copied_from?: Json | null
          created_at?: string | null
          id?: string
          image_rotation?: number | null
          is_active?: boolean | null
          is_audio_shared?: boolean
          is_scale_shared?: boolean
          name?: string
          note_map?: Json | null
          scale_name?: string | null
          share_token?: string | null
          shared_at?: string | null
          sort_order?: number | null
          top_image_url?: string
          user_id?: string
        }
        Relationships: []
      }
      user_lesson_progress: {
        Row: {
          completed_at: string | null
          id: string
          lesson_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          id?: string
          lesson_id: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          id?: string
          lesson_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_lesson_progress_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_patterns: {
        Row: {
          created_at: string | null
          description: string | null
          difficulty: number | null
          id: string
          launch_date: string
          pattern_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          difficulty?: number | null
          id?: string
          launch_date: string
          pattern_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          difficulty?: number | null
          id?: string
          launch_date?: string
          pattern_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_patterns_pattern_id_fkey"
            columns: ["pattern_id"]
            isOneToOne: false
            referencedRelation: "patterns"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          user_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          user_id?: string | null
          username?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          user_id?: string | null
          username?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_teacher_invitation: {
        Args: { p_invitation_id: string }
        Returns: undefined
      }
      accept_teacher_invitation_by_token: {
        Args: { p_token: string }
        Returns: undefined
      }
      add_shared_handpan: {
        Args: { p_token: string }
        Returns: {
          add_count: number
          bottom_image_rotation: number | null
          bottom_image_url: string | null
          builder: string | null
          copied_from: Json | null
          created_at: string | null
          id: string
          image_rotation: number | null
          is_active: boolean | null
          is_audio_shared: boolean
          is_scale_shared: boolean
          name: string
          note_map: Json | null
          scale_name: string | null
          share_token: string | null
          shared_at: string | null
          sort_order: number | null
          top_image_url: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "user_handpans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      announce_course_update: {
        Args: { p_course_id: string; p_note?: string; p_notify?: boolean }
        Returns: Json
      }
      can_add_custom_handpan: { Args: { p_user: string }; Returns: boolean }
      can_manage_course: { Args: { p_course_id: string }; Returns: boolean }
      can_use_sound: {
        Args: { p_sound_id: string; p_user: string }
        Returns: boolean
      }
      check_email_exists: { Args: { p_email: string }; Returns: boolean }
      copy_course_sections: {
        Args: { source_course_id: string; target_course_id: string }
        Returns: undefined
      }
      copy_pattern_to_student: {
        Args: { p_data: Json; p_name: string; p_student_id: string }
        Returns: undefined
      }
      course_update_pending: { Args: { p_course_id: string }; Returns: Json }
      course_update_recipients: {
        Args: { p_course_id: string }
        Returns: string[]
      }
      create_teacher_invitation:
        | {
            Args: { p_student_email: string }
            Returns: {
              invitation_id: string
              student_exists: boolean
              token: string
            }[]
          }
        | {
            Args: { p_course_ids?: string[]; p_student_email: string }
            Returns: {
              invitation_id: string
              student_exists: boolean
              token: string
            }[]
          }
      current_user_role: { Args: Record<PropertyKey, never>; Returns: string }
      current_user_role_for: { Args: { p_user_id: string }; Returns: string }
      decline_teacher_invitation: {
        Args: { p_invitation_id: string }
        Returns: undefined
      }
      free_handpan_name: { Args: { p_name: string }; Returns: string }
      get_assignment_items_for_student: {
        Args: { p_assignment_id: string }
        Returns: {
          assignment_id: string
          config: Json | null
          created_at: string | null
          id: string
          instructions: string | null
          item_type: string
          required: boolean
          sort_order: number
          title: string
        }[]
        SetofOptions: {
          from: "*"
          to: "assignment_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_shared_handpan: { Args: { p_token: string }; Returns: Json }
      get_student_exercise_progress: {
        Args: { p_student_id: string }
        Returns: {
          category: string
          completed_at: string
          description: string
          exercise_id: string
          name: string
          sort_order: number
          started_at: string
          status: string
          updated_at: string
        }[]
      }
      get_students_for_teacher: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_name: string
          joined_at: string
          last_assignment_update: string
          last_name: string
          last_seen_at: string
          user_id: string
          username: string
        }[]
      }
      handpan_owner_name: { Args: { p_user: string }; Returns: string }
      keep_pattern_checkpoint: {
        Args: { p_pattern_id: string }
        Returns: boolean
      }
      next_handpan_audio_seq: { Args: { p_seq_key: string }; Returns: number }
      note_map_sounds: {
        Args: { p_note_map: Json }
        Returns: {
          note_label: string
          sound_id: string
        }[]
      }
      process_pending_invitations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      request_tekmatix_sync: { Args: { p_user_id: string }; Returns: undefined }
      restore_pattern_version: {
        Args: { p_version_id: string }
        Returns: {
          archived: boolean | null
          created_at: string
          data: NonNullable<Json>
          folder_id: string | null
          id: string
          name: string
          source: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "patterns"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      shared_note_map: {
        Args: { p_note_map: Json; p_with_sounds: boolean }
        Returns: Json
      }
      user_id_by_email: { Args: { p_email: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
