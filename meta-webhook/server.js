// Standalone Meta (Facebook/Instagram) Lead Ads webhook receiver.
//
// Runs as its own always-on process on the VPS (see
// deploy/meta-webhook.service), independent of the static frontend and
// of Firebase Cloud Functions — it talks to Firestore directly with the
// Admin SDK, which needs a service account key but does NOT need the
// Blaze billing plan (that's only required for Cloud Functions/Storage).
//
// Flow: Meta calls GET once to verify this URL, then POST every time a
// person submits a Lead Ads form. The POST body only carries IDs
// (leadgen_id, form_id, ad_id, ...) — the actual answers are fetched
// separately from the Graph API using the Page access token.
const express = require("express");
const crypto = require("crypto");
const { initializeApp, cert } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const PORT = process.env.PORT || 8081;
const VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || "";
const APP_SECRET = process.env.META_APP_SECRET || "";
const PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN || "";
const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v19.0";
const SERVICE_ACCOUNT_PATH = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "./service-account.json";

if (!VERIFY_TOKEN || !APP_SECRET || !PAGE_ACCESS_TOKEN) {
  console.error(
    "META_VERIFY_TOKEN / META_APP_SECRET / META_PAGE_ACCESS_TOKEN not set — webhook cannot verify or fetch leads yet.",
  );
}

// Mois Zvonki (telephony/call-recording) integration — see the
// "Mois Zvonki" section further down. Independent of the Meta config
// above; simply skips itself until all four are set.
const MOIZVONKI_DOMAIN = process.env.MOIZVONKI_DOMAIN || "";
const MOIZVONKI_USER_EMAIL = process.env.MOIZVONKI_USER_EMAIL || "";
const MOIZVONKI_API_KEY = process.env.MOIZVONKI_API_KEY || "";
const MOIZVONKI_WEBHOOK_TOKEN = process.env.MOIZVONKI_WEBHOOK_TOKEN || "";
const MOIZVONKI_CALLBACK_BASE = process.env.MOIZVONKI_CALLBACK_BASE || "https://printvodiy.uz";
const MOIZVONKI_CONFIGURED = Boolean(
  MOIZVONKI_DOMAIN && MOIZVONKI_USER_EMAIL && MOIZVONKI_API_KEY && MOIZVONKI_WEBHOOK_TOKEN,
);
if (!MOIZVONKI_CONFIGURED) {
  console.log("MOIZVONKI_* env not fully set — call webhook not subscribed yet.");
}

initializeApp({ credential: cert(require(SERVICE_ACCOUNT_PATH)) });
const db = getFirestore();
// Phone notifications alongside the Telegram ones — see push.js.
require("./push").init(db);
const ai = require("./ai");

const app = express();
// Keep the raw body around (needed to check Meta's signature) while
// still parsing JSON for convenience.
const jsonBody = express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } });
// The site's form (siteLeads.js) may carry a logo file: it parses its own
// larger body.
app.use((req, res, next) => (req.path === "/webhooks/site-lead" ? next() : jsonBody(req, res, next)));

