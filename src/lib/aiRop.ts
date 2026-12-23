// «AI ROP» page (Sotuv bo'limi, 2026-12-22, owner: «kirsam tahlil umumiy,
// managerlarga faqat o'ziniki»). Reads call_reviews written every evening by
// meta-webhook/callRop.js; the step list and the drills match
// meta-webhook/callReview.js. Since 2026-12-23 a review also has the verdict,
// the customer's need, the key moments with their time and the next step
// (older reviews lack them). Pure.
export const ROP_STEPS: { key: string; title: string }[] = [
  { key: "kontakt", title: "Kontakt" },
  { key: "ramka", title: "Ramka" },
  { key: "ehtiyoj", title: "Ehtiyoj" },
  { key: "tavsiya", title: "Tavsiya" },
  { key: "narx", title: "Narx va muddat" },
  { key: "etiroz", title: "E'tiroz" },
  { key: "yopish", title: "Yopish" },
  { key: "keyingi", title: "Keyingi qadam" },
];

export const DRILLS: Record<string, string> = {
  kontakt: "Har qo'ng'iroqni ism, kompaniya va «gaplashishga vaqtingiz bormi?» bilan boshlang.",
  ramka: "Savoldan oldin ramka: «Avval 2-3 ta savol beraman, keyin variant va narxni aytaman, maylimi?»",
  ehtiyoj: "Narxdan oldin har doim 3 savol: nima uchun · nechta · qachonga.",
  tavsiya: "Narxdan oldin bitta aniq variant taklif qiling va nega aynan shu ekanini ayting.",
  narx: "Narxni muddat va «tiraj oshsa arzonlashadi» bilan birga ayting.",
  etiroz: "«Qimmat» desa, chegirmadan oldin so'rang: «Nimaga solishtiryapsiz?»",
  yopish: "Har suhbat oxirida o'zingiz taklif qiling: maket, hisob yoki avans.",
  keyingi: "Suhbat aniq vaqt bilan tugasin: «Ertaga soat 11 da maketni yuboraman».",
};

export type RopMoment = { time: string; kind: "yaxshi" | "xato" | "chala"; title: string; said?: string; better?: string; why?: string };

export type CallReview = {
  id: string;
  call_id?: string;
  at?: string | null;
  direction?: string | null;
  duration?: number;
  manager?: string;
  staff_email?: string | null;
  lead_id?: string | null;
  lead_number?: string | null;
  lead_source?: string | null;
  review?: {
    sales_call?: boolean;
    topic?: string;
    steps?: { key: string; done: string; note?: string }[];
    score?: number;
    best?: string;
    missed?: string;
    advice?: string;
    outcome?: string;
    verdict?: string;
    customer?: { need?: string; deadline?: string; worry?: string };
    moments?: RopMoment[];
    next_action?: { what?: string; when?: "bugun" | "ertaga" | "shu hafta" | "kerak emas"; message?: string };
    recoverable?: boolean;
    recover_reason?: string;
  } | null;
};

export type RopPeriod = "today" | "week" | "month";
export const ROP_PERIODS: { key: RopPeriod; label: string }[] = [
  { key: "today", label: "Bugun" },
  { key: "week", label: "Hafta" },
  { key: "month", label: "Oy" },
];

const TZ = 5 * 3600e3;
const dayOf = (ms: number) => new Date(ms + TZ).toISOString().slice(0, 10);

// Calls of the period, by the call's own time (Tashkent); week = 7 days.
export function inPeriod(rows: CallReview[], period: RopPeriod, now = Date.now()): CallReview[] {
  const from = period === "today" ? dayOf(now) : dayOf(now - (period === "week" ? 6 : 29) * 864e5);
  return rows.filter((r) => {
    const t = Date.parse(r.at || "");
    return Number.isFinite(t) && dayOf(t) >= from;
  });
}

export const isSales = (r: CallReview) => !!r.review && r.review.sales_call !== false;
const avg = (rows: CallReview[]) => (rows.length ? Math.round(rows.reduce((s, r) => s + (r.review?.score || 0), 0) / rows.length) : null);

