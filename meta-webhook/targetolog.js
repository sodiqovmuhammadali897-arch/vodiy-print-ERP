// Targetolog agent — Facebook/Instagram ads through the Meta Marketing API.
//
// Every 15 minutes it reads the ad account: campaigns, ad sets (budgets)
// and daily results (leads + Direct conversations) for the last weeks, and
// writes them to Firestore for the Reklama page (ads_campaigns/*,
// ads_state/summary). Money is shown in so'm: the account currency times
// the rate in ads_settings/default.
//
// READ ONLY by default (the owner, 2026-11-13: «budjetni o'zgartirishga
// tegmasin»): no proposals, no warnings, no pausing, nothing executed —
// only the 10:00 report with spend, leads, lead price and each ad (video)'s
// leads. ADS_CHANGES=on brings back everything below.
//
// It never spends on its own. A change goes through ads_proposals:
//   budget / resume: review (marketolog) → approve (admin) → executed;
//   a campaign whose lead price is over N× the account average (or that
//   spends without results): a warning to both, and if nobody says
//   "Davom etsin" within the grace time it is paused — stopping only ever
//   lowers spend.
// Budget changes are refused when they would break the daily or monthly
// limit. Each step is logged in ads_log and posted to the 🎯 Reklama topic.
const { telegram: tgDefault } = require("./telegram");
const { emitEvent, clip } = require("./shared");

const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;
// Today's spend every 2 minutes (the owner, 2026-11-24: «har bir
// yangilanish har 2 minutda bo'lsin»); campaigns, older days and
// placements every 30. Meta's development tier allows ~100 insight calls
// an hour: a fast tick is 2 calls, a full one 6; when Meta says usage is
// high (headers) the fast ticks wait.
const FAST_MS = Math.max(1, Number(process.env.ADS_FAST_MIN || 2)) * 60 * 1000;
const HEAVY_MS = Math.max(5, Number(process.env.ADS_HEAVY_MIN || 30)) * 60 * 1000;
const SP = require("./adsSpend");
// Phase 2 (age/gender, region, hour, device, video) — heavier, hourly.
// Phase 3 (lead → order → money): reads all orders and customers, so every 2 h.
const ATTR_MS = Math.max(15, Number(process.env.ADS_ATTR_MIN || 120)) * 60 * 1000;
const AT = require("./adsAttr");
const SG = require("./adsSignals");
const AUD_MS = Math.max(15, Number(process.env.ADS_AUDIENCE_MIN || 60)) * 60 * 1000;
const DEFAULTS = { daily_limit: 200000, monthly_limit: 6000000, stop_multiplier: 3, grace_minutes: 120, rate: 12800, report_hour: 10 };
const CHANGES_ON = process.env.ADS_CHANGES === "on";
// Currencies Meta keeps without cents (budgets come in whole units).
const NO_CENTS = new Set(["JPY", "KRW", "CLP", "COP", "CRC", "HUF", "ISK", "IDR", "PYG", "TWD", "VND"]);
const LEAD_ACTIONS = ["lead", "onsite_conversion.lead_grouped", "leadgen_grouped", "onsite_conversion.messaging_conversation_started_7d"];
// Meta reports one form lead under several names at once («lead»,
// «leadgen_grouped», «onsite_conversion.lead_grouped») — the largest is the
// count, never their sum. Started chats are counted on top.
const LEAD_TYPES = ["lead", "onsite_conversion.lead_grouped", "leadgen_grouped"];
const CHAT_TYPE = "onsite_conversion.messaging_conversation_started_7d";
function resultsOf(actions) {
  const v = (t) => (actions || []).filter((a) => a.action_type === t).reduce((s, a) => s + Number(a.value || 0), 0);
  const leads = Math.max(0, ...LEAD_TYPES.map(v));
  const chats = v(CHAT_TYPE);
  return { leads, chats, results: leads + chats };
}

// Per video: spend in so'm and dollars, leads, lead price; best first. The
// same video often runs as several ads (one per ad set) — one row per name.
function adStats(rows, rate, videoIds = new Set()) {
  const by = new Map();
  for (const r of rows || []) {
    const key = String(r.ad_name || r.ad_id).trim().toLowerCase();
    const a = by.get(key) || { id: r.ad_id, name: String(r.ad_name || r.ad_id).trim(), spend: 0, usd: 0, leads: 0, chats: 0, video: false };
    if (videoIds.has(String(r.ad_id))) a.video = true;
    const res = resultsOf(r.actions);
    const rt = typeof rate === "function" ? rate(String(r.date_start || "").slice(0, 10)) : rate;
    a.usd += Number(r.spend || 0);
    a.spend += Number(r.spend || 0) * rt;
    a.leads += res.leads;
    a.chats += res.chats;
    by.set(key, a);
  }
  return [...by.values()]
    .filter((a) => a.spend > 0 || a.leads)
    .map((a) => ({ ...a, spend: Math.round(a.spend), usd: Math.round(a.usd * 100) / 100, cpl: a.leads ? Math.round(a.spend / a.leads) : null }))
    .sort((x, y) => y.leads - x.leads || x.spend - y.spend);
}
const OPEN_STAGES = ["warning", "review", "approve", "approved", "executing"];

const tashkent = (ms = Date.now()) => new Date(ms + TZ_OFFSET_MS);
const dayOf = (ms = Date.now()) => tashkent(ms).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// so'm text — only for ERP money (sales) and the rate now (2026-12-15);
// ad money is in dollars: M.moneyText(soms, rate) / M.usdText(dollars).
const M = require("./adsMoney");
const som = M.somText;

// Stats over a set of days: spend in so'm, results, lead price.
const sumDays = (days, from, to) => {
  let spend = 0;
  let results = 0;
  for (const [d, v] of Object.entries(days)) {
    if (d >= from && d <= to) {
      spend += v.spend;
      results += v.results;
    }
  }
  return { spend: Math.round(spend), results, cpl: results ? Math.round(spend / results) : null };
};

