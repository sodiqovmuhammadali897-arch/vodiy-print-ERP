export type ModuleKey =
  | "dashboard"
  | "leads"
  | "orders"
  | "customers"
  | "products"
  | "proposals"
  | "production"
  | "pechatnik"
  | "textile"
  | "warehouse"
  | "finance"
  | "reports"
  | "attendance"
  | "tasks"
  | "ads"
  | "kpi"
  | "giftbox";

export type PermissionAction = "view" | "edit" | "delete";

export type ModulePermission = {
  view: boolean;
  edit: boolean;
  delete: boolean;
};

export type StaffPermissions = Record<ModuleKey, ModulePermission>;

export type StaffRole = "admin" | "staff";

export type Staff = {
  email: string;
  full_name: string;
  role: StaffRole;
  permissions: StaffPermissions;
  created_at?: string;
  // Explicit link to a managers/{id} record, set by an admin in the Xodim
  // form. When present, Hisobot shows this staff member only their own
  // sales/debt numbers ("Mening hisobotim") regardless of role — this is
  // deliberately NOT inferred from full_name-vs-manager-name matching,
  // which broke in practice (accounts are often created with role
  // "admin" for convenience, and names can be entered inconsistently).
  report_manager_id?: string | null;
  // With report_manager_id: "own" (default) — Buyurtmalar and Hisobot show
  // only that manager's orders; "all" — the whole company's (see
  // lib/orderScope.ts). Bosh sahifa: a seller always sees only their own
  // (lib/homeKind.ts).
  orders_scope?: "own" | "all";
  // HR agent (meta-webhook/hr.js): where attendance reminders and late
  // notices go. Telegram when linked (free), otherwise SMS to `phone`.
  phone?: string;
  attendance_notify?: boolean;
  // May ask the bot in private chat about prices and their own tasks,
  // attendance, KPI and sales (meta-webhook/staffbot.js). Admins always may.
  bot_ask?: boolean;
  // What the bot gives this person (Xodimlar → «Bot unga nima bersin»,
  // lib/botTasks.ts).
  bot_tasks?: Partial<import("./botTasks").BotTasks> | null;
  // amoCRM user this employee is (meta-webhook/amocrm.js). Without it the
  // server matches by email; the "amoCRM tahlil" tab shows them their own.
  amo_user_id?: number | null;
  // The employee's Mois Zvonki account, when it isn't their ERP login
  // (meta-webhook/server.js gives a call's new lead to this person).
  moizvonki_email?: string;
  // Lavozim (lib/staffPosition.ts): only «sales» shows in the sales lists.
  position?: import("./staffPosition").StaffPosition | null;
  telegram_chat_id?: number | null;
  telegram_linked_at?: string | null;
};

export const MODULES: { key: ModuleKey; label: string }[] = [
  { key: "dashboard", label: "Bosh sahifa" },
  { key: "leads", label: "Sotuv bo'limi" },
  { key: "orders", label: "Buyurtmalar" },
  { key: "customers", label: "Mijozlar" },
  { key: "products", label: "Mahsulotlar" },
  { key: "proposals", label: "Tijorat taklifi" },
  { key: "production", label: "Ishlab chiqarish" },
  { key: "pechatnik", label: "Pechatnik" },
  { key: "textile", label: "Textil" },
  { key: "warehouse", label: "Ombor" },
  { key: "finance", label: "Moliya" },
  { key: "reports", label: "Hisobot" },
  { key: "attendance", label: "Davomat va KPI" },
  { key: "tasks", label: "Vazifalar" },
  // Reklama (Targetolog agent): view = see the page; edit = marketolog,
  // reviews proposals before the admin approves them.
  { key: "ads", label: "Reklama va Kontent (marketolog)" },
  // Off by default: the employee's own KPI score and bonus (Davomat va
  // KPI → KPI, the bot's KPI answer, the monthly bonus report in Telegram).
  { key: "kpi", label: "KPI (o'zinikini ko'rish)" },
  // Gift box narxi page: view = see box costs, print prices and markup;
  // edit = change them. Never for a manager account (see rolePermissions).
  { key: "giftbox", label: "Gift box narxi (tannarx va ustama)" },
];

// Whether this account sees its own KPI and bonus. A manager account (even
// one made admin for access) needs the KPI permission ticked explicitly.
export const canSeeOwnKpi = (staff: Pick<Staff, "role" | "permissions" | "report_manager_id"> | null): boolean =>
  !!staff && ((staff.role === "admin" && !staff.report_manager_id) || !!staff.permissions?.kpi?.view);

export const emptyPermissions = (): StaffPermissions => {
  const out = {} as StaffPermissions;
  for (const m of MODULES) {
    out[m.key] = { view: false, edit: false, delete: false };
  }
  return out;
};

export const fullPermissions = (): StaffPermissions => {
  const out = {} as StaffPermissions;
  for (const m of MODULES) {
    out[m.key] = { view: true, edit: true, delete: true };
  }
  return out;
};

// First login from this email auto-provisions an admin staff record so
// there's a way into the permissions panel before any staff docs exist.
export const BOOTSTRAP_ADMIN_EMAIL = "sodiqovmuhammadali897@gmail.com";
