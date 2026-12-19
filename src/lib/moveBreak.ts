// «Harakat vaqti» (owner 2026-12-19: «uzoq o'tirish chekishdan ham zarar —
// ish boshlangandan 1 soat o'tib, masalan 9:55 da ekran 5 daqiqaga
// bloklansin, «Muhammadiyor, harakatlanish vaqti» deb»). Every working hour
// at :55 the ERP is covered for 5 minutes for the people the owner ticks.
// Settings: crm_settings/main.move_break. All times are Tashkent (UTC+5).

export type MoveBreakSettings = {
  enabled: boolean;
  minute: number; // minute of the hour the break starts (55)
  duration: number; // minutes (5)
  emails: string[]; // who gets it
};

export const MOVE_DEFAULTS: MoveBreakSettings = { enabled: false, minute: 55, duration: 5, emails: [] };

export function moveSettings(raw: Partial<MoveBreakSettings> | null | undefined): MoveBreakSettings {
  const r = raw || {};
  const minute = Number(r.minute);
  const duration = Number(r.duration);
  return {
    enabled: r.enabled === true,
    minute: Number.isInteger(minute) && minute >= 0 && minute < 60 ? minute : MOVE_DEFAULTS.minute,
    duration: Number.isFinite(duration) && duration >= 1 && duration <= 30 ? Math.round(duration) : MOVE_DEFAULTS.duration,
    emails: Array.isArray(r.emails) ? r.emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [],
  };
}

export type DaySchedule = {
  workStart: string; // "09:00"
  workEnd: string; // "19:00"
  breakStart?: string; // lunch
  breakEnd?: string;
  offDays: number[]; // 0 = Sunday
};

const TZ_MS = 5 * 3600 * 1000;
const hm = (s: string | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(s || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// The day's break starts (minutes of the day). A break comes at least 50
// minutes after work starts, is followed by at least an hour of work, and
// never touches lunch. 09:00–19:00, lunch 12–13 → 9:55, 10:55, 11:55,
// 13:55 … 17:55.
export function breakSlots(s: MoveBreakSettings, sch: DaySchedule): number[] {
  const start = hm(sch.workStart, 9 * 60);
  const end = hm(sch.workEnd, 19 * 60);
  const ls = sch.breakStart ? hm(sch.breakStart, -1) : -1;
  const le = sch.breakEnd ? hm(sch.breakEnd, -1) : -1;
  const out: number[] = [];
  for (let h = 0; h < 24; h++) {
    const a = h * 60 + s.minute;
    const b = a + s.duration;
    if (a < start + 50 || b + 60 > end) continue;
    if (ls >= 0 && le > ls && a < le && b > ls) continue;
    out.push(a);
  }
  return out;
}

export type MoveState = {
  phase: "off" | "warn" | "break";
  secondsLeft: number; // break: until it ends; warn: until it starts
  ends: string; // "10:00"
  next: string | null; // the next break today, "10:55"
};

const OFF: MoveState = { phase: "off", secondsLeft: 0, ends: "", next: null };

export function moveState(
  nowMs: number,
  s: MoveBreakSettings,
  sch: DaySchedule | null,
  holidays: Set<string>,
  email: string,
): MoveState {
  if (!s.enabled || !sch || !s.emails.includes(String(email || "").toLowerCase())) return OFF;
  const local = new Date(nowMs + TZ_MS);
  const day = local.toISOString().slice(0, 10);
  if (holidays.has(day) || sch.offDays.includes(local.getUTCDay())) return OFF;
  const sec = local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds();
  const slots = breakSlots(s, sch);
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i] * 60;
    const b = a + s.duration * 60;
    const next = slots[i + 1] !== undefined ? hhmm(slots[i + 1]) : null;
    if (sec >= a && sec < b) return { phase: "break", secondsLeft: b - sec, ends: hhmm(slots[i] + s.duration), next };
    if (sec >= a - 60 && sec < a) return { phase: "warn", secondsLeft: a - sec, ends: hhmm(slots[i] + s.duration), next: hhmm(slots[i]) };
  }
  return OFF;
}

export const clockText = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

export const firstName = (full: string | null | undefined, email = "") =>
  String(full || "").trim().split(/\s+/)[0] || email.split("@")[0] || "";

export const MOVE_TIPS = [
  "🚶 O'rningizdan turib yuring",
  "🙆 Yelka va bo'yinni aylantiring",
  "👀 20 soniya uzoqqa qarang",
  "💧 Bir stakan suv iching",
];