export function ropSummary(rows: CallReview[]) {
  const ok = rows.filter(isSales);
  const next = ok.filter((r) => r.review!.outcome === "buyurtma kelishildi" || r.review!.outcome === "keyingi qadam kelishildi").length;
  const none = ok.filter((r) => r.review!.outcome === "aniq kelishuv yo'q").length;
  const missedBy = new Map<string, number>();
  for (const r of ok) for (const s of r.review!.steps || []) if (s.done === "yo'q") missedBy.set(s.key, (missedBy.get(s.key) || 0) + 1);
  const weak = [...missedBy.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, n]) => ({ key, title: ROP_STEPS.find((s) => s.key === key)?.title || key, n, share: ok.length ? Math.round((n / ok.length) * 100) : 0 }));
  const byManager = new Map<string, CallReview[]>();
  for (const r of ok) byManager.set(r.manager || "Aniqlanmagan", [...(byManager.get(r.manager || "Aniqlanmagan") || []), r]);
  const managers = [...byManager.entries()].map(([name, list]) => ({ name, calls: list.length, score: avg(list) || 0 })).sort((a, b) => b.score - a.score);
  // The one thing to practise: the advice of the latest call that missed the
  // most common step.
  const top = weak[0]?.key;
  const tip = top ? [...ok].sort((a, b) => String(b.at).localeCompare(String(a.at))).find((r) => (r.review!.steps || []).some((s) => s.key === top && s.done === "yo'q"))?.review?.advice || "" : "";
  return { calls: ok.length, skipped: rows.length - ok.length, score: avg(ok), next, none, weak, managers, tip };
}

// Deals a follow-up can still save.
export const recoverable = (rows: CallReview[]) => rows.filter((r) => isSales(r) && r.review!.recoverable && r.review!.outcome !== "buyurtma kelishildi");

// A seller's habit for the week: the step they missed most the week before
// (else this week so far), and how today's calls did on it. The same rule as
// meta-webhook/callReview.js drillFor.
export function drillFor(rows: CallReview[], now = Date.now()) {
  const d = new Date(now + TZ);
  const monday = dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) - TZ);
  const prevMonday = dayOf(Date.parse(`${monday}T00:00:00+05:00`) - 7 * 864e5);
  const sales = rows.filter((r) => isSales(r) && r.at);
  const day = (r: CallReview) => dayOf(Date.parse(r.at!));
  let base = sales.filter((r) => day(r) >= prevMonday && day(r) < monday);
  if (!base.length) base = sales.filter((r) => day(r) >= monday);
  const missed: Record<string, number> = {};
  for (const r of base) for (const s of r.review!.steps || []) if (s.done === "yo'q" || s.done === "qisman") missed[s.key] = (missed[s.key] || 0) + (s.done === "yo'q" ? 2 : 1);
  const key = ROP_STEPS.map((s) => s.key)
    .filter((k) => missed[k])
    .sort((a, b) => missed[b] - missed[a])[0];
  if (!key) return null;
  const relevant = sales.filter((r) => day(r) === dayOf(now) && (r.review!.steps || []).some((s) => s.key === key && s.done !== "kerak emas"));
  const done = relevant.filter((r) => r.review!.steps!.some((s) => s.key === key && s.done === "ha")).length;
  return { key, text: DRILLS[key], done, of: relevant.length };
}

// «1:05» → 65 (seconds into the recording), within its length.
export function momentSeconds(time: string | undefined, duration = 0): number {
  const m = String(time || "").match(/(?:(\d+):)?(\d+):(\d{2})/);
  if (!m) return 0;
  const s = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return duration > 0 ? Math.min(s, Math.max(0, Math.floor(duration) - 1)) : s;
}

// When the «+ Zadacha» of a next step is due (Tashkent): «bugun» → in two
// hours (within 09:00–18:00, else tomorrow 10:00); «ertaga» → 10:00 tomorrow;
// «shu hafta» → 10:00 in two days.
export function taskSlot(when: string | undefined, now = Date.now()): { date: string; time: string } {
  if (when !== "bugun") return { date: dayOf(now + (when === "shu hafta" ? 2 : 1) * 864e5), time: "10:00" };
  const t = new Date(now + TZ + 2 * 3600e3);
  const hour = t.getUTCHours();
  if (dayOf(now) !== t.toISOString().slice(0, 10) || hour >= 18) return { date: dayOf(now + 864e5), time: "10:00" };
  if (hour < 9) return { date: dayOf(now), time: "09:00" };
  return { date: dayOf(now), time: t.toISOString().slice(11, 16) };
}