// HR agent (attendance reminders / late notices) — see hr.js — and the
// Telegram "Hisobchi" Q&A bot — see assistant.js. Both use the same bot.
// Work group with Topics — see groups.js — routes every agent to its own topic.
const reportChannel = (process.env.ASSISTANT_CHAT_IDS || "").split(",")[0].trim();
const groups = process.env.TELEGRAM_BOT_TOKEN ? require("./groups").create(db, { fallbackChatId: reportChannel }) : null;
if (groups) groups.register(app);
// «✅ Qabul qildim» on new internet leads — see leadClaim.js.
const claims = require("./leadClaim").create(db, { route: groups ? groups.route : null, salesTargets: groups ? groups.salesTargets : null, managersTarget: groups ? groups.managersTarget : null });
// Kompaniya sayti (website/) → ariza → Sotuv topic — see siteLeads.js.
require("./siteLeads").create(db, { route: groups ? groups.route : null, claims }).register(app);
const hr = groups ? require("./hr").create(db, { route: groups.route }) : null;
if (hr) hr.register(app);
// Marketolog agent — see marketing.js; answers in the Marketing topic.
const marketing = groups ? require("./marketing").create(db, { route: groups.route }) : null;
if (marketing) marketing.register(app);
// Bosh agent — see chief.js; daily brief and proposals in its own topic.
const chief = marketing ? require("./chief").create(db, { route: groups.route, analytics: marketing.analytics }) : null;
if (chief) chief.register(app);
// Task notifications in employees' private chats — see tasks.js.
const tasks = process.env.TELEGRAM_BOT_TOKEN ? require("./tasks").create(db) : null;
// KPI reports to managers when a month is approved — see bonus.js.
const bonus = process.env.TELEGRAM_BOT_TOKEN ? require("./bonus").create(db) : null;
// KPI sums (sales, money in) per manager, live — see salesKpi.js.
const salesKpi = require("./salesKpi").create(db, { notify: Boolean(process.env.TELEGRAM_BOT_TOKEN) });
// Darslik → Mahsulot qo'llanmasi: live facts per product family (guideFacts.js).
const guideFacts = require("./guideFacts").create(db);
// amoCRM, read only — see amocrm.js; feeds the "amoCRM tahlil" tab.
const amocrm = require("./amocrm").create(db, { notify: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null });
// ERP lead tasks → KPI numbers (erp_tasks) and, once the ERP is main, the
// daily task / lead messages (erpTasks.js).
const erpTasks = require("./erpTasks").create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null });
// Kontaktlar — numbers that are not leads (contacts.js).
const crmContacts = require("./contacts").create(db);
// Only the work lines reach the ERP (callLines.js; Sozlamalar → «ERP'ga tushadigan liniyalar»).
const callLines = require("./callLines").create(db);
// «Jamoada o'rningiz — bu hafta» on the main Bosh sahifa (salesRank.js).
const salesRank = require("./salesRank").create(db, { contacts: crmContacts });
// Missed calls, 09:30 and 19:00 notices from ERP data once the amoCRM sync is off (erpDaily.js).
const erpDaily = require("./erpDaily").create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null, managersTarget: groups ? groups.managersTarget : null, contacts: crmContacts });
// amoCRM's open deals → ERP leads, started by the owner from the app (amoImport.js).
require("./amoImport").create(db, { amo: amocrm }).register(app);
// Mijozlar bazasi: amoCRM's closed deals (by the owner from the app) and the
// ERP's lost leads, one doc per phone (crmBase.js).
const crmBase = require("./crmBase").create(db, { amo: amocrm });
crmBase.register(app);
// «Ertadan ERP bo'yicha»: amoCRM's open tasks into the ERP, old leads closed
// (switchover.js; the owner starts it from the app).
require("./switchover").create(db, { amo: amocrm }).register(app);
// «Is there a lead with this phone?» for managers, who may read only their
// own leads (phoneLeads.js).
require("./phoneLeads").create(db).register(app);
// Targetolog — Meta ads with marketolog → admin approval; see targetolog.js.
const targetolog = groups ? require("./targetolog").create(db, { route: groups.route }) : null;
// Marketolog video tahlili — see content.js (bot + site upload).
const content = require("./content").create(db);
content.register(app);
// Offer photos, kept as uploaded on the VPS (photos.js).
require("./photos").register(app, { db });
// A wrong sign-in on the ERP page → the admins in Telegram (loginAlert.js).
require("./loginAlert").create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null }).register(app);
// Eski mijozlarga qo'ng'iroq: each sales manager's daily list (recall.js).
let reorder = null;
const recall = process.env.TELEGRAM_BOT_TOKEN ? require("./recall").create(db, { onMark: () => reorder && reorder.soon() }) : null;
// «Qayta buyurtma» page's lists (reorder.js).
if (recall) reorder = require("./reorder").create(db, { load: recall.load, gapDays: recall.gapDays });
// Qarz undirish: each sales manager's debts, daily (debts.js).
const debts = recall ? require("./debts").create(db, { team: () => recall.managers("debts"), admins: recall.admins }) : null;
// ERP lead tasks → Telegram reminders with buttons (leadTaskBot.js).
const leadTasks = process.env.TELEGRAM_BOT_TOKEN ? require("./leadTaskBot").create(db) : null;
// «Zadacha kechikdi — vazifalar foizi tushdi» to the seller and the owner (taskLate.js).
const taskLate = require("./taskLate").create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null });
// A new lead's first task counted fairly + «qabul qilinmadi» to the admins (firstTask.js).
const firstTask = require("./firstTask");
// SMS from the managers' own phones through Mois Zvonki (sms.js).
const sms = require("./sms").create(db, { domain: MOIZVONKI_DOMAIN, keysRaw: process.env.MOIZVONKI_SMS_KEYS || "", contacts: crmContacts, firstTask });
sms.register(app);
const unclaimed = firstTask.create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null });
// AI ROP: 10 calls reviewed every evening, summary to the admins at 20:00 (callRop.js).
const aiRop = require("./callRop").create(db, { telegram: process.env.TELEGRAM_BOT_TOKEN ? require("./telegram").telegram : null });
// The portfolio channel: a video for the owner to approve at 17:30 (portfolio.js).
const portfolio = process.env.TELEGRAM_BOT_TOKEN && process.env.PORTFOLIO !== "off" ? require("./portfolio").create(db) : null;
const assistant = require("./assistant").register(app, db, hr, groups, marketing, chief, tasks, targetolog, content, recall, debts, amocrm, claims, leadTasks, portfolio);
const { ERP_LEADS_ON, slugify, findByPhone: findByPhoneIn, createLead, startLead, healLeadCounter } = require("./leads");
const { pickOpenLead, callStaffEmail, matchStaff, dueIn, needsCallback, normalizePhone: normalizeCallPhone, talkedSeconds, tasksDoneByTalk, talkLabel, acceptByCall } = require("./callLeads");
// Calls open ERP leads (the ERP's CRM, phase 2) on their own switch, so the
// Meta form and Instagram leads keep going to the managers as before.
// ERP_CALL_LEADS=off turns it off.
const CALL_LEADS_ON = ERP_LEADS_ON || process.env.ERP_CALL_LEADS !== "off";
// Instagram Direct agent — see instagram.js. Its webhooks arrive on the
// same Meta callback below (object "instagram").
const instagram = require("./instagram").create(db, {
  graphVersion: GRAPH_VERSION,
  pageToken: PAGE_ACCESS_TOKEN,
  appSecret: APP_SECRET,
  verifyToken: VERIFY_TOKEN,
  callbackBase: process.env.META_CALLBACK_BASE || "https://printvodiy.uz",
  route: groups ? groups.route : null,
  claims,
});
instagram.register(app);