const create = (db, { route, token = process.env.META_ADS_TOKEN, account = process.env.META_AD_ACCOUNT_ID, graphVersion = process.env.META_GRAPH_VERSION || "v19.0", fetchImpl = fetch, telegram = tgDefault, log = console } = {}) => {
  const act = String(account || "").replace(/^act_/, "");
  const enabled = Boolean(token && act);
  let timer = null;
  let expiryTimer = null;
  let running = false;
  let unwatch = null;
  let last = null; // the latest sync, for guards and the report
  let usage = 0; // Meta's latest usage share, 0–100
  let lastHeavy = 0;
  let lastAud = 0;
  let audFullDay = "";
  let lastAttr = 0;
  let failures = 0; // syncs in a row that failed // the day the 30-day audience backfill last ran

  // ── Graph API ──────────────────────────────────────────────────────
  const graph = async (path, params = {}, method = "GET") => {
    const url = new URL(`https://graph.facebook.com/${graphVersion}/${path}`);
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, access_token: token })) {
      const val = typeof v === "object" ? JSON.stringify(v) : String(v);
      if (method === "GET") url.searchParams.set(k, val);
      else body.set(k, val);
    }
    const res = await fetchImpl(url.toString(), { method, ...(method === "GET" ? {} : { body }), signal: AbortSignal.timeout(30000) });
    usage = SP.usagePct(res.headers);
    const data = await res.json().catch(() => ({}));
    if (data.error) throw new Error(`Meta: ${data.error.error_user_msg || data.error.message || "xato"}`);
    return data;
  };
  const graphAll = async (path, params) => {
    const out = [];
    let data = await graph(path, { limit: 200, ...params });
    for (let i = 0; i < 50; i++) {
      out.push(...(data.data || []));
      const next = data.paging && data.paging.next;
      if (!next) break;
      const res = await fetchImpl(next, { signal: AbortSignal.timeout(30000) });
      data = await res.json();
      if (data.error) throw new Error(`Meta: ${data.error.message}`);
    }
    return out;
  };

  const settings = async () => {
    const s = await db.collection("ads_settings").doc("default").get();
    return { ...DEFAULTS, ...(s.exists ? s.data() : {}) };
  };

  // ── people ─────────────────────────────────────────────────────────
  const staffAll = async () => (await db.collection("staff").get()).docs.map((d) => ({ email: d.id, ...d.data() }));
  const isAdmin = (s) => s && s.role === "admin";
  const isMarketer = (s) => s && !isAdmin(s) && Boolean(s.permissions && s.permissions.ads && s.permissions.ads.edit);
  const nameOf = (s) => (s && (s.full_name || s.email)) || "?";
  const byTelegram = async (id) => (await staffAll()).find((s) => String(s.telegram_chat_id || "") === String(id)) || null;

  const post = async (text) => {
    try {
      await telegram("sendMessage", { ...(await route("ads")), text, link_preview_options: { is_disabled: true } });
    } catch (err) {
      log.error("Targetolog post failed", err.message);
    }
  };
  const addLog = (text, by = "agent") => db.collection("ads_log").add({ text, by, at: new Date().toISOString() });

  // ── dollar rate: the Central Bank's, per day (ads_fx/{day}) ─────────
  const fxCache = new Map();
  const ratesFor = async (days, fallback) => {
    const out = {};
    const need = days.filter((d) => !fxCache.has(d));
    if (need.length) {
      const snaps = await Promise.all(need.map((d) => db.collection("ads_fx").doc(d).get()));
      snaps.forEach((sn, i) => sn.exists && Number(sn.data().rate) > 0 && fxCache.set(need[i], Number(sn.data().rate)));
    }
    for (const d of days) {
      if (!fxCache.has(d) && d <= dayOf()) {
        try {
          const r = await SP.cbuRate(d, fetchImpl);
          fxCache.set(d, r.rate);
          await db.collection("ads_fx").doc(d).set({ day: d, rate: r.rate, cbu_date: r.date, source: "cbu.uz", at: new Date().toISOString() });
        } catch (err) {
          log.error("CBU rate failed", d, err.message);
        }
      }
      out[d] = fxCache.get(d) || [...fxCache.entries()].filter(([k]) => k < d).sort().map(([, v]) => v).pop() || fallback;
    }
    return out;
  };

  // ERP leads from Facebook/Instagram ads, by Tashkent day and ad id.
  const erpByDayAd = async (since) => {
    const snap = await db.collection("leads").where("created_at", ">=", `${addDays(since, -1)}T19:00:00`).get();
    const out = {};
    for (const d of snap.docs) {
      const l = d.data();
      if (!["Facebook Lead Ads", "Instagram Target"].includes(l.source)) continue;
      const day = dayOf(Date.parse(l.created_at));
      const ad = String(l.ad_id || "_");
      out[day] = out[day] || {};
      out[day][ad] = (out[day][ad] || 0) + 1;
    }
    return out;
  };

  const AD_FIELDS = "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,inline_link_clicks,actions";

  // ── phase 3: which ad brought which orders and money ────────────────
  const attribution = async () => {
    const all = async (name) => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    const leadSnap = await db.collection("leads").where("source", "in", [...AT.AD_SOURCES]).get();
    const leads = leadSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const [customers, orders, payments, costs] = await Promise.all([all("customers"), all("orders"), all("order_payments").catch(() => []), all("order_costs").catch(() => [])]);
    const rows = AT.attribute({ leads, customers, orders, payments, costs, today: dayOf() });
    const batch = db.batch();
    for (const [month, list] of AT.byMonth(rows)) batch.set(db.collection("ads_attr").doc(month), { month, rows: list, window_days: 60, updated_at: new Date().toISOString() });
    await batch.commit();
    lastAttr = Date.now();
    return rows.length;
  };

  // ── phase 4: the agent's watch (alerts only) ────────────────────────
  const sendable = (hour) => hour >= 8 && hour < 22;
  const fire = async (list) => {
    const now = Date.now();
    const fresh = [];
    for (const sg of list) {
      const ref = db.collection("ads_signals").doc(sg.key.replace(/\//g, "_"));
      const prev = (await ref.get()).data();
      const cool = (SG.COOLDOWN_H[sg.kind] || 24) * 3600e3;
      if (prev && prev.sent_at && now - Date.parse(prev.sent_at) < cool) continue;
      fresh.push({ sg, ref });
    }
    if (!fresh.length || !sendable(tashkent().getUTCHours())) return 0;
    await post(SG.signalsText(fresh.map((f) => f.sg)).slice(0, 4000));
    for (const f of fresh) await f.ref.set({ ...f.sg, sent_at: new Date().toISOString() });
    await addLog(`Agent kuzatuvi: ${fresh.length} ta ogohlantirish`).catch(() => undefined);
    return fresh.length;
  };
  const runSignals = async (s) => {
    const today = s.today;
    const daySnap = await db.collection("ads_days").where("day", ">=", addDays(today, -29)).get();
    const days = daySnap.docs.map((d) => d.data()).filter((d) => d.day <= today);
    const months = [addDays(today, -60).slice(0, 7), today.slice(0, 7)];
    const attr = [];
    for (const m of [...new Set(months)]) {
      const a = (await db.collection("ads_attr").doc(m).get()).data();
      if (a && a.rows) attr.push(...a.rows);
    }
    const reach = (await db.collection("ads_state").doc("reach").get()).data() || null;
    const list = SG.signals({ days, attr, reach, adsStatus: s.adsStatus || [], today, rate: s.rate || (last && last.rate) || 0 });
    await db.collection("ads_state").doc("signals").set({ items: list, at: new Date().toISOString() });
    return fire(list);
  };

  // ── fast: today only, every 2 minutes ───────────────────────────────
  const fast = async () => {
    const cfg = await settings();
    const today = dayOf();
    const [adRows, accRows] = await Promise.all([
      graphAll(`act_${act}/insights`, { level: "ad", fields: AD_FIELDS, time_range: { since: today, until: today } }),
      graphAll(`act_${act}/insights`, { fields: "spend,impressions,reach,clicks", time_range: { since: today, until: today } }),
    ]);
    const rates = await ratesFor([today], Number(cfg.rate) || DEFAULTS.rate);
    const erp = (await erpByDayAd(today).catch(() => ({})))[today] || {};
    const doc = SP.buildDay({ day: today, rate: rates[today], rows: adRows, account: accRows[0] || null, erpByAd: erp });
    await db.collection("ads_days").doc(today).set({ ...doc, updated_at: new Date().toISOString() }, { merge: true });
    await patchSummary(cfg, today);
  };

  // Summary's today / month from the day docs (fresh every 2 minutes).
  const patchSummary = async (cfg, today) => {
    const monthStart = `${today.slice(0, 7)}-01`;
    const snap = await db.collection("ads_days").where("day", ">=", monthStart).get();
    let mSpend = 0;
    let mRes = 0;
    let tDoc = null;
    for (const d of snap.docs) {
      const x = d.data();
      if (x.day > today) continue;
      mSpend += Number(x.totals?.spend || 0);
      mRes += Number(x.totals?.results || 0);
      if (x.day === today) tDoc = x;
    }
    const tt = tDoc?.totals || {};
    const todayP = { spend: Math.round(tt.spend || 0), results: tt.results || 0, cpl: tt.results ? Math.round(tt.spend / tt.results) : null };
    const monthP = { spend: Math.round(mSpend), results: mRes, cpl: mRes ? Math.round(mSpend / mRes) : null };
    const sumRef = db.collection("ads_state").doc("summary");
    const cur = (await sumRef.get()).data() || {};
    await sumRef.set({ today: todayP, month: monthP, last_fast: new Date().toISOString(), rate: tDoc?.rate || cur.rate || null, usage }, { merge: true });
    await alerts(cfg, today, todayP.spend, monthP.spend, Number(cur.active_daily_budget || 0), tDoc?.rate);
  };

  // Limits: a Telegram line once a day each (read only — never changes ads).
  const alerts = async (cfg, today, todaySpend, monthSpend, activeDaily, rate) => {
    const end = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    const lines = SP.limitAlerts({ today: todaySpend, month: monthSpend, activeDaily, dailyLimit: M.limitsSom(cfg, rate).daily, monthlyLimit: M.limitsSom(cfg, rate).monthly, daysLeft: end - Number(today.slice(8, 10)), rate });
    const real = lines.filter((l) => l.key !== "_rate");
    if (!real.length) return;
    const ref = db.collection("ads_alerts").doc(today);
    const sent = ((await ref.get()).data() || {}).sent || {};
    const fresh = real.filter((l) => !sent[l.key]);
    if (!fresh.length) return;
    await ref.set({ sent: { ...sent, ...Object.fromEntries(fresh.map((l) => [l.key, new Date().toISOString()])) } }, { merge: true });
    await post([...fresh.map((l) => l.text), lines.find((l) => l.key === "_rate")?.text || ""].filter(Boolean).join("\n"));
  };

  // ── sync ───────────────────────────────────────────────────────────
  const sync = async () => {
    const cfg = await settings();
    const today = dayOf();
    const monthStart = `${today.slice(0, 7)}-01`;
    const since = [monthStart, addDays(today, -29)].sort()[0];
    const yesterday = addDays(today, -1);
    const range = { since, until: today };
    const [acc, campaigns, adsets, adDaily, accDaily, placeDaily, ads] = await Promise.all([
      graph(`act_${act}`, { fields: "name,currency,account_status,spend_cap,amount_spent" }),
      graphAll(`act_${act}/campaigns`, { fields: "id,name,status,effective_status,objective,daily_budget" }),
      graphAll(`act_${act}/adsets`, { fields: "id,name,campaign_id,status,effective_status,daily_budget" }),
      // Every ad, every day: the base of «pul qayerga ketdi».
      graphAll(`act_${act}/insights`, { level: "ad", fields: AD_FIELDS, time_increment: 1, time_range: range }),
      graphAll(`act_${act}/insights`, { fields: "spend,impressions,reach,clicks", time_increment: 1, time_range: range }),
      graphAll(`act_${act}/insights`, { fields: "spend,impressions,clicks,actions", breakdowns: "publisher_platform,platform_position", time_increment: 1, time_range: range }).catch(() => null),
      graphAll(`act_${act}/ads`, { fields: "id,name,effective_status,adset_id,creative{video_id,object_type,thumbnail_url}" }).catch(() => []),
    ]);
    const currency = acc.currency || "USD";
    const dayList = [];
    for (let d = since; d <= today; d = addDays(d, 1)) dayList.push(d);
    const rates = currency === "UZS" ? Object.fromEntries(dayList.map((d) => [d, 1])) : await ratesFor(dayList, Number(cfg.rate) || DEFAULTS.rate);
    const rateOf = (d) => rates[d] || rates[today] || Number(cfg.rate) || DEFAULTS.rate;
    const rate = rateOf(today);
    const offset = NO_CENTS.has(currency) ? 1 : 100;
    const minorToSom = (minor) => (Number(minor || 0) / offset) * rate;

    const days = new Map(); // campaign id → { day: { spend, results } }
    for (const r of adDaily) {
      const m = days.get(r.campaign_id) || {};
      const { results } = resultsOf(r.actions);
      const d = r.date_start;
      m[d] = { spend: (m[d]?.spend || 0) + Number(r.spend || 0) * rateOf(d), results: (m[d]?.results || 0) + results };
      days.set(r.campaign_id, m);
    }
    const adRowsY = adDaily.filter((r) => r.date_start === yesterday);
    const adRowsM = adDaily.filter((r) => r.date_start >= monthStart);

    // ads_days: every day of the range, whole.
    const erp = await erpByDayAd(since).catch(() => ({}));
    const adBy = SP.byDay(adDaily);
    const accBy = SP.byDay(accDaily);
    const placeBy = placeDaily ? SP.byDay(placeDaily) : null;
    const dayBatch = db.batch();
    for (const d of dayList) {
      const doc = SP.buildDay({ day: d, rate: rateOf(d), rows: adBy.get(d) || [], account: (accBy.get(d) || [])[0] || null, placements: placeBy ? placeBy.get(d) || [] : null, erpByAd: erp[d] || {} });
      dayBatch.set(db.collection("ads_days").doc(d), { ...doc, updated_at: new Date().toISOString() }, { merge: true });
    }
    await dayBatch.commit();
    // Which video each ad shows, and its picture (Meta's links expire, so
    // they are refreshed every sync).
    const creatives = {};
    for (const a of ads) if (a.creative) creatives[String(a.id)] = { vid: String(a.creative.video_id || ""), thumb: a.creative.thumbnail_url || "", name: a.name || "" };
    await db.collection("ads_state").doc("creatives").set({ map: creatives, at: new Date().toISOString() });
    // Phase 2, hourly: who saw it, where, when, and how the videos were watched.
    if (!lastAud || Date.now() - lastAud >= AUD_MS) {
      // 30 days once a day; otherwise the last 3 (older days don't change
      // and these calls cost the most of Meta's hourly allowance).
      const full = audFullDay !== today;
      const audRange = full ? range : { since: addDays(today, -2), until: today };
      const audDays = dayList.filter((d) => d >= audRange.since);
      const bd = (breakdowns) => graphAll(`act_${act}/insights`, { fields: "spend,impressions,inline_link_clicks,actions", breakdowns, time_increment: 1, time_range: audRange }).catch((err) => (log.error("Ads breakdown failed", breakdowns, err.message), null));
      const [age, region, hour, device, video] = await Promise.all([
        bd("age,gender"),
        bd("region"),
        bd("hourly_stats_aggregated_by_advertiser_time_zone"),
        bd("device_platform"),
        graphAll(`act_${act}/insights`, { level: "ad", fields: SP.VIDEO_FIELDS, time_increment: 1, time_range: audRange }).catch((err) => (log.error("Ads video failed", err.message), null)),
      ]);
      const parts = { age, region, hour, device };
      const byKind = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v ? SP.byDay(v) : null]));
      const vBy = video ? SP.byDay(video) : null;
      const audBatch = db.batch();
      for (const d of audDays) {
        const aud = {};
        for (const [k, m] of Object.entries(byKind)) if (m) aud[k] = SP.audienceRows(m.get(d) || [], rateOf(d), k);
        const patch = { aud_at: new Date().toISOString() };
        if (Object.keys(aud).length) patch.aud = aud;
        if (vBy) patch.video = SP.videoRows(vBy.get(d) || []);
        audBatch.set(db.collection("ads_days").doc(d), patch, { merge: true });
      }
      await audBatch.commit();
      lastAud = Date.now();
      if (full && [age, region, hour, device, video].every(Boolean)) audFullDay = today;
    }
    // Reach is people, not a sum of days: asked for each page period.
    const reachOf = async (from) => {
      const r = (await graphAll(`act_${act}/insights`, { fields: "reach,impressions", time_range: { since: from, until: today } }).catch(() => []))[0] || {};
      return { reach: Number(r.reach || 0), impr: Number(r.impressions || 0), from, to: today };
    };
    const [r7, r30, rM] = await Promise.all([reachOf(addDays(today, -6)), reachOf(addDays(today, -29)), reachOf(monthStart)]);
    await db.collection("ads_state").doc("reach").set({ d7: r7, d30: r30, month: rM, at: new Date().toISOString() });

    const all = {};
    for (const m of days.values()) for (const [d, v] of Object.entries(m)) all[d] = { spend: (all[d]?.spend || 0) + v.spend, results: (all[d]?.results || 0) + v.results };
    const base = sumDays(all, addDays(today, -29), today);
    const avgCpl = base.cpl;

    const list = [];
    let activeDaily = 0;
    for (const c of campaigns) {
      if (["ARCHIVED", "DELETED"].includes(c.effective_status)) continue;
      const own = adsets.filter((a) => a.campaign_id === c.id && !["ARCHIVED", "DELETED"].includes(a.effective_status));
      const activeSets = own.filter((a) => a.status === "ACTIVE");
      // Campaign budget (CBO) or the ad sets' own budgets.
      const owner = c.daily_budget
        ? { kind: "campaign", id: c.id, minor: Number(c.daily_budget) }
        : activeSets.filter((a) => a.daily_budget).sort((a, b) => Number(b.daily_budget) - Number(a.daily_budget)).map((a) => ({ kind: "adset", id: a.id, minor: Number(a.daily_budget) }))[0] || null;
      const daily = c.daily_budget ? minorToSom(c.daily_budget) : activeSets.reduce((s, a) => s + minorToSom(a.daily_budget), 0);
      const active = c.status === "ACTIVE" && c.effective_status !== "PAUSED";
      if (active) activeDaily += daily;
      const d = days.get(c.id) || {};
      const trend = Array.from({ length: 7 }, (_, i) => d[addDays(today, i - 6)]?.results || 0);
      list.push({
        id: c.id,
        name: c.name,
        status: c.status,
        effective_status: c.effective_status,
        objective: c.objective || "",
        active,
        daily_budget: Math.round(daily),
        budget_owner: owner ? { ...owner, som: Math.round(minorToSom(owner.minor)) } : null,
        adsets: own.map((a) => ({ id: a.id, name: a.name, status: a.status, daily_budget: Math.round(minorToSom(a.daily_budget)) })),
        today: sumDays(d, today, today),
        yesterday: sumDays(d, addDays(today, -1), addDays(today, -1)),
        d3: sumDays(d, addDays(today, -2), today),
        d7: sumDays(d, addDays(today, -6), today),
        month: sumDays(d, monthStart, today),
        trend7: trend,
      });
    }

    const month = sumDays(all, monthStart, today);
    const summary = {
      ok: true,
      error: null,
      last_sync: new Date().toISOString(),
      account: { name: acc.name || "", currency, status: acc.account_status ?? null, rate },
      rate,
      rate_source: currency === "UZS" ? "UZS" : fxCache.has(today) ? "cbu.uz" : "sozlama",
      usage,
      today: sumDays(all, today, today),
      yesterday: sumDays(all, addDays(today, -1), addDays(today, -1)),
      month,
      prev_month_same_days: sumDays(all, addDays(monthStart, -30), addDays(today, -30)),
      avg_cpl: avgCpl,
      active_daily_budget: Math.round(activeDaily),
      daily_limit: Number(cfg.daily_limit),
      monthly_limit: Number(cfg.monthly_limit),
      campaigns: list.length,
      active_campaigns: list.filter((c) => c.active).length,
    };

    const batch = db.batch();
    for (const c of list) batch.set(db.collection("ads_campaigns").doc(c.id), { ...c, updated_at: summary.last_sync });
    batch.set(db.collection("ads_state").doc("summary"), summary);
    await batch.commit();
    const videoIds = new Set(ads.filter((a) => a.creative && (a.creative.video_id || a.creative.object_type === "VIDEO")).map((a) => String(a.id)));
    const adsY = adStats(adRowsY, rateOf, videoIds);
    const adsM = adStats(adRowsM, rateOf, videoIds);
    await db.collection("ads_state").doc("ads").set({ day: yesterday, yesterday: adsY.slice(0, 50), month: adsM.slice(0, 50), updated_at: summary.last_sync });
    const liveSets = new Set(adsets.filter((a) => a.effective_status === "ACTIVE").map((a) => String(a.id)));
    const adsStatus = ads.filter((a) => liveSets.has(String(a.adset_id))).map((a) => ({ id: String(a.id), name: a.name || "", effective_status: a.effective_status || "" }));
    last = { cfg, list, summary, today, minorToSom, offset, rate, adsY, adsM, currency, adsStatus };
    return last;
  };

  // ── proposals ──────────────────────────────────────────────────────
  const openFor = async (campaignId) => {
    const snap = await db.collection("ads_proposals").where("campaign_id", "==", campaignId).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => OPEN_STAGES.includes(p.stage));
  };

  const propose = async (p) => {
    if ((await openFor(p.campaign_id)).length) return null;
    const now = new Date().toISOString();
    const ref = await db.collection("ads_proposals").add({ ...p, history: [{ at: now, by: "agent", action: "taklif" }], notified: {}, created_at: now, updated_at: now });
    await addLog(`Taklif: ${p.title}`);
    return ref.id;
  };

  // Lead price far above the average (or money with no results): warn,
  // then pause after the grace time unless someone keeps it running.
  const guard = async ({ cfg, list, summary }) => {
    const avg = summary.avg_cpl;
    if (!avg) return;
    const mult = Number(cfg.stop_multiplier) || 3;
    for (const c of list.filter((x) => x.active)) {
      const s = c.d3;
      const bad = s.spend >= avg * mult && (!s.results || s.cpl > avg * mult);
      if (!bad) continue;
      await propose({
        type: "pause",
        auto: true,
        stage: "warning",
        campaign_id: c.id,
        campaign_name: c.name,
        target: { kind: "campaign", id: c.id },
        title: `${c.name}: to'xtatish`,
        reason: `3 kunda ${M.moneyText(s.spend, summary.rate)} sarflandi, ${s.results} natija${s.cpl ? ` (bittasi ${M.moneyText(s.cpl, summary.rate)})` : ""}. O'rtacha lid narxi ${M.moneyText(avg, summary.rate)} — ${mult} baravardan oshdi.`,
        deadline_at: new Date(Date.now() + (Number(cfg.grace_minutes) || 120) * 60000).toISOString(),
      });
    }
  };

  // Cheap campaigns with enough results: +50 % budget, within the limits.
  const growth = async ({ cfg, list, summary }) => {
    const avg = summary.avg_cpl;
    if (!avg) return;
    for (const c of list.filter((x) => x.active && x.budget_owner)) {
      const s = c.d7;
      if (s.results < 10 || !s.cpl || s.cpl > avg * 0.8) continue;
      const from = c.budget_owner.som;
      const to = Math.round((from * 1.5) / 1000) * 1000;
      if (summary.active_daily_budget - from + to > M.limitsSom(cfg, summary.rate).daily) continue;
      await propose({
        type: "budget",
        auto: false,
        stage: "review",
        campaign_id: c.id,
        campaign_name: c.name,
        target: { kind: c.budget_owner.kind, id: c.budget_owner.id, from_som: from, to_som: to, from_minor: c.budget_owner.minor },
        title: `${c.name}: byudjet ${M.moneyText(from, summary.rate)} → ${M.moneyText(to, summary.rate)}`,
        reason: `7 kunda ${s.results} natija, bittasi ${M.moneyText(s.cpl, summary.rate)} (o'rtacha ${M.moneyText(avg, summary.rate)}). Kunlik byudjetni oshirish taklif qilinadi.`,
      });
    }
  };

  // ── checks before spending more ───────────────────────────────────
  const checkLimits = (p) => {
    if (!last) return "Meta ma'lumotlari hali o'qilmagan";
    const { cfg, summary, today } = last;
    const camp = last.list.find((c) => c.id === p.campaign_id);
    let newDaily = summary.active_daily_budget;
    if (p.type === "budget") newDaily += p.target.to_som - p.target.from_som;
    if (p.type === "resume" && camp && !camp.active) newDaily += camp.daily_budget;
    const lim = M.limitsSom(cfg, last.rate);
    const $ = (n) => M.moneyText(n, last.rate);
    if (newDaily > lim.daily) return `Kunlik chegara ${$(lim.daily)}: faol reklamalar jami ${$(newDaily)} bo'lib qoladi`;
    const [y, m] = today.split("-").map(Number);
    const daysLeft = new Date(Date.UTC(y, m, 0)).getUTCDate() - Number(today.slice(8, 10));
    const projected = summary.month.spend + newDaily * daysLeft;
    if (projected > lim.monthly) return `Oylik chegara ${$(lim.monthly)}: oy oxirigacha ${$(projected)} bo'lib qoladi`;
    return null;
  };

  const execute = async (id) => {
    const ref = db.collection("ads_proposals").doc(id);
    const claimed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().stage !== "approved") return null;
      tx.update(ref, { stage: "executing", updated_at: new Date().toISOString() });
      return snap.data();
    });
    if (!claimed) return;
    const p = claimed;
    if (!CHANGES_ON) {
      await ref.update({ stage: "failed", result: "Agent faqat o'qiydi — reklamaga tegmaydi", updated_at: new Date().toISOString() });
      return;
    }
    const finish = async (stage, note) => {
      const now = new Date().toISOString();
      await ref.update({ stage, result: note, updated_at: now, history: [...(p.history || []), { at: now, by: "agent", action: stage === "done" ? "bajarildi" : "xato", note }] });
      await addLog(`${stage === "done" ? "✅ Bajarildi" : "⚠️ Bajarilmadi"}: ${p.title}${note ? ` — ${note}` : ""}`);
      await post(`🎯 Reklama · ${stage === "done" ? "✅ Bajarildi" : "⚠️ Bajarilmadi"}: ${p.title}${note ? `\n${note}` : ""}`);
    };
    try {
      if (p.type === "pause") {
        await graph(p.target.id, { status: "PAUSED" }, "POST");
        await finish("done", p.auto ? "Avtomatik to'xtatildi (vaqt tugadi yoki tasdiqlandi)" : "To'xtatildi");
      } else {
        const why = checkLimits(p);
        if (why) return finish("failed", why);
        if (p.type === "budget") {
          const toMinor = Math.round((p.target.to_som / last.rate) * last.offset);
          await graph(p.target.id, { daily_budget: toMinor }, "POST");
          await finish("done", `Kunlik byudjet ${M.moneyText(p.target.to_som, last.rate)}`);
        } else if (p.type === "resume") {
          await graph(p.target.id, { status: "ACTIVE" }, "POST");
          await finish("done", "Yoqildi");
        }
      }
      await emitEvent(db, { agent: "mkt", kind: "report", text: `Reklama: ${p.title}`, bubble: "Reklamani o'zgartirdim 🎯", source: "ads" });
      sync().catch(() => undefined);
    } catch (err) {
      await finish("failed", err.message);
    }
  };

  // ── messages for each stage ───────────────────────────────────────
  const buttons = (rows) => ({ reply_markup: { inline_keyboard: [rows.map(([text, data]) => ({ text, callback_data: data }))] } });
  const textOf = (p) => `🎯 ${p.title}\n${p.reason}`;

  const announce = async (p) => {
    const people = await staffAll();
    const send = async (list, text, kb) => {
      for (const s of list.filter((x) => x.telegram_chat_id)) {
        await telegram("sendMessage", { chat_id: s.telegram_chat_id, text, ...kb }).catch(() => undefined);
      }
    };
    const marketers = people.filter(isMarketer);
    const admins = people.filter(isAdmin);
    if (p.stage === "warning") {
      const kb = buttons([["⏸ Hozir to'xtatish", `ads:st:${p.id}`], ["▶️ Davom etsin", `ads:go:${p.id}`]]);
      const text = `⚠️ ${textOf(p)}\n\n${new Date(Date.parse(p.deadline_at) + TZ_OFFSET_MS).toISOString().slice(11, 16)} gacha "Davom etsin" bosilmasa, reklama o'zi to'xtatiladi.`;
      await send([...marketers, ...admins], text, kb);
      await post(text);
    } else if (p.stage === "review") {
      if (!marketers.length) {
        // No marketer set up: straight to the admin.
        await db.collection("ads_proposals").doc(p.id).update({ stage: "approve", updated_at: new Date().toISOString() });
        return;
      }
      await send(marketers, `${textOf(p)}\n\nKo'rib chiqing: ma'qul bo'lsa admin tasdig'iga o'tadi.`, buttons([["✅ Adminga o'tkazish", `ads:rv:${p.id}`], ["❌ Rad etish", `ads:rj:${p.id}`]]));
    } else if (p.stage === "approve") {
      const by = (p.history || []).filter((h) => h.action === "ko'rib chiqdi").pop();
      await send(admins, `${textOf(p)}${by ? `\n\n👤 ${by.by} ko'rib chiqdi.` : ""}\n\nTasdiqlaysizmi?`, buttons([["✅ Tasdiqlash", `ads:ok:${p.id}`], ["❌ Rad etish", `ads:rj:${p.id}`]]));
    }
  };

  // Every stage change, from the page or from Telegram, lands here.
  const onChange = async (p) => {
    if (["warning", "review", "approve"].includes(p.stage) && !(p.notified || {})[p.stage]) {
      await db.collection("ads_proposals").doc(p.id).update({ [`notified.${p.stage}`]: true });
      await announce(p);
    } else if (p.stage === "approved") {
      await execute(p.id);
    } else if (["rejected", "kept"].includes(p.stage) && !(p.notified || {})[p.stage]) {
      await db.collection("ads_proposals").doc(p.id).update({ [`notified.${p.stage}`]: true });
      const by = (p.history || []).slice(-1)[0];
      await addLog(`${p.stage === "kept" ? "▶️ Davom ettirildi" : "❌ Rad etildi"}: ${p.title}${by ? ` (${by.by})` : ""}`);
    }
  };

  const watch = () => {
    if (unwatch) return;
    unwatch = db.collection("ads_proposals").where("stage", "in", ["warning", "review", "approve", "approved", "rejected", "kept"]).onSnapshot(
      (snap) => {
        for (const ch of snap.docChanges()) {
          if (ch.type !== "removed") onChange({ id: ch.doc.id, ...ch.doc.data() }).catch((err) => log.error("Targetolog stage failed", err));
        }
      },
      (err) => log.error("Targetolog watch failed", err),
    );
  };

  // Warnings nobody answered in time become a pause.
  const expireWarnings = async () => {
    const snap = await db.collection("ads_proposals").where("stage", "==", "warning").get();
    for (const d of snap.docs) {
      const p = d.data();
      if (p.deadline_at && Date.parse(p.deadline_at) <= Date.now()) {
        const now = new Date().toISOString();
        await d.ref.update({ stage: "approved", updated_at: now, history: [...(p.history || []), { at: now, by: "agent", action: "vaqt tugadi — to'xtatiladi" }] });
      }
    }
  };

  // ── Telegram buttons: ads:<rv|rj|ok|st|go>:<id> ───────────────────
  const handleCallback = async (cq) => {
    const answer = (text, alert = false) => telegram("answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: alert });
    const m = /^ads:(rv|rj|ok|st|go):([A-Za-z0-9]+)$/.exec(cq.data || "");
    if (!m) return answer("Noma'lum tugma");
    const who = await byTelegram(cq.from && cq.from.id);
    if (!who || (!isAdmin(who) && !isMarketer(who))) return answer("Ruxsat yo'q", true);
    const ref = db.collection("ads_proposals").doc(m[2]);
    const res = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, msg: "Taklif topilmadi" };
      const p = snap.data();
      const step = {
        rv: { from: ["review"], to: "approve", who: isMarketer(who) || isAdmin(who), action: "ko'rib chiqdi", msg: "Admin tasdig'iga o'tkazildi" },
        rj: { from: ["review", "approve"], to: "rejected", who: p.stage === "approve" ? isAdmin(who) : true, action: "rad etdi", msg: "Rad etildi" },
        ok: { from: ["review", "approve"], to: "approved", who: isAdmin(who), action: "tasdiqladi", msg: "Tasdiqlandi — bajarilmoqda" },
        st: { from: ["warning"], to: "approved", who: true, action: "to'xtatishni tasdiqladi", msg: "To'xtatilmoqda" },
        go: { from: ["warning"], to: "kept", who: isAdmin(who), action: "davom ettirdi", msg: "Reklama davom etadi" },
      }[m[1]];
      if (!step.from.includes(p.stage)) return { ok: false, msg: "Bu taklif allaqachon ko'rib chiqilgan" };
      if (!step.who) return { ok: false, msg: m[1] === "go" ? "Davom ettirishni faqat admin hal qiladi" : "Buni faqat admin tasdiqlaydi" };
      const now = new Date().toISOString();
      tx.update(ref, { stage: step.to, updated_at: now, history: [...(p.history || []), { at: now, by: nameOf(who), action: step.action }] });
      return { ok: true, msg: step.msg };
    });
    if (res.ok && cq.message) {
      await telegram("editMessageText", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text: `${cq.message.text}\n\n${res.msg} — ${nameOf(who)}`.slice(0, 4000) }).catch(() => undefined);
    }
    return answer(res.msg, !res.ok);
  };

  // ── 10:00 report ──────────────────────────────────────────────────
  const erpLeadsOn = async (day) => {
    const snap = await db.collection("leads").where("created_at", ">=", `${addDays(day, -1)}T19:00:00`).where("created_at", "<", `${day}T19:00:00`).get();
    return snap.docs.map((d) => d.data()).filter((l) => ["Facebook Lead Ads", "Instagram Target"].includes(l.source)).length;
  };
  const report = async () => {
    if (!last) return;
    const yDay = addDays(last.today, -1);
    const erp = await erpLeadsOn(yDay).catch(() => null);
    const dayDoc = (await db.collection("ads_days").doc(yDay).get().catch(() => null))?.data?.() || null;
    // Month so far: orders and sales from this month's ad leads (no cost or
    // profit here — the topic isn't admin-only).
    const attrDoc = (await db.collection("ads_attr").doc(last.today.slice(0, 7)).get().catch(() => null))?.data?.() || null;
    const rowsM = (attrDoc && attrDoc.rows) || [];
    const money = rowsM.length ? { leads: rowsM.length, ordered: rowsM.filter((r) => r.orders).length, orders: rowsM.reduce((x, r) => x + r.orders, 0), revenue: rowsM.reduce((x, r) => x + r.revenue, 0), from: rowsM.map((r) => r.day).sort()[0] } : null;
    const text = reportText({ ...last, yDay, erp, dayDoc, money });
    await post(text);
    await emitEvent(db, { agent: "mkt", kind: "report", text: clip(text.split("\n").slice(0, 3).join(" · "), 200), bubble: "Reklama hisoboti 📊", source: "ads" });
  };

  const daily = async () => {
    if (!last) return;
    const hour = tashkent().getUTCHours();
    if (hour < Number(last.cfg.report_hour || DEFAULTS.report_hour)) return;
    const run = db.collection("ads_runs").doc(dayOf());
    try {
      await run.create({ at: new Date().toISOString() });
    } catch {
      return;
    }
    await report();
    if (!CHANGES_ON) return;
    await growth(last);
    // Spending past the daily limit (a budget changed in Meta itself).
    const dLim = M.limitsSom(last.cfg, last.rate).daily;
    if (last.summary.active_daily_budget > dLim) {
      await post(`⚠️ Faol reklamalar kuniga ${M.moneyText(last.summary.active_daily_budget, last.rate)} — kunlik chegaradan (${M.moneyText(dLim, last.rate)}) oshib ketgan. Meta'da byudjetlarni tekshiring.`);
    }
  };

  const tick = async () => {
    if (!enabled || running) return;
    running = true;
    try {
      if (CHANGES_ON) watch();
      if (!last || Date.now() - lastHeavy >= HEAVY_MS) {
        if (usage >= 95 && last) return; // Meta asks us to slow down
        const s = await sync();
        lastHeavy = Date.now();
        await patchSummary(s.cfg, s.today);
        await runSignals(s).catch((err) => log.error("Ads signals failed", err.message));
        if (CHANGES_ON) {
          await guard(s);
          await expireWarnings();
        }
      } else if (usage < 80) {
        await fast();
      }
      if (Date.now() - lastAttr >= ATTR_MS) await attribution().catch((err) => log.error("Ads attribution failed", err.message));
      await daily();
      failures = 0;
    } catch (err) {
      log.error("Targetolog sync failed", err.message || err);
      failures++;
      if (failures === 3)
        await fire([{ key: "api", kind: "api", level: "bad", title: "Meta'dan ma'lumot olib bo'lmayapti", evidence: `Ketma-ket 3 marta xato: ${String(err.message || err).slice(0, 200)}`, advice: "Token yoki ruxsatlar o'zgargan bo'lishi mumkin — meta-check.yml ni ishga tushiring." }]).catch(() => undefined);
      await db.collection("ads_state").doc("summary").set({ ok: false, error: String(err.message || err).slice(0, 300), last_error_at: new Date().toISOString() }, { merge: true }).catch(() => undefined);
    } finally {
      running = false;
    }
  };

  const start = async () => {
    if (!enabled) {
      log.log("META_ADS_TOKEN / META_AD_ACCOUNT_ID not set — Targetolog off.");
      return;
    }
    await tick();
    timer = setInterval(() => tick().catch((err) => log.error("Targetolog tick failed", err)), FAST_MS);
    // Answers and deadlines between syncs.
    if (CHANGES_ON) expiryTimer = setInterval(() => expireWarnings().catch(() => undefined), 60 * 1000);
    log.log(`Targetolog started (act_${act}, today every ${FAST_MS / 60000} min, all every ${HEAVY_MS / 60000} min, ${CHANGES_ON ? "may change ads" : "read only"})`);
  };
  const stop = () => {
    clearInterval(timer);
    clearInterval(expiryTimer);
    if (unwatch) unwatch();
  };

  return { start, stop, tick, handleCallback, enabled, _test: { sync, fast, attribution, runSignals, guard, growth, checkLimits, execute, report, onChange, expireWarnings } };
};

