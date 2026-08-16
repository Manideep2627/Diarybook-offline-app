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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      business_settings: {
        Row: {
          address: string | null
          business_name: string
          created_at: string
          default_selling_price: number
          logo_url: string | null
          owner_id: string
          owner_name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_name?: string
          created_at?: string
          default_selling_price?: number
          logo_url?: string | null
          owner_id: string
          owner_name?: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_name?: string
          created_at?: string
          default_selling_price?: number
          logo_url?: string | null
          owner_id?: string
          owner_name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      customer_holidays: {
        Row: {
          created_at: string
          customer_id: string
          holiday_date: string
          id: string
          note: string | null
          owner_id: string
        }
        Insert: {
          created_at?: string
          customer_id: string
          holiday_date: string
          id?: string
          note?: string | null
          owner_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          holiday_date?: string
          id?: string
          note?: string | null
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_holidays_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          created_at: string
          default_quantity: number
          id: string
          joining_date: string
          milk_type: Database["public"]["Enums"]["milk_type"]
          name: string
          owner_id: string
          phone: string | null
          price_per_liter: number
          status: Database["public"]["Enums"]["customer_status"]
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          default_quantity?: number
          id?: string
          joining_date?: string
          milk_type?: Database["public"]["Enums"]["milk_type"]
          name: string
          owner_id: string
          phone?: string | null
          price_per_liter?: number
          status?: Database["public"]["Enums"]["customer_status"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          default_quantity?: number
          id?: string
          joining_date?: string
          milk_type?: Database["public"]["Enums"]["milk_type"]
          name?: string
          owner_id?: string
          phone?: string | null
          price_per_liter?: number
          status?: Database["public"]["Enums"]["customer_status"]
          updated_at?: string
        }
        Relationships: []
      }
      daily_quantities: {
        Row: {
          created_at: string
          customer_id: string
          entry_date: string
          id: string
          note: string | null
          owner_id: string
          quantity: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_id: string
          entry_date: string
          id?: string
          note?: string | null
          owner_id: string
          quantity?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          entry_date?: string
          id?: string
          note?: string | null
          owner_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_quantities_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_leaves: {
        Row: {
          created_at: string
          employee_id: string
          id: string
          leave_date: string
          note: string | null
          owner_id: string
        }
        Insert: {
          created_at?: string
          employee_id: string
          id?: string
          leave_date: string
          note?: string | null
          owner_id: string
        }
        Update: {
          created_at?: string
          employee_id?: string
          id?: string
          leave_date?: string
          note?: string | null
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_leaves_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_transactions: {
        Row: {
          amount: number
          created_at: string
          employee_id: string
          id: string
          owner_id: string
          remark: string
          txn_date: string
          txn_type: Database["public"]["Enums"]["emp_txn_type"]
        }
        Insert: {
          amount: number
          created_at?: string
          employee_id: string
          id?: string
          owner_id: string
          remark: string
          txn_date?: string
          txn_type: Database["public"]["Enums"]["emp_txn_type"]
        }
        Update: {
          amount?: number
          created_at?: string
          employee_id?: string
          id?: string
          owner_id?: string
          remark?: string
          txn_date?: string
          txn_type?: Database["public"]["Enums"]["emp_txn_type"]
        }
        Relationships: [
          {
            foreignKeyName: "employee_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          address: string | null
          created_at: string
          id: string
          joining_date: string
          monthly_salary: number
          name: string
          owner_id: string
          phone: string | null
          status: Database["public"]["Enums"]["employee_status"]
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          joining_date?: string
          monthly_salary?: number
          name: string
          owner_id: string
          phone?: string | null
          status?: Database["public"]["Enums"]["employee_status"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          joining_date?: string
          monthly_salary?: number
          name?: string
          owner_id?: string
          phone?: string | null
          status?: Database["public"]["Enums"]["employee_status"]
          updated_at?: string
        }
        Relationships: []
      }
      expense_categories: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category_id: string | null
          created_at: string
          expense_date: string
          id: string
          owner_id: string
          remark: string | null
        }
        Insert: {
          amount: number
          category_id?: string | null
          created_at?: string
          expense_date?: string
          id?: string
          owner_id: string
          remark?: string | null
        }
        Update: {
          amount?: number
          category_id?: string | null
          created_at?: string
          expense_date?: string
          id?: string
          owner_id?: string
          remark?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_purchases: {
        Row: {
          created_at: string
          id: string
          note: string | null
          owner_id: string
          price_per_liter: number
          purchase_date: string
          quantity: number
          supplier_id: string
          total_amount: number
        }
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          owner_id: string
          price_per_liter: number
          purchase_date?: string
          quantity: number
          supplier_id: string
          total_amount: number
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          owner_id?: string
          price_per_liter?: number
          purchase_date?: string
          quantity?: number
          supplier_id?: string
          total_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "milk_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_sales: {
        Row: {
          amount: number
          created_at: string
          id: string
          note: string | null
          owner_id: string
          quantity: number
          sale_date: string
          updated_at: string
        }
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          note?: string | null
          owner_id: string
          quantity?: number
          sale_date?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          note?: string | null
          owner_id?: string
          quantity?: number
          sale_date?: string
          updated_at?: string
        }
        Relationships: []
      }
      monthly_bills: {
        Row: {
          bill_month: string
          customer_id: string
          generated_at: string
          id: string
          milk_amount: number
          milk_liters: number
          owner_id: string
          paid_amount: number
          previous_due: number
          product_amount: number
          status: Database["public"]["Enums"]["bill_status"]
          total_amount: number
          updated_at: string
        }
        Insert: {
          bill_month: string
          customer_id: string
          generated_at?: string
          id?: string
          milk_amount?: number
          milk_liters?: number
          owner_id: string
          paid_amount?: number
          previous_due?: number
          product_amount?: number
          status?: Database["public"]["Enums"]["bill_status"]
          total_amount?: number
          updated_at?: string
        }
        Update: {
          bill_month?: string
          customer_id?: string
          generated_at?: string
          id?: string
          milk_amount?: number
          milk_liters?: number
          owner_id?: string
          paid_amount?: number
          previous_due?: number
          product_amount?: number
          status?: Database["public"]["Enums"]["bill_status"]
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          bill_id: string | null
          created_at: string
          customer_id: string
          id: string
          method: string
          note: string | null
          owner_id: string
          payment_date: string
        }
        Insert: {
          amount: number
          bill_id?: string | null
          created_at?: string
          customer_id: string
          id?: string
          method?: string
          note?: string | null
          owner_id: string
          payment_date?: string
        }
        Update: {
          amount?: number
          bill_id?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          method?: string
          note?: string | null
          owner_id?: string
          payment_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "monthly_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      product_sales: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          id: string
          note: string | null
          owner_id: string
          product_id: string
          quantity: number
          sale_date: string
          unit_price: number
        }
        Insert: {
          amount?: number
          created_at?: string
          customer_id: string
          id?: string
          note?: string | null
          owner_id: string
          product_id: string
          quantity?: number
          sale_date?: string
          unit_price?: number
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          id?: string
          note?: string | null
          owner_id?: string
          product_id?: string
          quantity?: number
          sale_date?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_sales_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          owner_id: string
          price: number
          unit: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          owner_id: string
          price?: number
          unit?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          owner_id?: string
          price?: number
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      suppliers: {
        Row: {
          address: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          owner_id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          owner_id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      bill_status: "paid" | "partial" | "pending"
      customer_status: "active" | "inactive"
      emp_txn_type: "advance" | "expense" | "overtime" | "adjustment"
      employee_status: "active" | "inactive"
      milk_type: "cow" | "buffalo" | "mixed"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      bill_status: ["paid", "partial", "pending"],
      customer_status: ["active", "inactive"],
      emp_txn_type: ["advance", "expense", "overtime", "adjustment"],
      employee_status: ["active", "inactive"],
      milk_type: ["cow", "buffalo", "mixed"],
    },
  },
} as const