const fieldValue = (fieldData, ...names) => {
  for (const f of fieldData || []) {
    if (names.includes((f.name || "").toLowerCase())) return (f.values || [])[0] || "";
  }
  return "";
};

// Best-effort — a failed name lookup should never block lead creation.
// A form's questions (key → label, choice key → text), cached per form —
// so the lead message shows the answers as the customer filled them.
const formQuestions = new Map();
const { metaLeadText, leadFields } = require("./leadText");
// The lead card's «Mahsulot turi» choices (src/lib/crm.ts PRODUCT_TYPES).
const PRODUCT_TYPES = [
  "Futbolka", "Kepka", "Kombo yozuv", "Flayer", "Buklet", "Liflet", "Ruchka", "Soft tach ruchka", "Sensor ruchka", "Kubarik",
  "Bloknot", "Koja bloknot", "Paket A4", "Paket A5", "Paket A2", "Bokal", "Soft tach bokal", "Soat", "Fartuk",
  "Ish stoli bayrog'i", "Sayohat bayrog'i", "Parus", "Roll-ap", "Pauchok", "Beydjik", "Finka standart", "Finka Lux",
  "Futbolka Amina", "Futbolka Status", "Futbolka Basico", "Rangli futbolka", "Gift Box", "Sayohat yostiqchasi",
  "Vizitka oddiy", "Vizitka Lux", "Sviter", "Xudi", "Kamzul", "Shopper", "Stiker pak", "Papka", "Doorhanger",
  "Kombo bloknot ruchka", "Standart set", "Ideal set", "Premium set",
];
const graphQuestions = async (formId) => {
  if (!formId) return [];
  if (formQuestions.has(formId)) return formQuestions.get(formId);
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${formId}?fields=questions&access_token=${PAGE_ACCESS_TOKEN}`);
    const data = await res.json();
    const qs = Array.isArray(data.questions) ? data.questions : [];
    formQuestions.set(formId, qs);
    return qs;
  } catch {
    return [];
  }
};

const graphName = async (id) => {
  if (!id) return "";
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${id}?fields=name&access_token=${PAGE_ACCESS_TOKEN}`);
    const data = await res.json();
    return data.name || "";
  } catch {
    return "";
  }
};

