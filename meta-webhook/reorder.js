// «Qayta buyurtma» (2026-12-24, the owner; mockup approved «boshla»): each
// customer's own buying rhythm from the order history → when they are due
// again. Used twice: the old-customer bot (recall.js) gives due customers
// first, and the page Sotuv bo'limi → «Qayta buyurtma» reads the list this
// writes to reorder_lists/{seller email} and reorder_lists/all. No AI.
//
//   • a purchase = order days less than 7 days apart taken as one;
//   • 2+ purchases → the median gap between them (14–365 days), else the
//     default (45, Sozlamalar);
//   • due = last purchase + gap; the bot takes them from 5 days before until
//     90 days after; the page shows 14 days before until 180 after;
//   • not listed: an open order (not delivered yet), «Endi olmaydi» and a
//     closed number, «Kerak emas» for 90 days.
const TZ = 5 * 3600e3;
const DAY = 86400e3;
const DEFAULT_GAP = 45;
const BOT_BEFORE = 5;
const BOT_AFTER = 90;
const LIST_BEFORE = 14;
const LIST_AFTER = 180;
const NEVER = new Set(["never", "closed"]);

const dayMs = (day) => Date.parse(`${day}T00:00:00Z`);
const addDays = (day, n) => new Date(dayMs(day) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / DAY);
const todayOf = (now) => new Date(now + TZ).toISOString().slice(0, 10);

// Order days → purchase days (a second order within a week is the same buy).
function purchases(days) {
  const out = [];
  for (const d of [...new Set(days)].sort()) if (!out.length || daysBetween(out[out.length - 1], d) >= 7) out.push(d);
  return out;
}

function rhythm(days, def = DEFAULT_GAP) {
  const p = purchases(days);
  const gaps = p.slice(1).map((d, i) => daysBetween(p[i], d)).sort((a, b) => a - b);
  if (!gaps.length) return { gap: def, own: false, count: p.length };
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2);
  return { gap: Math.min(365, Math.max(14, median)), own: true, count: p.length };
}

// `s` = recall.js customerStats entry (it keeps s.days). late < 0: days left.
function reorderInfo(s, today, def = DEFAULT_GAP) {
  const r = rhythm(s.days || [s.last], def);
  const due = addDays(s.last, r.gap);
  return { ...r, due, elapsed: daysBetween(s.last, today), late: daysBetween(due, today) };
}

const forBot = (info) => info.late >= -BOT_BEFORE && info.late <= BOT_AFTER;

// The line names without size lists in brackets: «Futbolka (RANGLI) M-L» → «Futbolka».
const productName = (s) => String(s || "").split("(")[0].trim();

function lastBought(s) {
  const lines = s.lastLines || [];
  if (!lines.length) return { product: "", qty: 0 };
  const top = [...lines].sort((a, b) => Number(b.total || 0) - Number(a.total || 0))[0];
  const name = productName(top.product_name);
  const qty = lines.filter((l) => productName(l.product_name) === name).reduce((t, l) => t + Number(l.quantity || 0), 0);
  return { product: name, qty };
}

const latestCalls = (calls) => {
  const latest = new Map();
  for (const c of calls) {
    if (c.status === "carried") continue;
    const cur = latest.get(c.customer_id);
    if (!cur || c.day > cur.day || (c.day === cur.day && String(c.sent_at || "") > String(cur.sent_at || ""))) latest.set(c.customer_id, c);
  }
  return latest;
};

// The row's state, or null when it is not to be shown.
function rowState(info, call, today) {
  if (call) {
    if (call.result === "no") {
      if (NEVER.has(call.reason)) return null;
      if (daysBetween(call.day, today) < 90) return null;
    }
    if (call.status === "sent" && call.day === today) return { kind: "sent" };
    if ((call.result === "later" || call.result === "noanswer") && call.next_day && call.next_day > today) return { kind: call.result, until: call.next_day };
    if (call.result === "order" && daysBetween(call.day, today) < 30) return { kind: "order", until: call.day };
  }
  if (info.late > LIST_AFTER || info.late < -LIST_BEFORE) return null;
  if (info.late > 14) return { kind: "late" };
  return info.late >= -BOT_BEFORE ? { kind: "due" } : { kind: "soon" };
}

