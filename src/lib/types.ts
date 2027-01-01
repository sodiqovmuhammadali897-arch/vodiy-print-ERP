export type CustomerType = "new" | "regular" | "vip" | "inactive";

export type Customer = {
  id: string;
  customer_number: string | null;
  customer_type: CustomerType;
  source: string;
  industry: string;
  first_name: string;
  last_name: string;
  phone: string;
  extra_phone: string;
  telegram: string;
  company: string;
  position: string;
  region: string;
  address: string;
  note: string;
  manager_name: string;
  created_at: string;
};

// Chat-style comment thread on a customer — each entry is its own record
// (unlike Customer.note, a single free-text field) so who-said-what stays
// visible over time.
export type CustomerNote = {
  id: string;
  customer_id: string;
  author_email: string;
  author_name: string;
  text: string;
  created_at: string;
};

export type Brand = {
  id: string;
  customer_id: string;
  name: string;
  logo_url: string;
  note: string;
  created_at: string;
};

export type OrderStatus =
  | "new"
  | "accepted"
  | "calculating"
  | "awaiting_advance"
  | "design"
  | "approving"
  | "sent_to_production"
  | "production"
  | "quality_control"
  | "ready"
  | "ready_to_deliver"
  | "delivered"
  | "closed"
  | "cancelled";

export type Order = {
  id: string;
  order_number: string | null;
  brand_id: string | null;
  customer_id: string | null;
  manager_id: string | null;
  title: string;
  description: string;
  status: OrderStatus;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  payment_type: string;
  telegram_link: string;
  manager_name: string;
  customer_source: string;
  production_company: string;
  textile_company_id: string | null;
  textile_company_name: string;
  designer_name: string;
  designer_status: string;
  production_manager: string;
  logistics_manager: string;
  qc_manager: string;
  assigned_printer_email: string;
  assigned_printer_name: string;
  delivery_type: string;
  delivery_address: string;
  delivery_location_url: string;
  delivery_phone: string;
  courier: string;
  delivery_date: string | null;
  delivery_time: string;
  delivery_cost: number;
  customer_note: string;
  production_note: string;
  logistics_note: string;
  private_note: string;
  client_request_note: string;
  // Set on the Marja page when a large discount is meant (not a typo).
  discount_confirmed?: boolean;
  is_draft: boolean;
  order_date: string | null;
  deadline: string | null;
  deadline_time?: string | null;
  // The «qabul qilindi» SMS (meta-webhook/sms.js): when, from which phone,
  // and what the phone reported.
  sms_accepted?: { at: string; ok: boolean; line?: string; error?: string | null; phone?: "sent" | "late" } | null;
  completed_at: string | null;
  created_at: string;
  // Client confirmation of the Textil size/color breakdown across this
  // order's line items — a single yes/no per order, not per line, since the
  // client signs off on the whole distribution at once.
  textile_sizes_confirmed_at: string | null;
  textile_sizes_confirmed_by: string;
  // Backfilled from a customer's pre-ERP history (paper records, an old
  // spreadsheet) rather than created through the normal order flow — never
  // touches production/warehouse/logistics, only customer-level stats.
  is_historical: boolean;
  historical_ref: string;
};

// One cell of a Textil size/color quantity breakdown for a single order
// line item (e.g. Qora/L -> 14 dona).
export type SizeBreakdownEntry = {
  color: string;
  size: string;
  qty: number;
};