// A Facebook/Instagram form lead → an ERP lead. Comes from the webhook or
// from leadPoll.js (the server reads the forms every 3 minutes, because
// Meta did not deliver the webhook, 2026-11-13); `prefetched` is the lead
// as the poll read it. meta_leads/{leadgenId} makes sure it is taken once.
const ingestLead = async (leadgenId, formId, adId, campaignId, adSetId, prefetched = null, via = "webhook") => {
  if (!ERP_LEADS_ON) {
    console.log(`Meta lead ${leadgenId} skipped: ERP leads are off (sales run in amoCRM)`);
    return;
  }
  let lead = prefetched;
  if (!lead) {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${leadgenId}?access_token=${PAGE_ACCESS_TOKEN}`);
    lead = await res.json();
    if (lead.error) {
      console.error("Graph API lead fetch failed", lead.error);
      return;
    }
  }
  try {
    await db.collection("meta_leads").doc(String(leadgenId)).create({ via, form_id: formId || lead.form_id || "", at: new Date().toISOString() });
  } catch {
    return; // already taken (the webhook and the poll both saw it)
  }

  const fieldData = lead.field_data || [];
  formId = formId || lead.form_id;
  const questions = await graphQuestions(formId);
  // The customer's portrait as the form was filled (name, brand, place,
  // quantity, product … — leadText.js leadFields).
  const portrait = leadFields(fieldData, questions, PRODUCT_TYPES);
  const fullName =
    fieldValue(fieldData, "full_name") ||
    [fieldValue(fieldData, "first_name"), fieldValue(fieldData, "last_name")].filter(Boolean).join(" ") ||
    portrait.full_name ||
    "Noma'lum";
  const phone = fieldValue(fieldData, "phone_number", "phone") || portrait.phone || "";
  const telegram = (fieldData.find((f) => (f.name || "").toLowerCase().includes("telegram"))?.values || [])[0] || portrait.telegram || "";

  const [campaignName, adSetName, adName, formName] = await Promise.all([
    lead.campaign_name || graphName(campaignId || lead.campaign_id),
    lead.adset_name || graphName(adSetId || lead.adset_id),
    lead.ad_name || graphName(adId || lead.ad_id),
    lead.form_name || graphName(formId || lead.form_id),
  ]);
  campaignId = campaignId || lead.campaign_id;
  adSetId = adSetId || lead.adset_id;
  adId = adId || lead.ad_id;

  const source = lead.platform === "ig" ? "Instagram Target" : "Facebook Lead Ads";
  const { full_name: _n, phone: _p, telegram: _t, ...portraitFields } = portrait;
  const created = await createLead(db, {
    ...portraitFields,
    full_name: fullName,
    phone,
    telegram,
    source,
    campaign_name: campaignName,
    campaign_id: campaignId || "",
    ad_set_name: adSetName,
    ad_set_id: adSetId || "",
    ad_name: adName,
    ad_id: adId || "",
    form_name: formName,
    form_id: formId || "",
  });
  const { lead_number } = created;
  await db.collection("meta_leads").doc(String(leadgenId)).set({ lead_id: created.id }, { merge: true }).catch(() => {});
  const owner = await startLead(db, { id: created.id, full_name: fullName }, { text: `Lid ochildi — ${source}${formName ? ` («${formName}»)` : ""}`, actor: "Meta forma", assign: true });
  // Unassigned: the managers see it with «✅ Qabul qildim» (leadClaim.js).
  // The owner's format (2026-11-26): form name, every answer as filled,
  // source, time — then the LID and the «✅ Qabul qildim» button (leadClaim.js).
  if (!owner)
    await claims.announce(
      created.id,
      metaLeadText({
        formName,
        fieldData,
        questions,
        platform: lead.platform,
        createdTime: lead.created_time,
        leadNumber: created.lead_number,
        campaignName,
        adName,
        url: "https://printvodiy.uz/leads",
      }),
    );

  if (campaignName) {
    await db
      .collection("lead_campaigns")
      .doc(campaignId || slugify(campaignName))
      .set({ name: campaignName, campaign_id: campaignId || "" }, { merge: true });
  }

  console.log(`Lead ingested: ${lead_number} (${fullName}, ${phone}) → ${owner ? owner.name : "unassigned"}`);
};

// Meta's one-time subscription handshake.
app.get("/webhooks/meta-leads", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === VERIFY_TOKEN) {
    res.status(200).send(req.query["hub.challenge"]);
  } else {
    res.sendStatus(403);
  }
});

// Every actual leadgen notification.
app.post("/webhooks/meta-leads", async (req, res) => {
  const signature = req.get("x-hub-signature-256") || "";
  const expected =
    "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(req.rawBody || Buffer.alloc(0)).digest("hex");
  if (!signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.sendStatus(401);
  }

  // Ack immediately — Meta expects a fast 200, and retries on timeout.
  res.sendStatus(200);

  if (req.body && req.body.object === "instagram") {
    if (ai.on("instagram")) instagram.handleWebhook(req.body);
    return;
  }
  // Facebook Page Messenger (object "page", entry.messaging) — the same
  // agent as Instagram Direct; the Page's leadgen changes go on below.
  if (req.body && req.body.object === "page" && (req.body.entry || []).some((e) => (e.messaging || []).length)) {
    if (ai.on("instagram")) instagram.handleWebhook(req.body);
  }

  try {
    for (const entry of req.body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "leadgen") continue;
        const v = change.value || {};
        await ingestLead(v.leadgen_id, v.form_id, v.ad_id, v.campaign_id, v.adgroup_id);
      }
    }
  } catch (err) {
    console.error("Failed to process leadgen webhook", err);
  }
});

app.get("/webhooks/meta-leads/health", (_req, res) => res.json({ ok: true }));

// ── Mois Zvonki (call recording / telephony) ─────────────────────────
// Opposite shape from the Meta integration above: Mois Zvonki exposes its
// own REST API (https://www.moizvonki.ru/guide/api/) that we call both to
// register a webhook subscription (once, on boot) and — unlike Meta — it
// then pushes every call.start/answer/finish event to us as plain POST
// JSON with no signature, so the subscribed URL carries a shared-secret
// query token instead.

const moizvonkiCall = async (action, params = {}) => {
  const res = await fetch(`https://${MOIZVONKI_DOMAIN}/api/v1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_name: MOIZVONKI_USER_EMAIL, api_key: MOIZVONKI_API_KEY, action, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mois Zvonki API xatosi (${action}): ${JSON.stringify(data)}`);
  return data;
};

const findByPhone = (collection, phone) => findByPhoneIn(db, collection, phone);

const formatCallDuration = (seconds) => {
  const s = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m} daq ${r} son` : `${r} soniya`;
};

const handleCallFinish = async (event) => {
  const {
    direction,
    client_number: clientNumber,
    client_name: clientName,
    start_time: startTime,
    answer_time: answerTime,
    end_time: endTime,
    duration,
    answered,
  } = event || {};
  // Confirmed from live call.finish events: the link arrives in
  // `recording` (an .aac URL), empty for unanswered calls.
  const recording = event?.recording || "";

  // A line not in the list (a manager's personal number) is not the ERP's:
  // nothing is read or written, only counted (callLines.js).
  if (!(await callLines.allowed(event?.src_number))) {
    const l4 = await callLines.skip(event?.src_number);
    console.log(`Call skipped: line …${l4} is not an ERP line`);
    return;
  }

  const now = new Date().toISOString();
  const isIncoming = direction !== 1;
  const directionLabel = isIncoming ? "Kiruvchi" : "Chiquvchi";
  const answeredLabel = answered ? "javob berildi" : "javob berilmadi";
  const durationLabel = formatCallDuration(duration);

  // Kontaktlar (contacts.js): the office, staff, suppliers, personal numbers
  // — not leads: no lead is opened or touched, no task, just the call.
  const contact = await crmContacts.of(clientNumber).catch(() => null);

  // The caller's open lead (callLeads.js); a customer by phone for the name.
  const leadsAll = contact ? [] : (await db.collection("leads").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const target = normalizeCallPhone(clientNumber);
  const orderStatus = {};
  for (const l of leadsAll) {
    if (!l.converted_order_id || normalizeCallPhone(l.phone) !== target) continue;
    const o = await db.collection("orders").doc(l.converted_order_id).get();
    if (o.exists) orderStatus[l.converted_order_id] = o.data().status;
  }
  let lead = pickOpenLead(leadsAll, clientNumber, orderStatus);
  const customer = await findByPhone("customers", clientNumber);

  // Who took or made the call, when Mois Zvonki says so.
  const staffEmail = callStaffEmail(event);
  // Matched by callLeads.matchStaff (e-mail, «Mois Zvonki akkaunti», phone, name).
  const staffAll = (await db.collection("staff").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const who = matchStaff(event, staffAll);
  const staffLogin = who ? who.id : "";
  const staffName = who ? who.full_name || who.id : "";
  const actor = { email: staffName ? staffLogin : "system", name: staffName || "Mois Zvonki" };

  // An incoming call with no open lead is a new enquiry — a new lead
  // (a repeat customer too), given to whoever took the call.
  if (CALL_LEADS_ON && !contact && !lead && isIncoming && target.length === 9) {
    const name = customer ? [customer.first_name, customer.last_name].filter(Boolean).join(" ") || customer.company || "" : clientName || "";
    const fields = {
      full_name: name || "Noma'lum (qo'ng'iroq)",
      brand: customer?.company || "",
      phone: clientNumber || "",
      source: "Telefon",
      customer_type: customer ? "Doimiy mijoz" : "Yangi mijoz",
      assigned_to_email: staffLogin,
      assigned_to_name: staffName,
      product_types: [],
      tags: [],
    };
    const created = await createLead(db, fields, "telefon");
    lead = { ...fields, ...created, status: "new" };
    await db.collection("lead_activities").add({ lead_id: lead.id, text: `Lid ochildi — kiruvchi qo'ng'iroqdan${customer ? " (avvalgi mijoz)" : ""}`, actor_email: actor.email, actor_name: actor.name, created_at: now });
    if (answered) await startLead(db, lead, { text: "Zadacha qo'yildi: qayta aloqa — ertaga", minutes: 24 * 60, type: "follow_up", note: "Qo'ng'iroqdan keyingi qadam: narx/maket yuborish yoki qayta qo'ng'iroq", actor: "Mois Zvonki" });
    console.log(`Call created new lead: ${created.lead_number}`);
  }

  await db.collection("calls").add({
    lead_id: lead ? lead.id : null,
    customer_id: customer ? customer.id : null,
    phone: clientNumber || "",
    client_name: clientName || "",
    direction: isIncoming ? "in" : "out",
    answered: Boolean(answered),
    duration_seconds: Number(duration) || 0,
    recording_url: recording || "",
    start_time: startTime ? new Date(startTime * 1000).toISOString() : null,
    answer_time: answerTime ? new Date(answerTime * 1000).toISOString() : null,
    end_time: endTime ? new Date(endTime * 1000).toISOString() : null,
    staff_email: staffLogin,
    // Which Mois Zvonki account it was, matched or not — to link the rest.
    mz_account: staffEmail || String(event?.user_name || ""),
    mz_src: normalizeCallPhone(event?.src_number),
    contact: contact ? { id: contact.id, name: contact.name, type: contact.type } : null,
    // The event's field names (no values) — to see which one names the employee.
    event_keys: Object.keys(event || {}).sort(),
    created_at: now,
  });

  if (contact) {
    const { FieldValue } = require("firebase-admin/firestore");
    await db.collection("crm_contacts").doc(contact.id).update({ calls_count: FieldValue.increment(1), last_call_at: now }).catch(() => undefined);
  }

  if (lead) {
    await db.collection("lead_activities").add({
      lead_id: lead.id,
      text: `📞 ${directionLabel} qo'ng'iroq — ${durationLabel}, ${answeredLabel}`,
      actor_email: actor.email,
      actor_name: actor.name,
      created_at: now,
      kind: "call",
      call_direction: isIncoming ? "in" : "out",
      call_answered: Boolean(answered),
      call_duration_seconds: Number(duration) || 0,
      call_recording_url: recording || "",
    });
    const patch = { last_contact_at: now, updated_at: now };
    // Nobody's lead yet: it goes to whoever took the call.
    if (!lead.assigned_to_email && staffLogin) Object.assign(patch, { assigned_to_email: staffLogin, assigned_to_name: staffName });
    // An answered call (in or out) on a «Yangi» lead → «Qabul qilindi».
    const accept = CALL_LEADS_ON ? acceptByCall(lead, event, staffLogin ? { email: staffLogin, name: staffName } : null, now) : null;
    if (accept) Object.assign(patch, accept);
    await db.collection("leads").doc(lead.id).update(patch);
    if (accept) {
      const by = patch.assigned_to_name || lead.assigned_to_name || staffName || "";
      await db.collection("lead_activities").add({ lead_id: lead.id, text: `✅ Qabul qilindi — ${isIncoming ? "kiruvchi" : "chiquvchi"} qo'ng'iroqda gaplashildi${by ? ` (${by})` : ""}`, actor_email: actor.email, actor_name: actor.name, created_at: now });
      const owner = patch.assigned_to_email || lead.assigned_to_email;
      if (owner) {
        const ownerName = patch.assigned_to_name || lead.assigned_to_name || owner;
        const open = await db.collection("lead_tasks").where("lead_id", "==", lead.id).get();
        for (const d of open.docs) {
          const t = d.data();
          // Taken by this call: a fresh time, so closing it now isn't late (firstTask.js).
          if (t.status === "open" && !t.assigned_to_email) await d.ref.update({ assigned_to_email: owner, assigned_to_name: ownerName, ...firstTask.takePatch(t, Date.now(), await firstTask.loadHolidays(db)) });
        }
      }
      // The lead's Telegram messages with «✅ Qabul qildim» say who took it.
      if (by) await claims.markTaken(lead.id, by, now).catch(() => undefined);
    }

    // A real talk (30 s+, in or out) does the lead's call tasks due by
    // today; if nothing stays open, «Qayta aloqa» tomorrow 10:00 (step 3).
    const talked = talkedSeconds(event);
    if (CALL_LEADS_ON && talked > 0) {
      const all = (await db.collection("lead_tasks").where("lead_id", "==", lead.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const closing = tasksDoneByTalk(all, talked);
      if (closing.length) {
        const result = `📞 Gaplashildi (${talkLabel(talked)}) — ${isIncoming ? "kiruvchi" : "chiquvchi"} qo'ng'iroq`;
        for (const t of closing) {
          await db.collection("lead_tasks").doc(t.id).update({ status: "done", completed_at: now, result });
          await db.collection("lead_activities").add({ lead_id: lead.id, text: `Zadacha bajarildi: ${t.type === "follow_up" ? "Qayta aloqa" : "Qo'ng'iroq qilish"} — natija: ${result}`, actor_email: actor.email, actor_name: actor.name, created_at: now });
        }
        const stillOpen = all.some((t) => t.status === "open" && !closing.includes(t));
        if (!stillOpen) {
          const tomorrow = new Date(Date.now() + 5 * 3600e3 + 864e5).toISOString().slice(0, 10);
          const owner = { email: patch.assigned_to_email || lead.assigned_to_email || staffLogin, name: patch.assigned_to_name || lead.assigned_to_name || staffName };
          await db.collection("lead_tasks").add({ lead_id: lead.id, lead_name: lead.full_name || "", type: "follow_up", due_date: tomorrow, due_time: "10:00", assigned_to_email: owner.email, assigned_to_name: owner.name, note: "Gaplashilgandan keyin: narx / maket yuborish yoki qayta qo'ng'iroq", status: "open", completed_at: null, created_at: now });
          await db.collection("lead_activities").add({ lead_id: lead.id, text: `Zadacha qo'yildi: Qayta aloqa — ${tomorrow} 10:00`, actor_email: "system", actor_name: "Mois Zvonki", created_at: now });
        }
      }
    }

    // 2026-12-22 (owner): an outgoing call to the lead counts as the first
    // call even when nobody answers (or it was short) — the caller's open
    // «Yangi lid — qo'ng'iroq qiling» task is done; if nothing else stays
    // open, a call in 2 hours (like the «📵 Javob bermadi» button).
    if (CALL_LEADS_ON && !isIncoming && talked === 0 && staffLogin) {
      const all = (await db.collection("lead_tasks").where("lead_id", "==", lead.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const closing = firstTask.firstTasksDoneByCall(all, staffLogin);
      if (closing.length) {
        const result = answered ? "📞 Qo'ng'iroq qilindi — qisqa suhbat" : "📵 Qo'ng'iroq qilindi — javob bermadi";
        for (const t of closing) {
          await db.collection("lead_tasks").doc(t.id).update({ status: "done", completed_at: now, result, done_by_call: true });
          await db.collection("lead_activities").add({ lead_id: lead.id, text: `Zadacha bajarildi: Qo'ng'iroq qilish — natija: ${result}`, actor_email: actor.email, actor_name: actor.name, created_at: now });
        }
        const stillOpen = all.some((t) => t.status === "open" && !closing.includes(t));
        if (!stillOpen) {
          const slot = require("./leadTaskBot").nextCallSlot(Date.now(), 120);
          await db.collection("lead_tasks").add({ lead_id: lead.id, lead_name: lead.full_name || "", type: "call", due_date: slot.due_date, due_time: slot.due_time, assigned_to_email: staffLogin, assigned_to_name: staffName || staffLogin, note: "Javob bermagan edi — yana qo'ng'iroq qiling", status: "open", completed_at: null, created_at: now });
          await db.collection("lead_activities").add({ lead_id: lead.id, text: `Zadacha qo'yildi: Qo'ng'iroq qilish — ${slot.due_date} ${slot.due_time}`, actor_email: "system", actor_name: "Mois Zvonki", created_at: now });
        }
      }
    }

    // An outgoing call nobody answered: the «Javob bermasa» SMS, when on (sms.js).
    if (CALL_LEADS_ON && !isIncoming && !answered) {
      const r = await sms.autoNoAnswer({ lead, srcNumber: event?.src_number }).catch((err) => `error: ${err.message}`);
      if (r === "sent" || String(r).startsWith("failed") || String(r).startsWith("error")) console.log(`SMS noanswer: ${String(r).slice(0, 80)}`);
    }

    // A missed incoming call: a call-back task in 30 minutes.
    if (CALL_LEADS_ON && isIncoming && !answered) {
      const tasksSnap = await db.collection("lead_tasks").where("lead_id", "==", lead.id).get();
      if (needsCallback(tasksSnap.docs.map((d) => d.data()))) {
        const owner = { email: patch.assigned_to_email || lead.assigned_to_email || "", name: patch.assigned_to_name || lead.assigned_to_name || "" };
        const { due_date, due_time } = firstTask.workDue(30, Date.now(), await firstTask.loadHolidays(db));
        const due = { due_date, due_time };
        await db.collection("lead_tasks").add({
          lead_id: lead.id,
          lead_name: lead.full_name || "",
          type: "call",
          ...due,
          assigned_to_email: owner.email,
          assigned_to_name: owner.name,
          note: "Javobsiz qo'ng'iroq — qayta qo'ng'iroq qiling",
          status: "open",
          completed_at: null,
          created_at: now,
        });
        await db.collection("lead_activities").add({ lead_id: lead.id, text: `Zadacha qo'yildi: Qo'ng'iroq qilish — ${due.due_date} ${due.due_time} (javobsiz qo'ng'iroq)`, actor_email: "system", actor_name: "Mois Zvonki", created_at: now });
      }
    }
  }

  console.log(
    `Call logged: ${clientNumber} (${directionLabel}, ${durationLabel})` +
      (lead ? ` -> lead ${lead.lead_number || lead.id}` : customer ? ` -> customer ${customer.id}` : " (no match)"),
  );
};