// Every row of the page. `sellers`: [{email, name}] (name = Managerlar record).
function buildRows({ customers, stats, calls, sellers, today, def = DEFAULT_GAP }) {
  const byName = new Map(sellers.map((m) => [String(m.name || "").trim().toLowerCase(), m]));
  const byEmail = new Map(sellers.map((m) => [m.email, m]));
  const latest = latestCalls(calls);
  const rows = [];
  for (const c of customers) {
    const s = stats.get(c.id);
    if (!s || s.open || !(c.phone || c.extra_phone)) continue;
    const info = reorderInfo(s, today, def);
    const call = latest.get(c.id);
    const state = rowState(info, call, today);
    if (!state) continue;
    const seller = byName.get(String(s.manager_name || "").trim().toLowerCase()) || byEmail.get(String((call && call.staff_email) || "").toLowerCase()) || null;
    const bought = lastBought(s);
    rows.push({
      id: c.id,
      name: c.company || [c.first_name, c.last_name].filter(Boolean).join(" ") || "Mijoz",
      phone: c.phone || c.extra_phone,
      product: bought.product,
      qty: bought.qty,
      sum: Math.round(s.lastTotal || 0),
      last: s.last,
      gap: info.gap,
      own: info.own,
      elapsed: info.elapsed,
      late: info.late,
      due: info.due,
      state: state.kind,
      until: state.until || null,
      seller_email: seller ? seller.email : "",
      seller: seller ? seller.name : "",
    });
  }
  const rank = { sent: 0, due: 1, soon: 2, later: 3, noanswer: 3, order: 3, late: 4 };
  rows.sort((a, b) => rank[a.state] - rank[b.state] || (a.state === "soon" ? b.late - a.late : Math.abs(a.late) - Math.abs(b.late)) || b.sum - a.sum);
  return rows;
}

// This month's repeat buys: customers whose purchase this month was not
// their first, with what they ordered this month.
function returnedThisMonth(orders, today) {
  const month = today.slice(0, 7);
  const by = new Map();
  for (const o of orders) {
    if (!o.customer_id || o.is_draft || o.status === "cancelled") continue;
    const day = String(o.order_date || o.created_at || "").slice(0, 10);
    if (!day) continue;
    if (!by.has(o.customer_id)) by.set(o.customer_id, []);
    by.get(o.customer_id).push({ day, total: Number(o.total_amount || 0), manager: String(o.manager_name || "").trim().toLowerCase() });
  }
  const out = [];
  for (const list of by.values()) {
    const p = purchases(list.map((x) => x.day));
    const again = p.filter((d, i) => i > 0 && d.startsWith(month));
    if (!again.length) continue;
    const mine = list.filter((x) => x.day >= again[0] && x.day.startsWith(month));
    out.push({ sum: mine.reduce((t, x) => t + x.total, 0), manager: mine[mine.length - 1].manager });
  }
  return out;
}

const totals = (list) => ({ n: list.length, sum: Math.round(list.reduce((t, x) => t + x.sum, 0)) });

// Writes the page's lists. `load` = recall.js load (customers, stats, calls);
// every hour in the day and a little after a mark in the bot.
const create = (db, { load, gapDays }) => {
  const refresh = async (now = Date.now()) => {
    const today = todayOf(now);
    const [data, def, staffSnap, managersSnap] = await Promise.all([load(today), gapDays(), db.collection("staff").get(), db.collection("managers").get()]);
    const names = new Map(managersSnap.docs.map((d) => [d.id, d.data().name || ""]));
    const sellers = staffSnap.docs
      .map((d) => ({ email: String(d.id).toLowerCase(), ...d.data() }))
      .filter((s) => s.report_manager_id && s.active !== false && s.is_active !== false && names.get(s.report_manager_id))
      .map((s) => ({ email: s.email, name: names.get(s.report_manager_id) }));
    const rows = buildRows({ ...data, sellers, today, def });
    const returned = returnedThisMonth(data.orders, today);
    const updated_at = new Date(now).toISOString();
    const col = db.collection("reorder_lists");
    await col.doc("all").set({ updated_at, today, default_gap: def, rows: rows.slice(0, 600), returned: totals(returned) });
    for (const m of sellers) {
      const key = m.name.trim().toLowerCase();
      await col.doc(m.email).set({ updated_at, today, default_gap: def, rows: rows.filter((r) => r.seller_email === m.email).slice(0, 400), returned: totals(returned.filter((x) => x.manager === key)) });
    }
    return rows.length;
  };

  let pending = null;
  const soon = (ms = 120e3) => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      refresh().catch((e) => console.error("Reorder list failed:", e.message));
    }, ms);
  };
  const start = () => {
    const tick = () => {
      const h = new Date(Date.now() + TZ).getUTCHours();
      if (h >= 8 && h < 20) refresh().catch((e) => console.error("Reorder list failed:", e.message));
    };
    soon(60e3);
    setInterval(tick, 60 * 60e3);
  };

  return { refresh, soon, start };
};

module.exports = { DEFAULT_GAP, purchases, rhythm, reorderInfo, forBot, lastBought, rowState, buildRows, returnedThisMonth, create };
