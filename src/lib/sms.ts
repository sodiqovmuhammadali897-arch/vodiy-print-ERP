import { auth } from "./firebase";

// SMS through Mois Zvonki, from each manager's own phone (2026-12-16; the
// server is meta-webhook/sms.js). The same texts and rules as
// meta-webhook/smsText.js — keep the two in step.

export type SmsTemplate = { key: string; label: string; text: string };
export type SmsAuto = { on: boolean; text: string; fallback_line?: string };
export type SmsAutoKind = "accepted" | "noanswer" | "ready" | "debt";
export type SmsSettings = { daily_cap: number; templates: SmsTemplate[]; auto: Record<SmsAutoKind, SmsAuto> };

export const SMS_AUTO_KINDS: SmsAutoKind[] = ["accepted", "noanswer", "ready", "debt"];

export const DEFAULT_SMS: SmsSettings = {
  daily_cap: 50,
  templates: [
    { key: "noanswer", label: "Javob bermadi", text: "Assalomu alaykum, {Ism}! Vodiy Print'dan qo'ng'iroq qildik. Qulay vaqtda shu raqamga qayta qo'ng'iroq qiling." },
    { key: "price", label: "Narx yubordim", text: "Assalomu alaykum, {Ism}! Vodiy Print'dan narxlarni yubordik. Savollar bo'lsa shu raqamga qo'ng'iroq qiling." },
    { key: "maket", label: "Maket tayyor", text: "Assalomu alaykum, {Ism}! Maketingiz tayyor, ko'rib chiqib javob bering. Vodiy Print" },
    { key: "address", label: "Manzil", text: "Vodiy Print manzili: Farg'ona shahri. Kelishdan oldin shu raqamga qo'ng'iroq qiling." },
  ],
  auto: {
    accepted: { on: false, text: "Assalomu alaykum, {Ism}! Buyurtmangiz {Buyurtma} ID bilan qabul qilindi. {Muddat} kuni soat {Soat} da tayyor bo'ladi. Muammo bo'lsa @vodiyprint_ceo rahbariyatga Telegramdan yozing.", fallback_line: "" },
    noanswer: { on: false, text: "Assalomu alaykum! Vodiy Print'dan qo'ng'iroq qildik. Qulay vaqtda shu raqamga qayta qo'ng'iroq qiling." },
    ready: { on: false, text: "Assalomu alaykum, {Ism}! {Buyurtma} raqamli buyurtmangiz tayyor. Olib ketishingiz mumkin. Vodiy Print" },
    debt: { on: false, text: "Assalomu alaykum, {Ism}! {Buyurtma} raqamli buyurtma bo'yicha {Qoldiq} so'm to'lov qoldi. Savol bo'lsa shu raqamga yozing. Vodiy Print" },
  },
};

export function smsSettings(raw: unknown): SmsSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<SmsSettings> & { auto?: Partial<Record<SmsAutoKind, Partial<SmsAuto>>> };
  const cap = Number(r.daily_cap);
  const templates =
    Array.isArray(r.templates) && r.templates.length
      ? r.templates
          .filter((t) => t && String(t.text || "").trim())
          .map((t, i) => ({ key: String(t.key || `t${i}`), label: String(t.label || "Matn").slice(0, 40), text: String(t.text).slice(0, 480) }))
      : DEFAULT_SMS.templates;
  const auto = {} as Record<SmsAutoKind, SmsAuto>;
  for (const k of SMS_AUTO_KINDS) {
    const a: Partial<SmsAuto> = r.auto?.[k] || {};
    auto[k] = { on: a.on === true, text: String(a.text || "").trim() ? String(a.text).slice(0, 480) : DEFAULT_SMS.auto[k].text };
    if (k === "accepted") auto[k].fallback_line = /^\d{4}$/.test(String(a.fallback_line || "")) ? String(a.fallback_line) : "";
  }
  return { daily_cap: cap > 0 ? Math.min(Math.round(cap), 500) : DEFAULT_SMS.daily_cap, templates, auto };
}