app.post("/webhooks/moizvonki-calls", async (req, res) => {
  if (!MOIZVONKI_WEBHOOK_TOKEN || req.query.token !== MOIZVONKI_WEBHOOK_TOKEN) {
    return res.sendStatus(401);
  }

  // Ack immediately, same as the Meta handler — process after responding.
  res.sendStatus(200);

  try {
    const action = req.body && req.body.webhook && req.body.webhook.action;
    const event = req.body && req.body.event;
    // An SMS the phone sent or got (sms.js): confirms ours, logs replies.
    if (action === "sms.message" && event) {
      const r = await sms.onPhoneSms(req.body.webhook, event, { allowed: (n) => callLines.allowed(n) });
      console.log(`SMS event: ${r}`);
    }
    if (action === "call.finish" && event) {
      // The line's Mois Zvonki login, for sending SMS from it (sms.js).
      await sms.learn(req.body.webhook, event).catch(() => undefined);
      await handleCallFinish(event);
    }
  } catch (err) {
    console.error("Failed to process Mois Zvonki webhook", err);
  }
});

app.get("/webhooks/moizvonki-calls/health", (_req, res) => res.json({ ok: true }));

// One-time (safe to repeat on every restart — re-subscribing just
// replaces the handler URL for the same events) registration of the
// call-finish webhook with Mois Zvonki, from the account Administrator.
const subscribeMoizvonkiWebhook = async () => {
  if (!MOIZVONKI_CONFIGURED) return;
  const url = `${MOIZVONKI_CALLBACK_BASE}/webhooks/moizvonki-calls?token=${MOIZVONKI_WEBHOOK_TOKEN}`;
  try {
    await moizvonkiCall("webhook.subscribe", {
      hooks: { "call.finish": url },
    });
    console.log("Mois Zvonki call.finish webhook subscribed:", url);
  } catch (err) {
    console.error("Mois Zvonki webhook subscribe failed", err);
  }
};

