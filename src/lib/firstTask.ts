// A new lead's first task, counted fairly — the same rule as
// meta-webhook/firstTask.js (2026-12-11, the owner: «hammasini adolatli
// qil»): a task someone takes gets «now + 1 hour» (was 15 min until
// 2026-12-22) inside working hours (09:00–19:00, not Sunday, not a holiday)
// when its time is earlier, so it isn't late the moment it is taken.
import type { LeadTask } from "./types";

const TZ = 5 * 3600e3;
const WORK_START = "09:00";
const WORK_END = "19:00";
export const TAKE_MIN = 15;
export const CLAIM_MIN = 60;

const dayOf = (ms: number) => new Date(ms + TZ).toISOString().slice(0, 10);
const hmOf = (ms: number) => new Date(ms + TZ).toISOString().slice(11, 16);
const atOf = (day: string, hm: string) => Date.parse(`${day}T${hm}:00+05:00`);
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
const isWorkDay = (day: string, holidays?: Set<string>) => new Date(`${day}T12:00:00Z`).getUTCDay() !== 0 && !holidays?.has(day);
export const inWork = (ms: number, holidays?: Set<string>) => isWorkDay(dayOf(ms), holidays) && hmOf(ms) >= WORK_START && hmOf(ms) < WORK_END;
const dueAt = (t: Pick<LeadTask, "due_date" | "due_time">) => Date.parse(`${t.due_date}T${/^\d{2}:\d{2}$/.test(t.due_time || "") ? t.due_time : "23:59"}:00+05:00`);

export function workStart(ms: number, holidays?: Set<string>): number {
  if (inWork(ms, holidays)) return ms;
  let day = dayOf(ms);
  if (isWorkDay(day, holidays) && hmOf(ms) < WORK_START) return atOf(day, WORK_START);
  for (let i = 0; i < 30; i++) {
    day = nextDay(day);
    if (isWorkDay(day, holidays)) return atOf(day, WORK_START);
  }
  return ms;
}

export function workDue(minutes: number, now = Date.now(), holidays?: Set<string>, morning = TAKE_MIN): { due_date: string; due_time: string; at: number } {
  let t = workStart(now, holidays) + minutes * 60e3;
  if (!inWork(t, holidays)) t = workStart(t, holidays) + Math.min(minutes, morning) * 60e3;
  return { due_date: dayOf(t), due_time: hmOf(t), at: t };
}

export function takePatch(task: Pick<LeadTask, "status" | "due_date" | "due_time">, now = Date.now(), holidays?: Set<string>): Record<string, unknown> {
  if (!task || task.status !== "open" || !task.due_date) return {};
  const target = workDue(CLAIM_MIN, now, holidays, CLAIM_MIN);
  if (dueAt(task) >= target.at) return {};
  return { due_date: target.due_date, due_time: target.due_time, missed: null, missed_at: null, reminded: {}, late_alerted: null, late_kind: null, retimed_at: new Date(now).toISOString() };
}