// Each order line item moves through production independently of the
// others (and independently of the order's own customer-facing status) —
// only new/accepted/production/quality_control/ready are meaningful here,
// reusing OrderStatus purely so StatusBadge/orderStatusLabel work as-is.
export type OrderProduct = {
  id: string;
  order_id: string;
  position: number;
  category: string;
  product_name: string;
  variant: string;
  size: string;
  material: string;
  color: string;
  quantity: number;
  unit_price: number;
  discount: number;
  total: number;
  note: string;
  // Only used for Textil-category lines: a per color/size quantity
  // distribution. When non-empty, `quantity` is the sum of its entries.
  size_breakdown: SizeBreakdownEntry[];
  production_status: OrderStatus;
  production_company: string;
  assigned_printer_email: string;
  assigned_printer_name: string;
  production_accepted_at: string | null;
  production_completed_at: string | null;
  // Set when the line was picked from the Mahsulotlar catalog: the unit
  // price then follows the product's price tiers as the quantity changes,
  // until a manager types their own price (price_manual).
  catalog_product_id?: string | null;
  price_manual?: boolean;
  // A gift box line (lib/giftbox.ts): the name and market price the
  // manager typed and the items the logo is printed on (type_id: the
  // first version, 2026-11-10, with admin-made types).
  giftbox?: { name?: string; box_cost?: number; type_id?: string; items: { name: string; qty: number }[] } | null;
  // A souvenir line priced from the owner's table (lib/giftbox.ts).
  souvenir?: { name: string; logo: boolean } | null;
};

// A saved color/size quantity distribution an employee can reuse on a
// future order for the same or a similar product (e.g. school uniforms
// ordered every term with the same breakdown).
export type TextileSizeTemplate = {
  id: string;
  name: string;
  product_name: string;
  client_name: string;
  size_breakdown: SizeBreakdownEntry[];
  created_by: string;
  created_at: string;
};

export type OrderPayment = {
  id: string;
  order_id: string;
  amount: number;
  payment_type: string;
  payment_date: string;
  received_by: string;
  note: string;
  created_at: string;
};

export type OrderFile = {
  id: string;
  order_id: string;
  // Which order_products line this file belongs to (matches that
  // product's `position`). Missing on files saved before this field
  // existed — those are treated as belonging to every product line,
  // since there's no way to know which one they were meant for.
  product_position: number | null;
  filename: string;
  url: string;
  mime_type: string;
  size: number;
  link_type: string;
  note: string;
  created_at: string;
};

export type PriceTier = {
  min_qty: number;
  price: number;
};

export type CostTier = {
  min_qty: number;
  cost_price: number;
};

export type Product = {
  id: string;
  name: string;
  unit: string;
  base_price: number;
  category: string; // doubles as "mahsulot turi" (Poligrafiya/Tipografiya/Gift Box/...)
  price_tiers: PriceTier[];
  sizes: string[];
  colors: string[];
  product_code: string;
  image_url: string;
  min_order_qty: number;
  // «Qulay narx»: min_qty of the price tier shown on the customer sheet
  // as the advertised deal; null/absent = not shown.
  best_qty?: number | null;
  lead_time_days: number;
  size_spec: string; // physical size, e.g. "A5 (148x210mm)" — distinct from Textil `sizes`
  material: string;
  print_type: string;
  paper_weight: string;
  lamination: string;
  packaging: string;
  spec_note: string;
  description: string;
  advantages: string[];
  recommended_for: string[];
  sales_notes: string;
  manager_tip: string;
  upsell_product_ids: string[];
  // SPIN questions for sellers (src/lib/salesGuide.ts); empty → the
  // suggestion of the product's kind.
  spin?: { s: string[]; p: string[]; i: string[]; n: string[] } | null;
  is_active: boolean;
  archived_at: string | null;
  created_at: string;
};

// Kept in a separate collection with its own Firestore rules so cost price
// stays readable by admins only, even though the product itself is visible
// to anyone with products.view. Cost tiers mirror price_tiers by min_qty,
// since the supplier's unit cost usually drops with volume too.
// What an order line cost us (Marja page), admin-only like ProductCost.
// id = "<orderId>_L<n>" (the line's place in the order — lib/margin.ts),
// or "order_<orderId>" for an order without lines; older ones used the
// line id. total_cost is authoritative; unit_cost = total_cost / quantity.
export type OrderCost = {
  id: string;
  order_id: string;
  unit_cost: number;
  total_cost: number;
  source: "manual" | "catalog";
  product_name?: string; // the line's product when the cost was typed
  // Who the money for this cost goes to (production_companies) — the
  // «Kimga» on the Marja page, summed in Moliya → Tannarx taqsimoti.
  vendor_id?: string | null;
  vendor_name?: string;
  updated_at?: string;
  updated_by?: string;
};