// The report: yesterday's totals, each ad (video), the month so far.
// Where yesterday's money went: by campaign and by placement, with shares.
const PLACE = { instagram_reels: "Instagram Reels", instagram_stories: "Instagram Stories", feed: "Lenta", facebook_reels: "Facebook Reels", facebook_stories: "Facebook Stories", instagram_explore: "Instagram Explore", instagram_explore_grid_home: "Instagram Explore", instream_video: "Video ichida", rewarded_video: "Audience Network", instagram_search: "Instagram qidiruv", marketplace: "Marketplace" };
const placeName = (p) => (p.pos === "feed" ? `${p.plat === "instagram" ? "Instagram" : "Facebook"} lenta` : PLACE[p.pos] || `${p.plat} ${p.pos}`);
function whereText(dayDoc) {
  if (!dayDoc || !dayDoc.totals || !dayDoc.totals.spend) return [];
  // Dollars (2026-12-15): ads_days keep each row's usd next to its so'm.
  const total = dayDoc.totals.spend;
  const $ = M.usdText;
  const pct = (n) => `${Math.round((n / total) * 100)}%`;
  const camps = new Map();
  for (const a of dayDoc.ads || []) {
    const c = camps.get(a.c) || { name: a.cn, spend: 0, usd: 0, leads: 0 };
    c.spend += a.spend;
    c.usd += Number(a.usd) || 0;
    c.leads += a.leads + a.chats;
    camps.set(a.c, c);
  }
  const lines = ["💸 Pul qayerga ketdi (kecha):"];
  for (const c of [...camps.values()].sort((a, b) => b.spend - a.spend).slice(0, 8)) lines.push(`• ${clip(c.name, 45)} — ${$(c.usd)} (${pct(c.spend)}) · ${c.leads} lid${c.leads ? ` · ${$(c.usd / c.leads)}dan` : " ⚠️"}`);
  const places = (dayDoc.placements || []).filter((p) => p.spend > 0);
  if (places.length) lines.push(`📍 Joylashuv: ${places.slice(0, 5).map((p) => `${placeName(p)} ${pct(p.spend)}`).join(" · ")}`);
  const aud = dayDoc.aud || {};
  if (aud.hour && aud.hour.length) {
    const night = aud.hour.filter((h) => Number(h.k) < 6);
    const nSpend = night.reduce((x, h) => x + h.spend, 0);
    const nUsd = night.reduce((x, h) => x + (Number(h.usd) || 0), 0);
    const nRes = night.reduce((x, h) => x + h.leads + h.chats, 0);
    if (nSpend > 0) lines.push(`🌙 Kechasi 00–06: ${$(nUsd)} (${pct(nSpend)}) · ${nRes} lid${nRes ? "" : " ⚠️"}`);
  }
  if (aud.age && aud.age.length) {
    const g = { male: "erkak", female: "ayol", unknown: "noma'lum" };
    const top = [...aud.age].sort((a, b) => b.spend - a.spend).slice(0, 2).map((a) => {
      const [age, sex] = a.k.split("|");
      return `${age} ${g[sex] || sex} ${pct(a.spend)} · ${a.leads + a.chats} lid`;
    });
    lines.push(`👥 Kimga: ${top.join("; ")}`);
  }
  if (dayDoc.rate) lines.push(`💱 Kurs: 1 $ = ${som(dayDoc.rate)} (Markaziy bank)`);
  return ["", ...lines];
}

