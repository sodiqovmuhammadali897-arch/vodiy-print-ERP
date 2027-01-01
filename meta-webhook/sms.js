// SMS through Mois Zvonki (2026-12-16, the owner: «SMS xizmatini
// ulashimiz kerak» → «Mois Zvonki orqali»; mockup approved «Boshla»).
// An SMS goes from a manager's own phone (SIM card) via the Mois Zvonki
// app: REST action calls.send_sms, signed with THAT user's login + API key.
//
//   • keys — the secret MOIZVONKI_SMS_KEYS: one line per phone,
//     «3377=KEY» or «3377=login@mail:KEY» (last 4 digits of the work line).
//     The login, when not given, is learned from the call webhooks
//     (webhook.user_login of a call from that line → crm_meta/mz_lines).
//   • which phone — the sender's own work line (staff.phone's last 4);
//     else the lead's mas'ul's / the order manager's line.
//   • manual — POST /webhooks/sms/send from the lead card (SmsModal.tsx).
//   • «buyurtma qabul qilindi» (2027-01-01) — every new real order, 2 minutes
//     after it is saved, from its manager's phone (else the chosen line),
//     09:00–21:00 any day.
//   • automatic (each off until switched on in Sotuv bo'limi → Sozlamalar,
//     crm_settings/main.sms; 09:00–19:00, not Sunday or a holiday):
//       noanswer — an outgoing call to an open lead not answered → once a
//                  day per lead, from the line that called;
//       ready    — an order moved to «Tayyor» → once, from its manager;
//       debt     — delivered, unpaid, 3+ days → weekly, at most 3, 11:00+.
//   • a daily cap per phone (settings, default 50) so the operator doesn't
//     block the SIM; contacts and staff numbers get no automatic SMS.
//   • every SMS → sms_log (admin read) + the lead's timeline; counters in
//     sms_days/{day} and sms_months/{month}; once-only marks in sms_state.
const T = require("./smsText");

const TZ = 5 * 3600e3;
// FieldValue.increment (plain numbers in tests, where firebase-admin is absent).
const inc = (n) => {
  try {
    return require("firebase-admin/firestore").FieldValue.increment(n);
  } catch {
    return n;
  }
};
const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
const hmOf = (ms) => new Date(ms + TZ).toISOString().slice(11, 16);
const last4 = (p) => String(p || "").replace(/\D/g, "").slice(-4);
const last9 = (p) => String(p || "").replace(/\D/g, "").slice(-9);

// «3377=KEY», «3377=login@x.uz:KEY», separated by newlines, commas or ;
function parseKeys(raw) {
  const out = new Map();
  for (const part of String(raw || "").split(/[\n,;]+/)) {
    const m = part.trim().match(/^\+?(\d{4,})\s*[=:]\s*(?:([^\s:=]+@[^\s:=]+)\s*:\s*)?(\S+)$/);
    if (!m) continue;
    out.set(m[1].slice(-4), { login: m[2] ? m[2].toLowerCase() : "", key: m[3] });
  }
  return out;
}

const firstWord = (s) => String(s || "").trim().split(/\s+/)[0].toLowerCase();