export type ProductCost = {
  id: string;
  cost_tiers: CostTier[];
  updated_at?: string;
};

// Master list of outsource/in-house production companies, reusable across
// products (a company producing Flayers may also produce Vizitka).
export type ProductionCompany = {
  id: string;
  name: string;
  city: string;
  phone: string;
  telegram: string;
  is_internal: boolean;
  note: string;
  created_at: string;
};

// Links a product to one of its producing companies. Holds no pricing —
// cost stays exclusively in the admin-only ProductCost record — so this
// collection is safe to show to any staff member with products.view.
export type ProductVendor = {
  id: string;
  product_id: string;
  company_id: string;
  company_name: string;
  is_primary: boolean;
  lead_time_days: number;
  note: string;
  created_at: string;
};

export type ProposalItem = {
  product_id?: string;
  name: string;
  unit: string;
  quantity: number;
  price: number;
  total: number;
  // The price was typed by hand: the quantity no longer changes it.
  price_manual?: boolean;
};

export type Proposal = {
  id: string;
  number: string;
  customer_id: string | null;
  recipient_name: string;
  brand_id: string | null;
  title: string;
  items: ProposalItem[];
  subtotal: number;
  discount: number;
  total: number;
  // false — the items are alternatives the customer picks one of, so the
  // sheet shows no grand total. Missing on older proposals = shown.
  show_total?: boolean;
  valid_until: string | null;
  note: string;
  created_at: string;
  // A gift box offer (GiftboxOfferEditor): the box, its items, how many
  // and when it is ready (typed by the manager, e.g. "5 kunda").
  giftbox?: ProposalGiftbox | null;
  // A souvenir offer (SouvenirOfferEditor): rows priced from the owner's table.
  souvenir?: ProposalSouvenir | null;
};

export type ProposalSouvenir = {
  rows: { name: string; logo: boolean; qty: number; unit_price: number; manual?: boolean }[];
  ready_in: string;
};

export type ProposalGiftbox = {
  name: string;
  box_cost: number; // the market price the manager typed
  type_name?: string; // the first version's type name
  items: { name: string; qty: number }[];
  quantity: number;
  unit_price: number;
  ready_in: string;
  // The box's picture (lib/offerPhoto.ts), shown under the price.
  photo?: { url: string; w?: number; h?: number; name?: string } | null;
};

export type CompanySettings = {
  id: string;
  singleton: boolean;
  name: string;
  logo_url: string;
  director_name: string;
  phone: string;
  extra_phone: string;
  email: string;
  telegram: string;
  website: string;
  address: string;
  stir: string;
  mfo: string;
  bank_account: string;
  bank_name: string;
  qr_url: string;
  work_hours: string;
  google_maps: string;
  instagram: string;
  facebook: string;
  youtube: string;
  requisites: string;
  stamp_url: string;
  signature_url: string;
  updated_at: string;
};

// A competitor the Marketolog agent watches (Sozlamalar → Raqobatchilar).
export type Competitor = {
  id: string;
  name: string;
  city: string;
  telegram: string;
  website: string;
  instagram: string;
  maps_url: string;
  note: string;
  active: boolean;
  created_at: string;
};

export type CompetitorResearch = {
  id: string; // = competitor id
  name: string;
  summary: {
    qisqacha?: string;
    narxlar?: string[];
    aksiyalar?: string[];
    kuchli?: string[];
    zaif?: string[];
    sharhlar?: string;
    ozgarishlar?: string;
  };
  sources: string[];
  ad_library?: string;
  telegram_subscribers?: string;
  researched_at: string;
  running_since?: string | null;
  error?: string;
};

