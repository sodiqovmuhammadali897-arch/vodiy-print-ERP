// SMS texts and rules shared by the server (sms.js) and the app
// (src/lib/sms.ts keeps the same rules — keep the two in step).
// 2026-12-16, the owner: «SMS xizmatini ulashimiz kerak» → Mois Zvonki,
// from each manager's own phone (SIM card).

const DEFAULT_SMS = {
  daily_cap: 50,
  templates: [
    { key: "noanswer", label: "Javob bermadi", text: "Assalomu alaykum, {Ism}! Vodiy Print'dan qo'ng'iroq qildik. Qulay vaqtda shu raqamga qayta qo'ng'iroq qiling." },
    { key: "price", label: "Narx yubordim", text: "Assalomu alaykum, {Ism}! Vodiy Print'dan narxlarni yubordik. Savollar bo'lsa shu raqamga qo'ng'iroq qiling." },
    { key: "maket", label: "Maket tayyor", text: "Assalomu alaykum, {Ism}! Maketingiz tayyor, ko'rib chiqib javob bering. Vodiy Print" },
    { key: "address", label: "Manzil", text: "Vodiy Print manzili: Farg'ona shahri. Kelishdan oldin shu raqamga qo'ng'iroq qiling." },
  ],
  auto: {
    // «Buyurtma qabul qilindi» (2027-01-01, the owner's words).
    accepted: { on: false, text: "Assalomu alaykum, {Ism}! Buyurtmangiz {Buyurtma} ID bilan qabul qilindi. {Muddat} kuni soat {Soat} da tayyor bo'ladi. Muammo bo'lsa @vodiyprint_ceo rahbariyatga Telegramdan yozing.", fallback_line: "" },
    noanswer: { on: false, text: "Assalomu alaykum! Vodiy Print'dan qo'ng'iroq qildik. Qulay vaqtda shu raqamga qayta qo'ng'iroq qiling." },
    ready: { on: false, text: "Assalomu alaykum, {Ism}! {Buyurtma} raqamli buyurtmangiz tayyor. Olib ketishingiz mumkin. Vodiy Print" },
    debt: { on: false, text: "Assalomu alaykum, {Ism}! {Buyurtma} raqamli buyurtma bo'yicha {Qoldiq} so'm to'lov qoldi. Savol bo'lsa shu raqamga yozing. Vodiy Print" },
  },
};
const AUTO_KINDS = ["accepted", "noanswer", "ready", "debt"];

// crm_settings/main.sms over the defaults.
function smsSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const cap = Number(r.daily_cap);
  const templates = Array.isArray(r.templates) && r.templates.length
    ? r.templates.filter((t) => t && String(t.text || "").trim()).map((t, i) => ({ key: String(t.key || `t${i}`), label: String(t.label || "Matn").slice(0, 40), text: String(t.text).slice(0, 480) }))
    : DEFAULT_SMS.templates;
  const auto = {};
  for (const k of AUTO_KINDS) {
    const a = (r.auto && r.auto[k]) || {};
    auto[k] = { on: a.on === true, text: String(a.text || "").trim() ? String(a.text).slice(0, 480) : DEFAULT_SMS.auto[k].text };
    // A work line for orders whose manager has no phone connected ("" = no SMS).
    if (k === "accepted") auto[k].fallback_line = /^\d{4}$/.test(String(a.fallback_line || "")) ? String(a.fallback_line) : "";
  }
  return { daily_cap: cap > 0 ? Math.min(Math.round(cap), 500) : DEFAULT_SMS.daily_cap, templates, auto };
}

// Curly quotes and the Uzbek ʻ would turn the SMS into Unicode (70 chars a
// part instead of 160): plain ' instead.
const plain = (s) => String(s || "").replace(/[‘’ʻʼ`´]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, "-");

// The words a text may hold → the value's key in `vars`.
const WORDS = { Buyurtma: "order", Qoldiq: "rest", Muddat: "date", Soat: "time", Summa: "sum", Avans: "paid", Mahsulot: "product", Menejer: "manager" };

// {Ism}, {Buyurtma}, {Muddat} …; an empty name drops «, {Ism}» with it, and a
// sentence that needs another missing value is left out whole.
function fillSms(tpl, vars = {}) {
  let s = String(tpl || "")
    .split(/(?<=[.!?])[ \t]+/)
    .filter((part) => Object.entries(WORDS).every(([w, k]) => !part.includes(`{${w}}`) || String(vars[k] ?? "") !== ""))
    .join(" ");
  const name = String(vars.name || "").trim();
  if (!name) s = s.replace(/,\s*\{Ism\}/g, "").replace(/\{Ism\},?\s*/g, "");
  s = s.replace(/\{Ism\}/g, () => name);
  for (const [w, k] of Object.entries(WORDS)) s = s.split(`{${w}}`).join(String(vars[k] ?? ""));
  return plain(s).replace(/[ \t]+/g, " ").trim();
}

const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";
// How many SMS parts a text takes (GSM-7: 160 / 153; Unicode: 70 / 67).
function smsParts(text) {
  const s = String(text || "");
  let gsm = true;
  let units = 0;
  for (const ch of s) {
    if (GSM.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else { gsm = false; break; }
  }
  if (!gsm) units = [...s].length;
  const one = gsm ? 160 : 70;
  const many = gsm ? 153 : 67;
  const parts = units === 0 ? 0 : units <= one ? 1 : Math.ceil(units / many);
  return { chars: units, parts, unicode: !gsm, limit: parts <= 1 ? one : many * parts };
}

// A customer's first name, or "" for a placeholder name.
function firstName(full) {
  const s = String(full || "").trim();
  if (!s || /^(noma'?lum|avtokontakt|автоконтакт|без имени|\+?\d)/i.test(s)) return "";
  return plain(s.split(/\s+/)[0]);
}

// "1 250 000"
const groupSum = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// Uzbek number → +998XXXXXXXXX, or "" when it isn't one.
function smsPhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  const nine = d.length === 9 ? d : d.length === 12 && d.startsWith("998") ? d.slice(3) : "";
  return nine ? `+998${nine}` : "";
}

module.exports = { DEFAULT_SMS, AUTO_KINDS, smsSettings, fillSms, smsParts, firstName, groupSum, smsPhone, plain };