// Curly quotes and ʻ would make it a Unicode SMS (70 a part): plain '.
export const plainSms = (s: string) =>
  String(s || "").replace(/[‘’ʻʼ`´]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, "-");

// The words a text may hold → the value's key (as meta-webhook/smsText.js).
export const SMS_WORDS = { Buyurtma: "order", Qoldiq: "rest", Muddat: "date", Soat: "time", Summa: "sum", Avans: "paid", Mahsulot: "product", Menejer: "manager" } as const;
export type SmsVars = { name?: string } & Partial<Record<(typeof SMS_WORDS)[keyof typeof SMS_WORDS], string>>;

export function fillSms(tpl: string, vars: SmsVars = {}): string {
  const words = Object.entries(SMS_WORDS);
  let s = String(tpl || "")
    .split(/(?<=[.!?])[ \t]+/)
    .filter((part) => words.every(([w, k]) => !part.includes(`{${w}}`) || String(vars[k] ?? "") !== ""))
    .join(" ");
  const name = String(vars.name || "").trim();
  if (!name) s = s.replace(/,\s*\{Ism\}/g, "").replace(/\{Ism\},?\s*/g, "");
  s = s.replace(/\{Ism\}/g, () => name);
  for (const [w, k] of words) s = s.split(`{${w}}`).join(String(vars[k] ?? ""));
  return plainSms(s).replace(/[ \t]+/g, " ").trim();
}

// What the settings page previews with, and the test SMS sends.
export const SMS_SAMPLE: SmsVars = { name: "Dilshod", order: "VP-1432", rest: "1 450 000", date: "07.01.2027", time: "14:00", sum: "2 450 000", paid: "1 000 000", product: "Paket", manager: "Muhammaddiyor" };

const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

// How many SMS a text takes: GSM-7 160 / 153 a part, Unicode 70 / 67.
export function smsParts(text: string): { chars: number; parts: number; unicode: boolean; limit: number } {
  const s = String(text || "");
  let gsm = true;
  let units = 0;
  for (const ch of s) {
    if (GSM.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (!gsm) units = [...s].length;
  const one = gsm ? 160 : 70;
  const many = gsm ? 153 : 67;
  const parts = units === 0 ? 0 : units <= one ? 1 : Math.ceil(units / many);
  return { chars: units, parts, unicode: !gsm, limit: parts <= 1 ? one : many * parts };
}

export function firstName(full: string | null | undefined): string {
  const s = String(full || "").trim();
  if (!s || /^(noma'?lum|avtokontakt|автоконтакт|без имени|\+?\d)/i.test(s)) return "";
  return plainSms(s.split(/\s+/)[0]);
}

// ── the server ───────────────────────────────────────────────
export type SmsPhone = { line: string; name: string; key: boolean; check: string; today: number };
export type SmsStatus = { cap: number; mine: { line: string; today: number } | null; from?: { line: string; name: string; today: number; mine: boolean } | null; phones: SmsPhone[] | null; month: Record<string, number> | null };

const call = async <T,>(path: string, body?: unknown): Promise<T> => {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || "SMS xizmati javob bermadi");
  return json;
};

export const smsStatus = (leadId?: string) => call<SmsStatus>(`/webhooks/sms/status${leadId ? `?lead_id=${encodeURIComponent(leadId)}` : ""}`);
export const sendTestSms = (p: { phone: string; text: string; line: string }) =>
  call<{ ok: boolean; line: string; sender: string }>("/webhooks/sms/test", p);
export const sendSms = (p: { lead_id?: string; order_id?: string; phone?: string; text: string }) =>
  call<{ ok: boolean; line: string; sender: string }>("/webhooks/sms/send", p);

// ── templates a seller saves from the SMS window (2026-12-18) ─────────
// Personal ones live in sms_templates/{id} (owner only, firestore.rules);
// shared ones in crm_settings/main.sms.templates (the owner only).
export type PersonalSmsTemplate = { id: string; owner_email: string; label: string; text: string };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The customer's name in a typed text → {Ism}, so the template fits anyone.
export function asTemplate(text: string, name: string): string {
  const t = plainSms(text).trim();
  const n = String(name || "").trim();
  if (!n) return t;
  return t.replace(new RegExp(`(^|[^\\p{L}'])(${escapeRe(n)})(?=$|[^\\p{L}'])`, "giu"), "$1{Ism}");
}

// A label and text that can be saved, or the reason they can't.
export function templateProblem(label: string, text: string): string | null {
  if (!label.trim()) return "Shablon nomini yozing";
  if (label.trim().length > 40) return "Nom 40 belgidan oshmasin";
  if (!text.trim()) return "Matn bo'sh";
  if (text.trim().length > 480) return "Matn 480 belgidan oshmasin";
  return null;
}
