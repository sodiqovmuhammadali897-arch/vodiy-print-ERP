// A new lead's first task, counted fairly (2026-12-11, the owner: «yangi lid
// tushdi, manager qabul qildi, nega kechikdi deb bot hisoblayapti … hammasini
// adolatli qil»). December, real: 97 of 107 first tasks were «late» — 61 of
// the leads came between 19:00 and 09:00, and a task taken with «Qabul
// qildim» kept its old time (lead time + 15 min), so it was late at once.
//   • workDue — a task's time inside working hours (09:00–19:00, not Sunday,
//     not a holiday): a lead at night gets its call at 09:15 the next work day.
//   • takePatch — a task someone takes (claim, a call) gets «now + 1 hour»
//     (in working hours) when its time is earlier; it isn't late for them.
//     2026-12-22 (owner: «qabul qilsa vazifalar foizi tushib ketyapti»): 15
//     minutes was too tight — LID-1850 taken 14:49, done 15:05 = «late»;
//     two leads taken in the same minute could not both be called in time.
//   • the watcher — a new lead nobody took for 30 working minutes → the
//     admins once, with «Sotuv guruhiga qayta eslatish». Counts in no KPI.
// The same rule for the app: src/lib/firstTask.ts.
const TZ = 5 * 3600e3;
const WORK_START = "09:00";
const WORK_END = "19:00";
const TAKE_MIN = 15;
const CLAIM_MIN = 60; // time a taken task gets
const FIRST_NOTE = "Yangi lid — qo'ng'iroq qiling";
const WAIT_MIN = 30;
const SITE = process.env.SITE_URL || "https://printvodiy.uz";

const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
const hmOf = (ms) => new Date(ms + TZ).toISOString().slice(11, 16);
const atOf = (day, hm) => Date.parse(`${day}T${hm}:00+05:00`);
const nextDay = (day) => new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
const isWorkDay = (day, holidays) => new Date(`${day}T12:00:00Z`).getUTCDay() !== 0 && !(holidays && holidays.has(day));
const inWork = (ms, holidays) => isWorkDay(dayOf(ms), holidays) && hmOf(ms) >= WORK_START && hmOf(ms) < WORK_END;
const dueAt = (t) => Date.parse(`${t.due_date}T${/^\d{2}:\d{2}$/.test(t.due_time || "") ? t.due_time : "23:59"}:00+05:00`);

// The first working moment at or after `ms`.
function workStart(ms, holidays) {
  if (inWork(ms, holidays)) return ms;
  let day = dayOf(ms);
  if (isWorkDay(day, holidays) && hmOf(ms) < WORK_START) return atOf(day, WORK_START);
  for (let i = 0; i < 30; i++) {
    day = nextDay(day);
    if (isWorkDay(day, holidays)) return atOf(day, WORK_START);
  }
  return ms;
}

// «In `minutes`», kept inside working hours.
// `morning` = minutes into the next work day when it doesn't fit today.
function workDue(minutes, now = Date.now(), holidays = null, morning = TAKE_MIN) {
  let t = workStart(now, holidays) + minutes * 60e3;
  if (!inWork(t, holidays)) t = workStart(t, holidays) + Math.min(minutes, morning) * 60e3;
  return { due_date: dayOf(t), due_time: hmOf(t), at: t };
}

// A task someone takes now: an earlier time moves to «now + 1 hour».
function takePatch(task, now = Date.now(), holidays = null) {
  if (!task || task.status !== "open" || !task.due_date) return {};
  const target = workDue(CLAIM_MIN, now, holidays, CLAIM_MIN);
  if (dueAt(task) >= target.at) return {};
  return { due_date: target.due_date, due_time: target.due_time, missed: null, missed_at: null, reminded: {}, late_alerted: null, late_kind: null, retimed_at: new Date(now).toISOString() };
}