function reportText({ summary, adsY = [], adsM = [], currency = "USD", yDay, erp = null, dayDoc = null, money = null }) {
  const y = summary.yesterday;
  const m = summary.month;
  const leadsY = adsY.reduce((s, a) => s + a.leads, 0);
  const leadsM = adsM.reduce((s, a) => s + a.leads, 0);
  const usdY = adsY.reduce((s, a) => s + a.usd, 0);
  const usdM = adsM.reduce((s, a) => s + a.usd, 0);
  // Ad money in dollars (2026-12-15); a so'm account (UZS) keeps so'm.
  const $ = (usdN, somN) => (currency === "UZS" ? som(somN) : M.usdText(usdN));
  const adLine = (a) => `${a.video ? "🎬" : "🖼"} ${clip(a.name, 60)} — ${a.leads} lid${a.leads ? ` · ${$(a.usd / a.leads, a.cpl)}dan` : ""} · ${$(a.usd, a.spend)}`;
  const withLeads = adsY.filter((a) => a.leads);
  const shown = withLeads.slice(0, 12);
  const idle = adsY.filter((a) => !a.leads);
  const idleSpend = idle.reduce((s, a) => s + a.spend, 0);
  const idleUsd = idle.reduce((s, a) => s + a.usd, 0);
  const lines = [
    `📊 Reklama hisoboti — ${yDay.slice(8, 10)}.${yDay.slice(5, 7)}`,
    `Kecha: ${$(usdY, y.spend)} sarflandi · ${leadsY} lid${leadsY ? ` · bitta lid ${$(usdY / leadsY, Math.round(y.spend / leadsY))}` : ""}`,
    erp !== null ? `ERP'ga tushgan Facebook lidlari: ${erp}` : "",
    ...whereText(dayDoc),
    "",
    adsY.length ? "Qaysi reklama nechta lid olib keldi (kecha):" : "Kecha faol reklama bo'lmadi.",
    ...shown.map(adLine),
    withLeads.length > shown.length ? `… yana ${withLeads.length - shown.length} ta` : "",
    idle.length ? `⚪ Lidsiz: ${idle.length} ta reklama · ${$(idleUsd, idleSpend)}` : "",
    "",
    `Oy boshidan: ${$(usdM, m.spend)} · ${leadsM} lid${leadsM ? ` · bitta lid ${$(usdM / leadsM, Math.round(m.spend / leadsM))}` : ""}`,
    adsM.length ? `Oyning eng yaxshilari: ${adsM.slice(0, 3).map((a) => `${clip(a.name, 30)} (${a.leads})`).join(", ")}` : "",
    money && money.leads
      ? `💰 Shu oyning reklama lidlaridan: ${money.ordered} tasi buyurtma berdi (${money.orders} ta buyurtma) · ${som(money.revenue)} savdo${m.spend && !(money.from > `${yDay.slice(0, 7)}-01`) ? ` · ROAS ${String(Math.round((money.revenue / m.spend) * 10) / 10).replace(".", ",")}x` : money.from ? ` (lidlar ${money.from.slice(8, 10)}.${money.from.slice(5, 7)} dan)` : ""}`
      : "",
  ];
  return lines.filter((x, i, arr) => x !== "" || (arr[i - 1] !== "" && i > 0)).join("\n").trim();
}

module.exports = { create, sumDays, DEFAULTS, resultsOf, adStats, reportText, whereText };