export type Holiday = {
  id: string;
  date: string;
  name: string;
};

export type MonthlyPlan = {
  id: string;
  year: number;
  month: number;
  plan_amount: number;
};

export type Manager = {
  id: string;
  name: string;
  monthly_plan: number;
  // KPI: the manager's own sales / collect % (lib/salesKpi.ts); unset →
  // the KPI settings' default. Carries into every month without its own.
  sales_rate?: number | null;
  collect_rate?: number | null;
  avatar_url: string;
  created_at: string;
};

export type Expense = {
  id: string;
  category: string;
  amount: number;
  date: string;
  note: string;
  // Only set when category is "Ta'minotchiga to'lov" — points at an
  // existing ProductionCompany rather than free-typing the same
  // supplier name every time.
  vendor_id: string | null;
  vendor_name: string;
  created_by: string;
  created_at: string;
};

// A bill a supplier (production_companies) has given us — what we owe
// them. Payments against it are ordinary expenses in the
// VENDOR_EXPENSE_CATEGORY with the same vendor_id, so a supplier's
// balance is sum(invoices) − sum(those expenses).
export type SupplierInvoice = {
  id: string;
  vendor_id: string;
  vendor_name: string;
  amount: number;
  date: string;
  order_number: string;
  note: string;
  created_by: string;
  created_at: string;
};

export type StatusHistoryEntry = {
  id: string;
  order_id: string;
  status: OrderStatus;
  changed_by_email: string;
  changed_by_name: string;
  changed_at: string;
};

export type TextileCompany = {
  id: string;
  company_number: string | null;
  name: string;
  contact_person: string;
  phone: string;
  telegram: string;
  address: string;
  note: string;
  is_active: boolean;
  created_at: string;
};

// ── Davomat va KPI ──────────────────────────────────────────────────

export type GeoPoint = { latitude: number; longitude: number };

export type AttendanceStatus =
  | "Kelmagan"
  | "Vaqtida keldi"
  | "Kechikdi"
  | "Ishda"
  | "Tanaffusda"
  | "Ishni tugatdi"
  | "Erta ketdi"
  | "Qo'shimcha ishladi"
  | "Ta'tilda"
  | "Kasallik"
  | "Ruxsat bilan yo'q"
  | "Sababsiz yo'q";