let holidayCache = { at: 0, set: new Set() };
async function loadHolidays(db) {
  if (Date.now() - holidayCache.at < 10 * 60e3) return holidayCache.set;
  try {
    const snap = await db.collection("holidays").get();
    holidayCache = { at: Date.now(), set: new Set(snap.docs.map((d) => String(d.data().date || "")).filter(Boolean)) };
  } catch {
    holidayCache.at = Date.now();
  }
  return holidayCache.set;
}

// 2026-12-22 (owner): a manager's outgoing call to the lead counts as the
// first call even when the customer doesn't answer — the lead's open first
// task held by the caller is done. Pure: the tasks to close.
function firstTasksDoneByCall(tasks, staffEmail) {
  const me = String(staffEmail || "").trim().toLowerCase();
  if (!me) return [];
  return (tasks || []).filter((t) => t.status === "open" && !t.cancelled && t.note === FIRST_NOTE && String(t.assigned_to_email || "").trim().toLowerCase() === me);
}

// Leads to tell the admins about: new, nobody's, waited 30 working minutes.
function unclaimedDue(leads, now, holidays, since) {
  return leads.filter((l) => {
    if (l.status !== "new" || l.assigned_to_email || l.unclaimed_alerted) return false;
    const created = Date.parse(l.created_at || "");
    if (!Number.isFinite(created) || (since && l.created_at < since)) return false;
    return now - workStart(created, holidays) >= WAIT_MIN * 60e3;
  });
}

const unclaimedText = (l) =>
  [`⏳ Lid ${WAIT_MIN} daqiqadan beri qabul qilinmadi`, [l.lead_number, l.source, l.created_at ? `${hmOf(Date.parse(l.created_at))} da keldi` : ""].filter(Boolean).join(" · "), "Hech kim «Qabul qildim» bosmagan", `🔗 ${SITE}/leads/${l.id}`].join("\n");

const on = () => String(process.env.UNCLAIMED_ALERTS || "").toLowerCase() !== "off";

const create = (db, { telegram = null } = {}) => {
  let busy = false;
  const tick = async (now = Date.now()) => {
    if (busy || !on() || !telegram) return;
    busy = true;
    try {
      const holidays = await loadHolidays(db);
      if (!inWork(now, holidays)) return;
      // Only leads from the first run on — no burst of old ones.
      const metaRef = db.collection("crm_meta").doc("unclaimed");
      const meta = (await metaRef.get()).data() || {};
      if (!meta.since) {
        await metaRef.set({ since: new Date(now).toISOString() }, { merge: true });
        return;
      }
      const leads = (await db.collection("leads").where("status", "==", "new").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const due = unclaimedDue(leads, now, holidays, meta.since);
      if (!due.length) return;
      const staff = (await db.collection("staff").get()).docs.map((d) => d.data());
      const admins = staff.filter((s) => s.role === "admin" && !s.report_manager_id && s.telegram_chat_id && s.active !== false && s.is_active !== false);
      for (const l of due) {
        await db.collection("leads").doc(l.id).update({ unclaimed_alerted: new Date(now).toISOString() });
        for (const a of admins)
          await telegram("sendMessage", {
            chat_id: Number(a.telegram_chat_id),
            text: unclaimedText(l),
            link_preview_options: { is_disabled: true },
            reply_markup: { inline_keyboard: [[{ text: "🔔 Sotuv guruhiga qayta eslatish", callback_data: `uc:${l.id}` }]] },
          }).catch(() => null);
      }
      console.log(`[firstTask] ${due.length} unclaimed lead(s) → admins`);
    } finally {
      busy = false;
    }
  };
  let timer = null;
  const start = () => {
    if (timer) return;
    timer = setInterval(() => tick().catch((e) => console.error("Unclaimed watch failed:", e.message)), 60e3);
  };
  return { tick, start };
};

module.exports = { create, workDue, workStart, inWork, takePatch, firstTasksDoneByCall, loadHolidays, unclaimedDue, unclaimedText, TAKE_MIN, CLAIM_MIN, FIRST_NOTE, WAIT_MIN };
