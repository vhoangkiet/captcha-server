export interface User {
  id: string
  username: string
  email: string
  role: "user" | "admin"
  status: "active" | "blocked"
  created_at: string
  last_login_at: string | null
}

export interface Plan {
  id: string
  code: string
  name: string
  description: string | null
  price_vnd: number
  duration_days: number
  daily_quota: number
  monthly_quota: number
  rate_limit_per_min: number
  max_api_keys: number
  features: string[]
  active: boolean
  sort_order: number
}

export interface QuotaBucket {
  limit: number
  used: number
  remaining: number
}

export interface Subscription {
  id: string
  plan_id: string
  starts_at: string
  expires_at: string
  status: "active" | "cancelled" | "expired"
  days_left: number
  plan: Plan
}

export interface Me {
  user: User
  subscription: Subscription | null
  quota: { daily: QuotaBucket; monthly: QuotaBucket; minute: QuotaBucket } | null
  api_key_count: number
  trial_used: boolean
}

export interface ApiKey {
  id: string
  prefix: string
  label: string | null
  bound_username: string | null
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

export interface ApiKeyCreated {
  key: string
  api_key: ApiKey
}

export interface PaymentInfo {
  bank_id: string
  account_no: string
  account_name: string
  amount_vnd: number
  memo: string
  qr_url: string
}

export interface Order {
  id: string
  code: string
  plan_id: string
  status: "pending" | "paid" | "expired" | "cancelled" | "refunded"
  amount_vnd: number
  created_at: string
  expires_at: string
  paid_at?: string | null
  payment?: PaymentInfo | null
  plan_name?: string | null
  plan_code?: string | null
  username?: string | null
  user_id?: string | null
}

export interface UsageDay {
  day: string
  requests: number
  solved: number
  skipped: number
  failed: number
}

export interface AdminStats {
  users: { total: number; active: number; blocked: number; new_today: number }
  orders: { pending: number; paid_today: number; revenue_today: number; revenue_month: number }
  usage: { requests_today: number; solved_today: number; skipped_today: number; failed_today: number }
  subscriptions: { active: number; expiring_7d: number }
  top_users: { user_id: string; username: string; requests_today: number }[]
}

export interface AdminUser {
  id: string
  username: string
  email: string
  role: "user" | "admin"
  status: "active" | "blocked"
  created_at: string
  last_login_at: string | null
  subscription: {
    plan_code?: string
    plan_name?: string
    plan_id?: string
    expires_at: string
    days_left: number
  } | null
}

export interface AuditLog {
  id: number
  actor_id: string | null
  action: string
  target_type: string | null
  target_id: string | null
  detail: string | null
  ip: string | null
  created_at: string
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface Settings {
  site_name: string
  support_contact: string
  announcement: string
  bank_id: string
  bank_account_no: string
  bank_account_name: string
  bank_template: string
  registration_enabled: boolean
  trial_enabled: boolean
  orders_enabled: boolean
  order_ttl_minutes: number
  sepay_auth_mode: string
  sepay_account_no: string
  user_info_default_days: number
}