app.listen(PORT, () => {
  console.log(`Meta leads webhook listening on :${PORT}`);
  void subscribeMoizvonkiWebhook();
  void assistant.start();
  if (groups) groups.ensureTopics().catch((err) => console.error("Telegram topics check failed", err.message));
  if (hr) void hr.start();
  console.log(`AI agents on: ${ai.enabled().join(", ") || "none"}`);
  if (ai.on("instagram")) void instagram.start();
  if (marketing && ai.on("marketolog")) void marketing.start().catch((err) => console.error("Marketolog start failed", err));
  if (chief && ai.on("bosh")) void chief.start().catch((err) => console.error("Bosh agent start failed", err));
  if (tasks) tasks.start();
  if (bonus) bonus.start();
  if (recall) recall.start();
  if (reorder) reorder.start();
  // Xodimlar → «Bot unga nima bersin»: today's behaviour written once onto
  // staff that have no bot_tasks yet (botTasks.js).
  require("./botTasks")
    .migrate(db, require("./recall").PER_DAY)
    .then((n) => n && console.log(`bot_tasks: set on ${n} staff`))
    .catch((e) => console.error("bot_tasks migrate failed:", e.message));
  if (debts) debts.start();
  if (leadTasks) leadTasks.start();
  taskLate.start();
  unclaimed.start();
  aiRop.start();
  if (portfolio) portfolio.start();
  // LID counter (counters/leads) never behind the highest number in use.
  const heal = () => healLeadCounter(db).catch((e) => console.error("LID counter:", e.message));
  setTimeout(heal, 20e3);
  setInterval(heal, 10 * 60e3);
  erpTasks.start();
  erpDaily.start();
  sms.start(MOIZVONKI_WEBHOOK_TOKEN ? `${MOIZVONKI_CALLBACK_BASE}/webhooks/moizvonki-calls?token=${MOIZVONKI_WEBHOOK_TOKEN}` : "");
  salesRank.start();
  crmBase.start();
  salesKpi.start();
  guideFacts.start();
  void amocrm.start().catch((err) => console.error("amoCRM start failed", err));
  if (targetolog && ai.on("targetolog")) void targetolog.start().catch((err) => console.error("Targetolog start failed", err));
  // Facebook/Instagram form leads read from the forms every 3 min (leadPoll.js).
  require("./leadPoll").create(db, { token: PAGE_ACCESS_TOKEN, graphVersion: GRAPH_VERSION, ingest: ingestLead }).start();
  // Once: the form answers onto the form leads that came before the portrait
  // (leadPortrait.js; the owner approved, 2026-11-26).
  if (PAGE_ACCESS_TOKEN)
    setTimeout(() => {
      require("./leadPortrait")
        .backfill(db, {
          fetchLead: async (id) => (await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${id}?fields=field_data,form_id&access_token=${PAGE_ACCESS_TOKEN}`)).json(),
          questionsOf: graphQuestions,
          productTypes: PRODUCT_TYPES,
        })
        .catch((e) => console.error("Lead portrait backfill failed:", e.message));
    }, 90 * 1000);
});