function create(db, { domain, keysRaw, contacts, firstTask, apiFetch = fetch } = {}) {
  const keys = parseKeys(keysRaw);
  let learned = {};
  let learnedAt = 0;
  let settingsCache = { at: 0, v: T.smsSettings(null) };
  let staffCache = { at: 0, rows: [] };
  let keyCheck = { at: 0, v: {} };

  const settings = async () => {
    if (Date.now() - settingsCache.at < 60e3) return settingsCache.v;
    const raw = ((await db.collection("crm_settings").doc("main").get()).data() || {}).sms;
    settingsCache = { at: Date.now(), v: T.smsSettings(raw) };
    return settingsCache.v;
  };
  const staffAll = async () => {
    if (Date.now() - staffCache.at < 120e3) return staffCache.rows;
    staffCache = { at: Date.now(), rows: (await db.collection("staff").get()).docs.map((d) => ({ email: d.id.toLowerCase(), ...d.data() })) };
    return staffCache.rows;
  };
  const learnedLines = async () => {
    if (Date.now() - learnedAt < 120e3) return learned;
    learned = ((await db.collection("crm_meta").doc("mz_lines").get()).data() || {}).lines || {};
    learnedAt = Date.now();
    return learned;
  };

  // A call webhook names the Mois Zvonki login of its line — kept for SMS.
  const learn = async (meta, event) => {
    const login = String((meta && meta.user_login) || "").trim().toLowerCase();
    const l4 = last4(event && event.src_number);
    if (!login.includes("@") || l4.length !== 4) return;
    const known = await learnedLines();
    if (known[l4] && known[l4].login === login) return;
    await db.collection("crm_meta").doc("mz_lines").set({ lines: { [l4]: { login, at: new Date().toISOString() } } }, { merge: true });
    learned = { ...known, [l4]: { login } };
  };

  const loginOf = async (l4) => (keys.get(l4) && keys.get(l4).login) || ((await learnedLines())[l4] || {}).login || "";
  const lineOfStaff = (s) => {
    const l4 = last4(s && s.phone);
    return l4 && keys.has(l4) ? l4 : "";
  };
  const staffByName = async (name) => {
    const w = firstWord(name);
    return w ? (await staffAll()).find((s) => firstWord(s.full_name) === w) || null : null;
  };
  const staffOfLine = async (l4) => (await staffAll()).find((s) => last4(s.phone) === l4) || null;

  const holidays = async () => (firstTask ? firstTask.loadHolidays(db).catch(() => new Set()) : new Set());
  const workNow = async (now = Date.now()) => (firstTask ? firstTask.inWork(now, await holidays()) : true);

  // Not for an automatic SMS: our contacts (office, suppliers …) and staff.
  const isOwnNumber = async (phone) => {
    const k = last9(phone);
    if ((await staffAll()).some((s) => last9(s.phone) === k)) return true;
    return contacts ? Boolean(await contacts.of(phone).catch(() => null)) : false;
  };

  const api = async (l4, action, params = {}) => {
    const k = keys.get(l4);
    const login = await loginOf(l4);
    if (!domain) throw new Error("Mois Zvonki domeni sozlanmagan");
    if (!k) throw new Error(`…${l4} telefoni uchun Mois Zvonki kaliti qo'yilmagan`);
    if (!login) throw new Error(`…${l4} telefonining Mois Zvonki logini noma'lum`);
    const res = await apiFetch(`https://${domain}/api/v1`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user_name: login, api_key: k.key, action, ...params }) });
    const body = await res.text();
    let json = null;
    try { json = JSON.parse(body); } catch { json = null; }
    if (!res.ok || (json && json.error)) throw new Error(`Mois Zvonki: ${String((json && (json.error || json.message)) || body || res.status).slice(0, 160)}`);
    return json;
  };

  // Today's count for a phone, +1 if under the cap (a transaction).
  const takeSlot = async (l4, cap, day) => {
    const ref = db.collection("sms_days").doc(day);
    return db.runTransaction(async (tx) => {
      const n = Number((((await tx.get(ref)).data() || {}).lines || {})[l4] || 0);
      if (n >= cap) return false;
      tx.set(ref, { lines: { [l4]: n + 1 }, updated_at: new Date().toISOString() }, { merge: true });
      return true;
    });
  };
  const giveSlotBack = async (l4, day) => {
    await db.collection("sms_days").doc(day).set({ lines: { [l4]: inc(-1) } }, { merge: true }).catch(() => undefined);
  };

  // One SMS: cap, Mois Zvonki, log, timeline. Returns {ok, error?}.
  const send = async ({ line, to, text, kind = "manual", lead = null, orderId = null, by = { email: "system", name: "Tizim (avtomatik)" }, now = Date.now() }) => {
    const phone = T.smsPhone(to);
    const body = T.plain(text).trim();
    if (!phone) return { ok: false, error: "Telefon raqami noto'g'ri" };
    if (!body) return { ok: false, error: "Matn bo'sh" };
    if (!line) return { ok: false, error: "Qaysi telefondan yuborish aniq emas — managerning ish raqamiga Mois Zvonki kaliti qo'yilmagan" };
    const cfg = await settings();
    const day = dayOf(now);
    if (!(await takeSlot(line, cfg.daily_cap, day))) return { ok: false, error: `…${line} telefonidan bugun ${cfg.daily_cap} ta SMS ketdi — kunlik chek` };
    let error = "";
    try {
      await api(line, "calls.send_sms", { to: phone, text: body });
    } catch (err) {
      error = err.message;
      await giveSlotBack(line, day);
    }
    const at = new Date(now).toISOString();
    const sender = await staffOfLine(line);
    const senderName = sender ? sender.full_name || sender.email : `…${line}`;
    let activityId = null;
    if (lead) {
      const ref = await db.collection("lead_activities").add({
        lead_id: lead.id,
        text: error ? `✉️ SMS ketmadi — ${error}` : `✉️ SMS yuborildi — ${senderName} telefonidan (…${line})`,
        kind: "sms",
        sms_text: body,
        sms_kind: kind,
        sms_ok: !error,
        actor_email: by.email,
        actor_name: by.name,
        created_at: at,
      });
      activityId = ref.id;
    }
    await db.collection("sms_log").add({ at, day, line, sender: senderName, to: phone, text: body, parts: T.smsParts(body).parts, kind, ok: !error, error: error || null, lead_id: lead ? lead.id : null, order_id: orderId || null, activity_id: activityId, by_email: by.email, by_name: by.name });
    if (!error) {
      await db.collection("sms_months").doc(day.slice(0, 7)).set({ [kind]: inc(1), total: inc(1) }, { merge: true }).catch(() => undefined);
    }
    return error ? { ok: false, error } : { ok: true, line, sender: senderName };
  };

  // ── automatic ──────────────────────────────────────────────
  const stateRef = (id) => db.collection("sms_state").doc(id);

  // An outgoing call to an open lead nobody answered.
  const autoNoAnswer = async ({ lead, srcNumber, now = Date.now() }) => {
    const cfg = await settings();
    if (!cfg.auto.noanswer.on || !lead || !lead.phone) return "off";
    if (!(await workNow(now))) return "night";
    const line = last4(srcNumber);
    if (!keys.has(line)) return "no-key";
    if (await isOwnNumber(lead.phone)) return "own";
    const ref = stateRef(`lead_${lead.id}`);
    const day = dayOf(now);
    if (((await ref.get()).data() || {}).noanswer_day === day) return "done-today";
    await ref.set({ noanswer_day: day }, { merge: true });
    const r = await send({ line, to: lead.phone, text: T.fillSms(cfg.auto.noanswer.text, { name: T.firstName(lead.full_name) }), kind: "noanswer", lead, now });
    return r.ok ? "sent" : `failed: ${r.error}`;
  };

  const customerOf = async (id) => (id ? ((await db.collection("customers").doc(id).get()).data() || null) : null);
  const leadOfOrder = async (orderId) => {
    const s = await db.collection("leads").where("converted_order_id", "==", orderId).limit(1).get();
    return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
  };
  const orderLine = async (o) => lineOfStaff(await staffByName(o.manager_name));
  const orderNo = (o) => T.plain(o.order_number || "").trim();

  // Orders that became «Tayyor» since the switch was turned on.
  const tickReady = async (cfg, now) => {
    const metaRef = db.collection("crm_meta").doc("sms");
    const meta = (await metaRef.get()).data() || {};
    if (!cfg.auto.ready.on) {
      if (meta.ready_since) await metaRef.set({ ready_since: null }, { merge: true });
      return;
    }
    if (!meta.ready_since) {
      // Turned on now: only orders that become ready from this moment.
      await metaRef.set({ ready_since: new Date(now).toISOString() }, { merge: true });
      return;
    }
    const since = meta.ready_since > new Date(now - 3 * 864e5).toISOString() ? meta.ready_since : new Date(now - 3 * 864e5).toISOString();
    const hist = (await db.collection("order_status_history").where("changed_at", ">=", since).get()).docs.map((d) => d.data()).filter((h) => h.status === "ready");
    for (const orderId of [...new Set(hist.map((h) => h.order_id))]) {
      const ref = stateRef(`ord_${orderId}`);
      if (((await ref.get()).data() || {}).ready_at) continue;
      const snap = await db.collection("orders").doc(orderId).get();
      const o = snap.data();
      if (!o || !["ready", "ready_to_deliver"].includes(o.status) || o.is_draft) continue;
      const c = await customerOf(o.customer_id);
      if (!c || !c.phone || (await isOwnNumber(c.phone))) { await ref.set({ ready_at: "skip" }, { merge: true }); continue; }
      const line = await orderLine(o);
      if (!line) continue; // no key for the manager's phone yet — try again later
      await ref.set({ ready_at: new Date(now).toISOString() }, { merge: true });
      await send({ line, to: c.phone, text: T.fillSms(cfg.auto.ready.text, { name: T.firstName(c.first_name || c.company), order: orderNo(o) }), kind: "ready", lead: await leadOfOrder(orderId), orderId, now });
    }
  };

  // Delivered, unpaid for 3+ days: weekly, at most 3 times, from 11:00.
  const tickDebt = async (cfg, now) => {
    if (!cfg.auto.debt.on || hmOf(now) < "11:00") return;
    const orders = (await db.collection("orders").where("status", "==", "delivered").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    for (const o of orders) {
      const rest = Math.round(Number(o.total_amount || 0) - Number(o.paid_amount || 0));
      if (rest <= 0 || !o.completed_at || Date.parse(o.completed_at) > now - 3 * 864e5) continue;
      const ref = stateRef(`ord_${o.id}`);
      const st = (await ref.get()).data() || {};
      if ((st.debt_count || 0) >= 3 || (st.debt_last && Date.parse(st.debt_last) > now - 7 * 864e5)) continue;
      const c = await customerOf(o.customer_id);
      if (!c || !c.phone || (await isOwnNumber(c.phone))) continue;
      const line = await orderLine(o);
      if (!line) continue;
      await ref.set({ debt_count: (st.debt_count || 0) + 1, debt_last: new Date(now).toISOString() }, { merge: true });
      const r = await send({ line, to: c.phone, text: T.fillSms(cfg.auto.debt.text, { name: T.firstName(c.first_name || c.company), order: orderNo(o), rest: T.groupSum(rest) }), kind: "debt", lead: await leadOfOrder(o.id), orderId: o.id, now });
      if (!r.ok && /kunlik chek/.test(r.error || "")) break;
    }
  };

  // ── «Buyurtma qabul qilindi» ───────────────────────────────
  // Every new real order (or draft made real) saves one `celebrations` row
  // with all its VP numbers — so one save is one SMS.
  const markOrder = (id, v) => db.collection("orders").doc(id).set({ sms_accepted: v }, { merge: true }).catch(() => undefined);
  const ddmmyyyy = (d) => (/^\d{4}-\d\d-\d\d/.test(String(d || "")) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");

  const tickAccepted = async (cfg, now) => {
    const metaRef = db.collection("crm_meta").doc("sms");
    const meta = (await metaRef.get()).data() || {};
    const a = cfg.auto.accepted;
    if (!a.on) {
      if (meta.accepted_since) await metaRef.set({ accepted_since: null }, { merge: true });
      return;
    }
    if (!meta.accepted_since) {
      // Turned on now: only orders saved from this moment.
      await metaRef.set({ accepted_since: new Date(now).toISOString() }, { merge: true });
      return;
    }
    if (hmOf(now) < "09:00" || hmOf(now) >= "21:00") return;
    const since = Date.parse(meta.accepted_since);
    const oldest = Math.max(since, now - 2 * 864e5);
    // `created_at` is the saving computer's clock (it can be hours off), so
    // the server's own create time decides what is new.
    const rows = (await db.collection("celebrations").where("created_at", ">=", new Date(oldest - 12 * 3600e3).toISOString()).get()).docs;
    for (const d of rows) {
      const c = d.data();
      const madeAt = d.createTime ? d.createTime.toMillis() : Date.parse(c.created_at);
      if (madeAt < oldest || now - madeAt < 2 * 60e3) continue;
      const ref = stateRef(`cel_${d.id}`);
      if (((await ref.get()).data() || {}).done) continue;
      const done = (why) => ref.set({ done: why }, { merge: true });
      const orders = [];
      for (const n of c.order_numbers || []) {
        const s = await db.collection("orders").where("order_number", "==", n).get();
        s.docs.forEach((x) => orders.push({ id: x.id, ...x.data() }));
      }
      const live = orders.filter((o) => !o.is_draft && !o.is_historical && o.status !== "cancelled");
      if (!live.length) { await done("no-order"); continue; }
      const o = live.find((x) => x.id === c.order_id) || live[0];
      const cust = await customerOf(o.customer_id);
      const at = new Date(now).toISOString();
      const skip = async (error) => {
        await done("skip");
        await markOrder(o.id, { at, ok: false, error });
      };
      if (!cust || !T.smsPhone(cust.phone)) { await skip("mijozning telefon raqami yo'q"); continue; }
      if (await isOwnNumber(cust.phone)) { await skip("bu o'zimizning raqam"); continue; }
      const line = (await orderLine(o)) || (keys.has(a.fallback_line) ? a.fallback_line : "");
      if (!line) { await skip("managerning telefoni ulanmagan"); continue; }
      await done(at);
      // The last of the parts to be ready: by then everything is.
      const stamp = (x) => `${x.deadline || ""} ${x.deadline_time || ""}`;
      const last = live.filter((x) => x.deadline).sort((p, q) => stamp(q).localeCompare(stamp(p)))[0];
      const total = live.reduce((t, x) => t + Number(x.total_amount || 0), 0);
      const paid = live.reduce((t, x) => t + Number(x.paid_amount || 0), 0);
      const text = T.fillSms(a.text, {
        name: T.firstName(cust.first_name || cust.company),
        order: live.map(orderNo).filter(Boolean).join(", "),
        date: last ? ddmmyyyy(last.deadline) : "",
        time: last ? String(last.deadline_time || "") : "",
        sum: T.groupSum(total),
        paid: T.groupSum(paid),
        rest: T.groupSum(Math.max(0, total - paid)),
        product: [...new Set(live.map((x) => String(x.title || "").trim()).filter(Boolean))].join(", ").slice(0, 60),
        manager: T.plain(o.manager_name || "").trim().split(/\s+/)[0],
      });
      const r = await send({ line, to: cust.phone, text, kind: "accepted", lead: await leadOfOrder(o.id), orderId: o.id, now });
      // The phone is at its daily cap: try again tomorrow.
      if (!r.ok && /kunlik chek/.test(r.error || "")) await done("");
      await markOrder(o.id, { at, ok: r.ok, line, error: r.error || null });
    }
  };
  let ordersBusy = false;
  const tickOrders = async (now = Date.now()) => {
    if (ordersBusy || !keys.size) return;
    ordersBusy = true;
    try {
      await tickAccepted(await settings(), now);
    } catch (err) {
      console.error("SMS order tick failed", err.message);
    } finally {
      ordersBusy = false;
    }
  };

  // ── what the phone did (Mois Zvonki «sms.message» webhook) ─────────
  // The phone app reports every SMS it sent or got (when «запись SMS» is on
  // in the app on that phone). Sent by us → the timeline says «telefon
  // yubordi»; a reply from a customer → «💬 Mijoz SMS yozdi» on their lead.
  const same = (a, b) => T.plain(a).replace(/\s+/g, " ").trim().toLowerCase() === T.plain(b).replace(/\s+/g, " ").trim().toLowerCase();
  const leadOfPhone = async (phone) => {
    const k = last9(phone);
    if (k.length !== 9) return null;
    const rows = (await db.collection("leads").get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => last9(l.phone) === k);
    const open = (l) => l.status !== "lost" && !l.converted_order_id;
    rows.sort((a, b) => Number(open(b)) - Number(open(a)) || String(b.created_at || "").localeCompare(String(a.created_at || "")));
    return rows[0] || null;
  };
  const onPhoneSms = async (meta, event, { allowed } = {}, now = Date.now()) => {
    const l4 = last4(event && event.src_number);
    if (allowed && !(await allowed(event && event.src_number))) return "not-erp-line";
    await db.collection("crm_meta").doc("sms").set({ hook_seen_at: new Date(now).toISOString() }, { merge: true });
    const to = T.smsPhone(event && event.client_number);
    const text = String((event && event.text) || "");
    const at = event && event.event_created ? new Date(Number(event.event_created) * (Number(event.event_created) < 1e12 ? 1000 : 1)).toISOString() : new Date(now).toISOString();
    if (!to) return "no-number";
    if (Number(event.direction) === 1) {
      // Ours? The latest not yet confirmed log row to this number from this line.
      const since = new Date(now - 2 * 864e5).toISOString();
      const rows = (await db.collection("sms_log").where("to", "==", to).get()).docs
        .map((d) => ({ ref: d.ref, ...d.data() }))
        .filter((r) => r.ok && !r.phone_at && r.at >= since && (!l4 || r.line === l4))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const hit = rows.find((r) => same(r.text, text)) || rows[0];
      if (hit) {
        await hit.ref.set({ phone_at: at }, { merge: true });
        if (hit.kind === "accepted" && hit.order_id) await markOrder(hit.order_id, { phone: "sent" });
        if (hit.activity_id) await db.collection("lead_activities").doc(hit.activity_id).set({ sms_phone: "sent", sms_phone_at: at }, { merge: true }).catch(() => undefined);
        return "confirmed";
      }
      // Sent by hand from the phone: on the lead's timeline too.
      if (contacts && (await contacts.of(to).catch(() => null))) return "contact";
      const lead = await leadOfPhone(to);
      if (!lead) return "no-lead";
      const s = await staffOfLine(l4);
      await db.collection("lead_activities").add({ lead_id: lead.id, text: `✉️ SMS (telefondan) — ${s ? s.full_name || s.email : `…${l4}`}`, kind: "sms", sms_text: text, sms_kind: "phone", sms_ok: true, sms_phone: "sent", sms_phone_at: at, actor_email: s ? s.email : "system", actor_name: s ? s.full_name || s.email : "Mois Zvonki", created_at: at });
      return "phone-sent";
    }
    // A customer's SMS to our work line.
    if (contacts && (await contacts.of(to).catch(() => null))) return "contact";
    const lead = await leadOfPhone(to);
    if (!lead) return "no-lead";
    await db.collection("lead_activities").add({ lead_id: lead.id, text: `💬 Mijoz SMS yozdi (…${l4} raqamiga)`, kind: "sms", sms_dir: "in", sms_text: text, sms_ok: true, actor_email: "system", actor_name: "Mois Zvonki", created_at: at });
    await db.collection("leads").doc(lead.id).set({ last_contact_at: at, updated_at: new Date(now).toISOString() }, { merge: true });
    return "reply";
  };

  // SMS accepted 15+ minutes ago that no phone reported → «⚠ telefondan
  // ketmadi» on the timeline — only once phones do report (hook seen).
  const flagLate = async (now) => {
    const seen = ((await db.collection("crm_meta").doc("sms").get()).data() || {}).hook_seen_at;
    if (!seen || Date.parse(seen) < now - 7 * 864e5) return;
    const from = new Date(now - 864e5).toISOString();
    const to = new Date(now - 15 * 60e3).toISOString();
    const rows = (await db.collection("sms_log").where("at", ">=", from).get()).docs.map((d) => ({ ref: d.ref, ...d.data() }));
    for (const r of rows.filter((x) => x.ok && !x.phone_at && !x.late_flagged && x.at <= to)) {
      await r.ref.set({ late_flagged: true }, { merge: true });
      if (r.kind === "accepted" && r.order_id) await markOrder(r.order_id, { phone: "late" });
      if (r.activity_id) await db.collection("lead_activities").doc(r.activity_id).set({ sms_phone: "late" }, { merge: true }).catch(() => undefined);
    }
  };

  // Ask Mois Zvonki for «sms.message» events (an admin's key does it; the
  // call hooks stay as they are).
  const subscribe = async (url) => {
    if (!url) return;
    for (const l4 of keys.keys()) {
      try {
        await api(l4, "webhook.subscribe", { hooks: { "sms.message": url } });
        console.log(`SMS: sms.message webhook subscribed (key …${l4})`);
        return;
      } catch (err) {
        console.log(`SMS: sms.message subscribe with …${l4} failed: ${String(err.message).slice(0, 80)}`);
      }
    }
  };

  let busy = false;
  const tick = async (now = Date.now()) => {
    if (busy || !keys.size) return;
    busy = true;
    try {
      const cfg = await settings();
      if (!(await workNow(now))) return;
      await flagLate(now).catch(() => undefined);
      await tickReady(cfg, now);
      await tickDebt(cfg, now);
    } catch (err) {
      console.error("SMS tick failed", err.message);
    } finally {
      busy = false;
    }
  };
  const start = (hookUrl) => {
    if (!keys.size) {
      console.log("SMS: no MOIZVONKI_SMS_KEYS — SMS sending is off");
      return;
    }
    console.log(`SMS: Mois Zvonki keys for ${keys.size} phone(s)`);
    subscribe(hookUrl).catch(() => undefined);
    setInterval(() => tick().catch(() => undefined), 5 * 60e3);
    setInterval(() => tickOrders().catch(() => undefined), 60e3);
  };

  // ── web endpoints ──────────────────────────────────────────
  const register = (app) => {
    const { staffFromRequest } = require("./auth");
    // Lead card / order: send one SMS.
    app.post("/webhooks/sms/send", async (req, res) => {
      const who = await staffFromRequest(db, req);
      if (!who) return res.status(403).json({ error: "Kirish kerak" });
      const perm = (m) => who.role === "admin" || Boolean(who.staff?.permissions?.[m]?.edit);
      const b = req.body || {};
      const text = String(b.text || "").slice(0, 640);
      let lead = null;
      let orderId = null;
      let fallback = null;
      if (b.lead_id) {
        const s = await db.collection("leads").doc(String(b.lead_id)).get();
        if (!s.exists) return res.status(404).json({ error: "Lid topilmadi" });
        lead = { id: s.id, ...s.data() };
        const mine = !lead.assigned_to_email || String(lead.assigned_to_email).toLowerCase() === who.email;
        if (!perm("leads") || (who.role !== "admin" && !mine)) return res.status(403).json({ error: "Bu lidga SMS yuborishga ruxsat yo'q" });
        fallback = lead.assigned_to_email ? (await staffAll()).find((s) => s.email === String(lead.assigned_to_email).toLowerCase()) : null;
      } else if (b.order_id) {
        if (!perm("orders")) return res.status(403).json({ error: "Ruxsat yo'q" });
        const s = await db.collection("orders").doc(String(b.order_id)).get();
        if (!s.exists) return res.status(404).json({ error: "Buyurtma topilmadi" });
        orderId = s.id;
        fallback = await staffByName(s.data().manager_name);
      } else return res.status(400).json({ error: "Lid yoki buyurtma ko'rsatilmagan" });
      const me = (await staffAll()).find((s) => s.email === who.email);
      // The lead's mas'ul's (the order manager's) phone first — the owner,
      // 2026-12-16: «mas'ul kim belgilangan bo'lsa o'shandan ketsin»; else the sender's own.
      const line = lineOfStaff(fallback) || lineOfStaff(me);
      const to = lead ? lead.phone : String(b.phone || "");
      const r = await send({ line, to, text, kind: "manual", lead, orderId, by: { email: who.email, name: who.name } });
      res.status(r.ok ? 200 : 400).json(r);
    });

    // The settings page's «sinov SMS»: the typed text with sample values.
    app.post("/webhooks/sms/test", async (req, res) => {
      const who = await staffFromRequest(db, req);
      if (!who || who.role !== "admin") return res.status(403).json({ error: "Faqat admin" });
      const b = req.body || {};
      const line = keys.has(String(b.line || "")) ? String(b.line) : [...keys.keys()][0] || "";
      const r = await send({ line, to: String(b.phone || ""), text: String(b.text || "").slice(0, 640), kind: "test", by: { email: who.email, name: who.name } });
      res.status(r.ok ? 200 : 400).json(r);
    });

    // Who would send, today's count — for the modal; admins also get every phone.
    app.get("/webhooks/sms/status", async (req, res) => {
      const who = await staffFromRequest(db, req);
      if (!who) return res.status(403).json({ error: "Kirish kerak" });
      const cfg = await settings();
      const day = dayOf(Date.now());
      const counts = ((await db.collection("sms_days").doc(day).get()).data() || {}).lines || {};
      const staff = await staffAll();
      const me = staff.find((s) => s.email === who.email);
      const out = { cap: cfg.daily_cap, mine: null, phones: null, month: null };
      const myLine = lineOfStaff(me);
      if (myLine) out.mine = { line: myLine, today: Number(counts[myLine] || 0) };
      // Which phone a lead's SMS would go from: its mas'ul's, else the caller's.
      if (req.query.lead_id) {
        const ls = await db.collection("leads").doc(String(req.query.lead_id)).get();
        const owner = ls.exists && ls.data().assigned_to_email ? staff.find((x) => x.email === String(ls.data().assigned_to_email).toLowerCase()) : null;
        const l4 = lineOfStaff(owner) || myLine;
        const s4 = l4 ? (lineOfStaff(owner) ? owner : me) : null;
        out.from = l4 ? { line: l4, name: s4 ? s4.full_name || s4.email : "", today: Number(counts[l4] || 0), mine: s4 === me } : null;
      }
      if (who.role === "admin") {
        // Check each key once in 10 minutes with a harmless read.
        if (Date.now() - keyCheck.at > 10 * 60e3) {
          const v = {};
          for (const l4 of keys.keys()) {
            try { await api(l4, "calls.get_sms_templates"); v[l4] = "ok"; } catch (err) { v[l4] = err.message; }
          }
          keyCheck = { at: Date.now(), v };
        }
        const lines = new Set([...keys.keys(), ...staff.map((s) => last4(s.phone)).filter((l) => l.length === 4 && s_isSeller(staff, l))]);
        out.phones = [...lines].map((l4) => {
          const s = staff.find((x) => last4(x.phone) === l4);
          return { line: l4, name: s ? s.full_name || s.email : "", key: keys.has(l4), check: keys.has(l4) ? keyCheck.v[l4] || "" : "", today: Number(counts[l4] || 0) };
        });
        out.month = (await db.collection("sms_months").doc(day.slice(0, 7)).get()).data() || {};
      }
      res.json(out);
    });
  };

  return { register, start, tick, tickOrders, send, learn, autoNoAnswer, lineOfStaff, parseKeys, onPhoneSms, flagLate };
}

// Sellers' phones show in the list even without a key (to say «no key»).
function s_isSeller(staff, l4) {
  const s = staff.find((x) => last4(x.phone) === l4);
  return Boolean(s && (s.position === "sales" || s.report_manager_id));
}

module.exports = { create, parseKeys };
