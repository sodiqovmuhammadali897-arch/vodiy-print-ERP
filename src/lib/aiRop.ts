// «AI ROP» page (Sotuv bo'limi, 2026-12-22, owner: «kirsam tahlil umumiy,
// managerlarga faqat o'ziniki»). Reads call_reviews written by
// meta-webhook/checks/callReviewRun.js; the step list matches
// meta-webhook/callReview.js. Pure.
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

export type CallReview = {
  id: string;
  call_id?: string;
  at?: string | null;
  direction?: string | null;
  duration?: number;
  manager?: string;
  staff_email?: string | null;
  lead_id?: string | null;
  review?: {
    sales_call?: boolean;
    topic?: string;
    steps?: { key: string; done: string; note?: string }[];
    score?: number;
    best?: string;
    missed?: string;
    advice?: string;
    outcome?: string;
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
