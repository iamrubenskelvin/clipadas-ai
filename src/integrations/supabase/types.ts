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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      clipadas_ai_blocks: {
        Row: {
          created_at: string
          message: string
          model: string
          status: number
        }
        Insert: {
          created_at?: string
          message: string
          model: string
          status: number
        }
        Update: {
          created_at?: string
          message?: string
          model?: string
          status?: number
        }
        Relationships: []
      }
      clipadas_projects: {
        Row: {
          channel: string
          clips: Json
          created_at: string
          cues: Json
          duration: number
          id: string
          live_ended_at: string | null
          original_delete_pending: boolean
          original_deleted_at: string | null
          r2_exports: Json
          user_id: string
          video_name: string
          video_path: string
          video_storage: string
        }
        Insert: {
          channel: string
          clips?: Json
          created_at?: string
          cues?: Json
          duration: number
          id?: string
          live_ended_at?: string | null
          original_delete_pending?: boolean
          original_deleted_at?: string | null
          r2_exports?: Json
          user_id?: string
          video_name: string
          video_path: string
          video_storage?: string
        }
        Update: {
          channel?: string
          clips?: Json
          created_at?: string
          cues?: Json
          duration?: number
          id?: string
          live_ended_at?: string | null
          original_delete_pending?: boolean
          original_deleted_at?: string | null
          r2_exports?: Json
          user_id?: string
          video_name?: string
          video_path?: string
          video_storage?: string
        }
        Relationships: []
      }
      processing_jobs: {
        Row: {
          completed_chunks: number
          created_at: string
          current_step_label: string
          dispatched_at: string | null
          duration_seconds: number
          error_message: string | null
          id: string
          lease_expires_at: string | null
          lease_token: string | null
          pause_reason: string | null
          progress_percent: number
          project_id: string
          retry_count: number
          revision: number
          source_ref: string
          source_type: string
          status: string
          total_chunks: number
          updated_at: string
          user_id: string
        }
        Insert: {
          completed_chunks?: number
          created_at?: string
          current_step_label?: string
          dispatched_at?: string | null
          duration_seconds: number
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          lease_token?: string | null
          pause_reason?: string | null
          progress_percent?: number
          project_id: string
          retry_count?: number
          revision?: number
          source_ref: string
          source_type: string
          status?: string
          total_chunks?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_chunks?: number
          created_at?: string
          current_step_label?: string
          dispatched_at?: string | null
          duration_seconds?: number
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          lease_token?: string | null
          pause_reason?: string | null
          progress_percent?: number
          project_id?: string
          retry_count?: number
          revision?: number
          source_ref?: string
          source_type?: string
          status?: string
          total_chunks?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "processing_jobs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "clipadas_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          caption_style: Json | null
          created_at: string
          display_name: string | null
          id: string
          watermark_style: Json | null
        }
        Insert: {
          avatar_url?: string | null
          caption_style?: Json | null
          created_at?: string
          display_name?: string | null
          id: string
          watermark_style?: Json | null
        }
        Update: {
          avatar_url?: string | null
          caption_style?: Json | null
          created_at?: string
          display_name?: string | null
          id?: string
          watermark_style?: Json | null
        }
        Relationships: []
      }
      r2_uploads: {
        Row: {
          cleanup_key: string | null
          clip_id: string | null
          config_id: string
          content_type: string
          created_at: string
          file_name: string
          file_size: number
          id: string
          object_key: string
          project_id: string | null
          purpose: string
          status: string
          upload_id: string | null
          user_id: string
        }
        Insert: {
          cleanup_key?: string | null
          clip_id?: string | null
          config_id: string
          content_type: string
          created_at?: string
          file_name: string
          file_size: number
          id?: string
          object_key: string
          project_id?: string | null
          purpose: string
          status?: string
          upload_id?: string | null
          user_id: string
        }
        Update: {
          cleanup_key?: string | null
          clip_id?: string | null
          config_id?: string
          content_type?: string
          created_at?: string
          file_name?: string
          file_size?: number
          id?: string
          object_key?: string
          project_id?: string | null
          purpose?: string
          status?: string
          upload_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "r2_uploads_config_id_fkey"
            columns: ["config_id"]
            isOneToOne: false
            referencedRelation: "user_r2_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "r2_uploads_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "clipadas_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      user_r2_configs: {
        Row: {
          access_key_id: string
          account_id: string
          bucket_name: string
          encrypted_secret_key: string
          id: string
          is_connected: boolean
          updated_at: string
          used_bytes: number
          user_id: string
        }
        Insert: {
          access_key_id: string
          account_id: string
          bucket_name: string
          encrypted_secret_key: string
          id?: string
          is_connected?: boolean
          updated_at?: string
          used_bytes?: number
          user_id: string
        }
        Update: {
          access_key_id?: string
          account_id?: string
          bucket_name?: string
          encrypted_secret_key?: string
          id?: string
          is_connected?: boolean
          updated_at?: string
          used_bytes?: number
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      advance_processing_job: {
        Args: {
          p_completed: number
          p_error?: string
          p_job: string
          p_label: string
          p_lease: string
          p_owner: string
          p_pause?: string
          p_progress: number
          p_revision: number
          p_status: string
          p_total: number
        }
        Returns: boolean
      }
      claim_original_deletion: {
        Args: { p_key: string; p_owner: string; p_project: string }
        Returns: undefined
      }
      claim_processing_job: {
        Args: { p_job: string; p_owner: string }
        Returns: string
      }
      enqueue_processing_job: {
        Args: {
          p_duration: number
          p_owner: string
          p_project: string
          p_ref: string
          p_type: string
        }
        Returns: string
      }
      finish_r2_upload: {
        Args: { p_key: string; p_owner: string; p_status: string }
        Returns: undefined
      }
      move_r2_source: {
        Args: {
          p_new_key: string
          p_old_key: string
          p_owner: string
          p_project: string
        }
        Returns: undefined
      }
      reconcile_r2_usage: {
        Args: { p_before: string; p_observed: number; p_owner: string }
        Returns: undefined
      }
      register_r2_export: {
        Args: {
          p_clip: string
          p_key: string
          p_owner: string
          p_project: string
        }
        Returns: undefined
      }
      reserve_r2_upload: {
        Args: {
          p_clip?: string
          p_key: string
          p_name: string
          p_owner: string
          p_project?: string
          p_purpose: string
          p_size: number
          p_type: string
        }
        Returns: string
      }
      save_processing_analysis: {
        Args: {
          p_clips: Json
          p_cues: Json
          p_job: string
          p_lease: string
          p_owner: string
          p_revision: number
        }
        Returns: boolean
      }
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
