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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      alerts: {
        Row: {
          created_at: string
          id: string
          message: string
          post_id: string | null
          resolved: boolean
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          post_id?: string | null
          resolved?: boolean
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          post_id?: string | null
          resolved?: boolean
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          id: number
          slots: NonNullable<Json>
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          slots: NonNullable<Json>
          timezone?: string
          updated_at?: string
        }
        Update: {
          id?: number
          slots?: NonNullable<Json>
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      channel_status: {
        Row: {
          channel: string
          checked_at: string | null
          detail: string | null
          state: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          checked_at?: string | null
          detail?: string | null
          state?: string
        }
        Update: {
          channel?: string
          checked_at?: string | null
          detail?: string | null
          state?: string
        }
        Relationships: []
      }
      metrics: {
        Row: {
          clicks: number | null
          fetched_at: string
          id: string
          post_id: string
          reactions: number | null
          source: string
          views: number | null
        }
        ComputedFields: never
        Insert: {
          clicks?: number | null
          fetched_at?: string
          id?: string
          post_id: string
          reactions?: number | null
          source?: string
          views?: number | null
        }
        Update: {
          clicks?: number | null
          fetched_at?: string
          id?: string
          post_id?: string
          reactions?: number | null
          source?: string
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "metrics_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      pillars: {
        Row: {
          auto_approve: boolean
          best_channels: string[]
          description: string
          name: string
          sort_order: number
          target_share_percent: number
        }
        ComputedFields: never
        Insert: {
          auto_approve?: boolean
          best_channels?: string[]
          description?: string
          name: string
          sort_order?: number
          target_share_percent: number
        }
        Update: {
          auto_approve?: boolean
          best_channels?: string[]
          description?: string
          name?: string
          sort_order?: number
          target_share_percent?: number
        }
        Relationships: []
      }
      post_events: {
        Row: {
          at: string
          detail: string | null
          event: string
          id: string
          post_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          detail?: string | null
          event: string
          id?: string
          post_id: string
        }
        Update: {
          at?: string
          detail?: string | null
          event?: string
          id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_events_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          approved_by_name: string | null
          attempt_count: number
          body: string
          channel: string
          created_at: string
          created_by: string | null
          external_id: string | null
          guardrail: NonNullable<Json>
          hashtags: string[]
          id: string
          idempotency_key: string
          image_url: string | null
          last_error: string | null
          next_attempt_at: string | null
          published_at: string | null
          risk_level: string
          scheduled_at: string | null
          status: Database["public"]["Enums"]["post_status"]
          subject: string | null
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          approved_by_name?: string | null
          attempt_count?: number
          body?: string
          channel: string
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          guardrail?: NonNullable<Json>
          hashtags?: string[]
          id?: string
          idempotency_key?: string
          image_url?: string | null
          last_error?: string | null
          next_attempt_at?: string | null
          published_at?: string | null
          risk_level?: string
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["post_status"]
          subject?: string | null
          topic_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          approved_by_name?: string | null
          attempt_count?: number
          body?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          guardrail?: NonNullable<Json>
          hashtags?: string[]
          id?: string
          idempotency_key?: string
          image_url?: string | null
          last_error?: string | null
          next_attempt_at?: string | null
          published_at?: string | null
          risk_level?: string
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["post_status"]
          subject?: string | null
          topic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          key_facts: string
          name: string
          pack_size: string
          price_inr: number
          sku: string
          sweetened_with: string
        }
        ComputedFields: never
        Insert: {
          key_facts?: string
          name: string
          pack_size: string
          price_inr: number
          sku: string
          sweetened_with?: string
        }
        Update: {
          key_facts?: string
          name?: string
          pack_size?: string
          price_inr?: number
          sku?: string
          sweetened_with?: string
        }
        Relationships: []
      }
      topics: {
        Row: {
          code: string
          created_at: string
          id: string
          pillar: string
          status: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          pillar: string
          status?: string
          topic: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          pillar?: string
          status?: string
          topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "topics_pillar_fkey"
            columns: ["pillar"]
            isOneToOne: false
            referencedRelation: "pillars"
            referencedColumns: ["name"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "founder" | "editor"
      post_status:
        | "draft"
        | "needs_review"
        | "approved"
        | "scheduled"
        | "publishing"
        | "published"
        | "failed"
        | "blocked"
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
    Enums: {
      app_role: ["founder", "editor"],
      post_status: [
        "draft",
        "needs_review",
        "approved",
        "scheduled",
        "publishing",
        "published",
        "failed",
        "blocked",
      ],
    },
  },
} as const