export type AttendanceRecord = {
  id: string;
  employeeId: string; // staff email
  employeeName: string;
  dateCode: string; // "YYYY-MM-DD"
  checkInTime: string | null;
  checkOutTime: string | null;
  checkInTimestamp: string | null;
  checkOutTimestamp: string | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: string;
  // "manual" — filled in by an admin (Davomat → Xodimlar → Qo'lda belgilash).
  authenticationMethod: "selfie" | "hikvision" | "manual";
  checkInLocation: GeoPoint | null;
  checkOutLocation: GeoPoint | null;
  deviceName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkSchedule = {
  id: string;
  workStart: string; // "HH:MM"
  workEnd: string;
  breakStart: string;
  breakEnd: string;
  breakMinutes: number;
  weeklyOffDay: number; // 0 = Sunday
  // Days off, 0 = Sunday … 6 = Saturday (a personal schedule's; otherwise
  // the general weeklyOffDay applies).
  offDays?: number[];
  // Minutes after workStart that still count as on time.
  graceMinutes?: number;
  officeLat: number;
  officeLng: number;
  officeRadiusMeters: number;
  gpsCheckEnabled: boolean;
  updatedAt?: string;
};

// An employee's own hours (work_schedules/{email}); anything not set
// comes from the general schedule.
export type PersonalSchedule = {
  id: string;
  employee_email: string;
  employee_name?: string;
  workStart: string;
  workEnd: string;
  offDays: number[];
  updatedAt?: string;
};

export type LeaveType = "vacation" | "sick" | "excused" | "unexcused";

export type LeaveRequest = {
  id: string;
  employeeId: string;
  employeeName: string;
  type: LeaveType;
  fromDate: string;
  toDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
};

export type AttendanceAuditEntry = {
  id: string;
  attendanceId: string;
  employeeId: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason: string;
  changedBy: string;
  changedAt: string;
};

// ── Vazifalar (Tasks) ───────────────────────────────────────────────

// Yangi → Ishga olindi → Bajarildi. The employee moves it along (on the
// site or with the Telegram buttons, meta-webhook/tasks.js), and whoever
// gave the task gets a Telegram message when it's done.
export type TaskStatus = "new" | "in_progress" | "done";

export type TaskHistoryEntry = {
  status: TaskStatus;
  at: string;
  by_name: string;
  by_email: string;
  note?: string;
};

export type Task = {
  id: string;
  title: string;
  description: string;
  assigned_to_email: string;
  assigned_to_name: string;
  assigned_by_email: string;
  assigned_by_name: string;
  due_date: string | null;
  status: TaskStatus;
  started_at?: string | null;
  completed_at: string | null;
  // What the employee wrote when finishing (optional).
  result_note?: string;
  history?: TaskHistoryEntry[];
  priority?: TaskPriority;
  // Optional link to an order and/or customer.
  order_id?: string | null;
  order_number?: string;
  customer_id?: string | null;
  customer_name?: string;
  // Kept up to date by the server (meta-webhook/tasks.js).
  comment_count?: number;
  file_count?: number;
  template_id?: string | null;
  created_at: string;
};

export type TaskPriority = "high" | "normal" | "low";

// tasks/{id}/comments
export type TaskComment = {
  id: string;
  task_id: string;
  text: string;
  by_email: string;
  by_name: string;
  via?: "web" | "telegram";
  created_at: string;
};

// A proof photo or file for a task (tasks/{id}/files). Stored inline,
// compressed below ~700 KB, because the project doesn't use Firebase Storage.
export type TaskFile = {
  id: string;
  task_id: string;
  name: string;
  mime: string;
  data: string; // data: URL
  size: number;
  by_email: string;
  by_name: string;
  created_at: string;
};

export type TaskRepeat = { type: "daily" | "weekly" | "monthly"; weekday?: number; day?: number };

// A recurring task: the server creates a Task from it on each matching day.
export type TaskTemplate = {
  id: string;
  title: string;
  description: string;
  assigned_to_email: string;
  assigned_to_name: string;
  assigned_by_email: string;
  assigned_by_name: string;
  priority: TaskPriority;
  repeat: TaskRepeat;
  due_in_days: number;
  active: boolean;
  last_created_date: string | null;
  created_at: string;
};

// ── Ombor ────────────────────────────────────────────────────────────
// A flat, freely-named stock list — deliberately separate from the
// Mahsulotlar catalog, since a warehouse item (e.g. "Laminat plyonka",
// "Beydjik lentasi") isn't always a priced, sellable product. Quantity is
// only ever changed through logged WarehouseTransaction entries (kirim/
// chiqim), never edited directly, so the transaction log always explains
// how the current number was reached.

export type WarehouseItem = {
  id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  min_threshold: number;
  note: string;
  created_at: string;
};

export type WarehouseTransactionType = "in" | "out";

export type WarehouseTransaction = {
  id: string;
  item_id: string;
  item_name: string;
  type: WarehouseTransactionType;
  quantity: number;
  reason: string;
  performed_by: string;
  date: string;
  created_at: string;
};

// ── Lidlar / Sotuv voronkasi ─────────────────────────────────────────
// A lead only carries its own status through new/info_given/telegram —
// once it reaches "advance" it has already been converted into a real
// Customer + a real Order, and every later stage (design/production/
// ready/delivered) is read live off that Order's own status (see
// orderStatusToLeadStage in orderConstants.ts) rather than duplicated
// back onto the lead; dragging a converted lead's card in the Kanban
// writes straight to the linked Order instead.
export type LeadStatus =
  | "new"
  | "accepted" // «Qabul qilindi» (CRM, 2026-11-12)
  | "info_given"
  | "offer" // «Taklif yuborildi» (CRM, 2026-11-12)
  | "telegram"
  | "advance"
  | "design"
  | "production"
  | "ready"
  | "delivered"
  | "lost";

export type Lead = {
  id: string;
  lead_number: string | null;
  full_name: string;
  brand: string;
  phone: string;
  telegram: string;
  interested_product_id: string;
  interested_product_name: string;
  source: string;
  // Meta/Instagram Lead Ads architecture — populated by hand today,
  // ready for a future webhook to fill automatically. Blank when the
  // lead didn't come through paid ads.
  campaign_name: string;
  campaign_id: string;
  ad_set_name: string;
  ad_set_id: string;
  ad_name: string;
  ad_id: string;
  form_name: string;
  form_id: string;
  assigned_to_email: string;
  assigned_to_name: string;
  status: LeadStatus;
  region: string;
  industry: string;
  estimated_amount: number;
  next_contact_at: string | null;
  // Set once, the first time a manager moves the lead out of "new" —
  // never overwritten again, so it stays a true "how long until this
  // lead got its first response" measurement (last_contact_at keeps
  // updating on every later touch instead).
  first_contact_at: string | null;
  last_contact_at: string | null;
  note: string;
  lost_reason: string;
  lost_comment: string;
  // Set when lost_reason is "Raqobatchini tanladi" — who won the deal and
  // at what price, for the Marketolog agent's competitor stats.
  lost_competitor?: string;
  lost_competitor_id?: string | null;
  lost_competitor_price?: number;
  converted_customer_id: string | null;
  converted_order_id: string | null;
  created_at: string;
  updated_at: string;
  // amoCRM's lead fields (lib/crm.ts), added with the ERP's own CRM.
  customer_type?: string;
  order_volume?: string;
  payment_type?: string;
  product_types?: string[];
  ready_date?: string | null;
  address?: string;
  tags?: string[];
  // Moved over from amoCRM (step 4, meta-webhook/amoImport.js): its deal id.
  amo_id?: number | null;
  amo_ids?: number[]; // every amoCRM deal joined to this lead (same phone)
  lost_at?: string; // when it was marked lost (step 6; older ones: updated_at)
  // A Meta form lead: every answer as the customer filled it, and the
  // quantity they chose (meta-webhook/leadText.js leadFields, 2026-11-26).
  form_answers?: { label: string; value: string }[];
  quantity?: string;
};

// Mijozlar bazasi (meta-webhook/crmBase.js): one customer per phone with
// every closed deal ever (amoCRM's won/lost and the ERP's lost leads).
export type BaseDeal = {
  key: string;
  source: "amo" | "erp";
  status: "won" | "lost";
  reason: string;
  group: string; // price | competitor | no_answer | wrong_number | cancelled | other | none | won
  closed_at: string;
  created_at: string;
  manager_name: string;
  manager_email: string;
  product: string;
  price: number;
  title: string;
  comment?: string;
  amo_id?: number;
  lead_id?: string;
  fields?: { label: string; value: string }[]; // every filled amoCRM field
  tags?: string[];
};
// A call of the customer: amoCRM's (Mois Zvonki notes, «link» = recording)
// or the ERP's own `calls` (shown next to them, read in the app).
export type BaseCall = { id: string; at: string; dir: "in" | "out"; sec: number; who: string; link: string; src: "amo" | "erp"; answered?: boolean };
export type BaseNote = { id: string; at: string; who: string; text: string };
export type CrmBaseDoc = {
  id: string;
  digits: string;
  phone: string;
  name?: string;
  brand?: string;
  region?: string;
  industry?: string;
  address?: string;
  deals: BaseDeal[];
  last: { status: string; reason: string; group: string; closed_at: string; manager_name: string; source: string };
  lost: number;
  won: number;
  sum: number;
  reopened?: { count: number; last_at: string; lead_id: string; by_name: string; to_name: string } | null;
  calls?: BaseCall[];
  notes?: BaseNote[];
  calls_count?: number;
  talk_sec?: number;
  updated_at?: string;
};

export type LeadTaskType =
  | "call"
  | "telegram"
  | "send_price"
  | "advance_reminder"
  | "design_approval"
  | "follow_up"
  | "ready_notice"
  | "other";

export type LeadTaskStatus = "open" | "done";
// done + cancelled: the lead was closed (switchover), the task counts nowhere.

// A lead's own follow-up/reminder queue — distinct from the general
// `tasks` collection (Vazifalar module), since these are always tied to
// one lead and drive the "Bugungi vazifalarim" widget + in-app
// due-time notifications.
export type LeadTask = {
  id: string;
  lead_id: string;
  lead_name: string;
  type: LeadTaskType;
  due_date: string;
  due_time: string;
  assigned_to_email: string;
  assigned_to_name: string;
  note: string;
  status: LeadTaskStatus;
  completed_at: string | null;
  created_at: string;
  // What came of it — required when a task is done (CRM, 2026-11-12).
  result?: string;
  // Telegram reminders already sent (server, leadTaskBot.js); cleared on a move.
  reminded?: { due?: string; late?: string } | null;
  // Put off to a later day once its day had come (step 5): late in KPI in this month.
  missed?: string;
  cancelled?: boolean;
  amo_task_id?: number;
  missed_at?: string;
  images?: string[];
};

// Auto-written, never edited by hand — the lead's "Faoliyat" timeline.
export type LeadActivity = {
  id: string;
  lead_id: string;
  text: string;
  actor_email: string;
  actor_name: string;
  created_at: string;
  // Present only on entries auto-logged by the Mois Zvonki call webhook —
  // lets the timeline render an inline audio player instead of plain text.
  kind?: "note" | "call" | "sms";
  // An SMS sent through Mois Zvonki (meta-webhook/sms.js).
  sms_text?: string;
  sms_ok?: boolean;
  // What the phone reported (Mois Zvonki «sms.message»): sent, or nothing 15 min on.
  sms_phone?: "sent" | "late";
  sms_dir?: "in" | "out";
  call_direction?: "in" | "out";
  call_answered?: boolean;
  call_duration_seconds?: number;
  call_recording_url?: string;
  // Pictures put on a note or a task (Ctrl+V or upload; lib/offerPhoto.ts).
  images?: string[];
};

// Full telephony log written by the Mois Zvonki webhook (VPS service,
// Admin SDK only) for every finished call — regardless of whether it
// matched a lead/customer, so nothing is ever silently dropped. Matched
// calls also get a mirrored, human-readable LeadActivity entry.
export type CallLog = {
  id: string;
  lead_id: string | null;
  customer_id: string | null;
  phone: string;
  client_name: string;
  direction: "in" | "out";
  answered: boolean;
  duration_seconds: number;
  recording_url: string;
  start_time: string | null;
  answer_time: string | null;
  end_time: string | null;
  created_at: string;
};

// Lightweight lookup collections, upserted automatically whenever a
// lead is saved with a source/campaign not seen before — no dedicated
// management screen yet, but real Firestore documents a future Meta
// Lead Ads webhook can write into directly.
export type LeadSource = {
  id: string;
  name: string;
  created_at: string;
};

export type LeadCampaign = {
  id: string;
  name: string;
  campaign_id: string;
  created_at: string;
};

// ── Kunlik faollik (Ish stoli "Bugungi tizimdan foydalanish") ──────────
// One doc per staff member per day (id: "<date>_<email>"), accumulated by
// a client-side heartbeat while the tab is open and visible — never
// written to directly outside that heartbeat, so `seconds` always reads
// as "roughly how long this person had the app open and in view today".
export type DailyActivity = {
  id: string;
  email: string;
  full_name: string;
  date: string;
  seconds: number;
  updated_at: string;
};
