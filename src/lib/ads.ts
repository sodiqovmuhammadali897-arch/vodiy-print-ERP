// Reklama (Targetolog agent): what meta-webhook/targetolog.js writes, and
// the stage rules the page and firestore.rules share. Money is in so'm.

export type AdsPeriod = { spend: number; results: number; cpl: number | null };

export type AdsSummary = {
  ok?: boolean;
  error?: string | null;
  last_sync?: string;
  last_error_at?: string;
  account?: { name: string; currency: string; status: number | null; rate: number };
  today?: AdsPeriod;
  yesterday?: AdsPeriod;
  month?: AdsPeriod;
  prev_month_same_days?: AdsPeriod;
  avg_cpl?: number | null;
  // Today's Central Bank dollar rate (meta-webhook/adsSpend.js), or the
  // settings rate when cbu.uz didn't answer.
  rate?: number | null;
  rate_source?: string;
  last_fast?: string;
  usage?: number;
  active_daily_budget?: number;
  daily_limit?: number;
  monthly_limit?: number;
  campaigns?: number;
  active_campaigns?: number;
};

export type AdsCampaign = {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  objective: string;
  active: boolean;
  daily_budget: number;
  today: AdsPeriod;
  yesterday: AdsPeriod;
  d3: AdsPeriod;
  d7: AdsPeriod;
  month: AdsPeriod;
  trend7: number[];
  updated_at?: string;
};

export type AdsStage = "warning" | "review" | "approve" | "approved" | "executing" | "done" | "failed" | "rejected" | "kept";

export type AdsProposal = {
  id: string;
  type: "pause" | "budget" | "resume";
  auto: boolean;
  stage: AdsStage;
  campaign_id: string;
  campaign_name: string;
  title: string;
  reason: string;
  result?: string;
  deadline_at?: string;
  target: { kind: string; id: string; from_som?: number; to_som?: number };
  history: { at: string; by: string; action: string; note?: string }[];
  created_at: string;
  updated_at: string;
};

export type AdsSettings = {
  daily_limit: number;
  monthly_limit: number;
  // The limits in dollars (2026-12-15, the owner: «reklama accountdagi pul
  // ma'lumotlari dollarda tursin»). Set → they win; the so'm fields above are
  // kept equal to them (× the day's rate) for older code.
  daily_limit_usd?: number;
  monthly_limit_usd?: number;
  stop_multiplier: number;
  grace_minutes: number;
  rate: number;
  report_hour: number;
};

export const ADS_DEFAULTS: AdsSettings = { daily_limit: 200000, monthly_limit: 6000000, stop_multiplier: 3, grace_minutes: 120, rate: 12800, report_hour: 10 };

export const OPEN_STAGES: AdsStage[] = ["warning", "review", "approve", "approved", "executing"];

// The moves a person may make — the same as firestore.rules.
export type AdsMove = { to: AdsStage; label: string; tone: "ok" | "no" | "neutral"; action: string };
export function movesFor(stage: AdsStage, role: { admin: boolean; marketer: boolean }): AdsMove[] {
  const out: AdsMove[] = [];
  if (stage === "warning") {
    if (role.admin || role.marketer) out.push({ to: "approved", label: "⏸ Hozir to'xtatish", tone: "ok", action: "to'xtatishni tasdiqladi" });
    if (role.admin) out.push({ to: "kept", label: "▶ Davom etsin", tone: "neutral", action: "davom ettirdi" });
  } else if (stage === "review") {
    if (role.admin) out.push({ to: "approved", label: "✓ Tasdiqlash", tone: "ok", action: "tasdiqladi" });
    else if (role.marketer) out.push({ to: "approve", label: "✓ Adminga o'tkazish", tone: "ok", action: "ko'rib chiqdi" });
    if (role.admin || role.marketer) out.push({ to: "rejected", label: "Rad etish", tone: "no", action: "rad etdi" });
  } else if (stage === "approve" && role.admin) {
    out.push({ to: "approved", label: "✓ Tasdiqlash", tone: "ok", action: "tasdiqladi" });
    out.push({ to: "rejected", label: "Rad etish", tone: "no", action: "rad etdi" });
  }
  return out;
}

// How a lead price compares with the account average.
export function cplTone(cpl: number | null | undefined, avg: number | null | undefined, multiplier = 3): "good" | "ok" | "bad" | "none" {
  if (!cpl || !avg) return "none";
  if (cpl <= avg) return "good";
  if (cpl <= avg * multiplier) return "ok";
  return "bad";
}

export const formatSom = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString("ru-RU").replace(/[\s ]/g, " ")}`;

// Ad money is shown in dollars — the ad account's own currency (2026-12-15,
// the owner: «reklama accountdagi pul ma'lumotlari dollarda tursin»).
// «$1 234.56». Sums of the ERP (sales, profit) stay in so'm.
export function formatUsd(n: number | null | undefined): string {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const [i, d] = Math.abs(v).toFixed(2).split(".");
  return `${v < 0 ? "−" : ""}$${Number(i).toLocaleString("ru-RU").replace(/\s/g, " ")}.${d}`;
}
// A so'm figure the server stored (dollars × the day's rate) back in dollars.
export const somToUsd = (som: number | null | undefined, rate: number | null | undefined) => (Number(rate) > 0 ? (Number(som) || 0) / Number(rate) : 0);
export const usdOfSom = (som: number | null | undefined, rate: number | null | undefined) => formatUsd(somToUsd(som, rate));

// The limits in dollars: the dollar fields when set, else the so'm ones ÷ rate.
export function limitsUsd(s: AdsSettings, rate: number): { daily: number; monthly: number } {
  const r = rate > 0 ? rate : s.rate || ADS_DEFAULTS.rate;
  return {
    daily: Number(s.daily_limit_usd) > 0 ? Number(s.daily_limit_usd) : Math.round((s.daily_limit / r) * 100) / 100,
    monthly: Number(s.monthly_limit_usd) > 0 ? Number(s.monthly_limit_usd) : Math.round((s.monthly_limit / r) * 100) / 100,
  };
}
