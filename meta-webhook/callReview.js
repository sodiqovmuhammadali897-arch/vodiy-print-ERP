// AI ROP — a sales head's review of recorded calls. A call's recording
// (the Mois Zvonki link on the ERP's `calls` row, recording_url) is
// turned into text (Gemini), then Claude
// scores it against the Darslik call order: Kontakt → Ramka → Ehtiyoj
// (SPIN) → Tavsiya → Narx va muddat → E'tiroz → Yopish → Keyingi qadam,
// and, like a real head of sales, says what the customer wants, at which
// moment what could have been said instead (with the time in the recording),
// what to do next and whether the deal can still be saved. Results go to
// call_reviews/{callId} (the owner reads all, a seller only their own). Every
// day 10 calls are reviewed and at 20:00 the admins get a summary
// (callRop.js; the owner, 2026-12-23, mockup «Boshla»). Also by hand:
// .github/workflows/call-review.yml → checks/callReviewRun.js. Pure.

const STEPS = [
  { key: "kontakt", title: "Kontakt", what: "salom, o'zini va kompaniyani tanishtirdi, mijozni ismi bilan atadi, gaplashishga vaqti borligini so'radi" },
  { key: "ramka", title: "Ramka", what: "suhbat qanday o'tishini aytdi: avval savollar, keyin variant va narx — mijoz rozi bo'ldi" },
  { key: "ehtiyoj", title: "Ehtiyoj (SPIN)", what: "nima uchun, nechta, qachonga, hozir qanday qilayotganini so'radi; mijoz ko'proq gapirdi" },
  { key: "tavsiya", title: "Tavsiya", what: "ehtiyojga mos aniq variant taklif qildi va nega aynan shu ekanini aytdi" },
  { key: "narx", title: "Narx va muddat", what: "narxni tavsiyadan keyin aytdi, tiraj oshsa arzonlashishini, tayyor bo'lish muddatini aytdi" },
  { key: "etiroz", title: "E'tiroz", what: "«qimmat», «o'ylab ko'raman» kabi e'tirozni tinglab, savol bilan aniqlab javob berdi" },
  { key: "yopish", title: "Yopish", what: "buyurtma yoki keyingi qadamni o'zi taklif qildi (maket, hisob, avans)" },
  { key: "keyingi", title: "Keyingi qadam", what: "aniq kelishuv bilan tugatdi: nima, qachon, kim — masalan «ertaga 11:00 da maket yuboraman»" },
];
const MIN_SEC = 90;
const DAY = 86400000;
const TZ = 5 * 3600000;

// The one habit to practise when a step is missed most (the same list as
// src/lib/aiRop.ts DRILLS).
const DRILLS = {
  kontakt: "Har qo'ng'iroqni ism, kompaniya va «gaplashishga vaqtingiz bormi?» bilan boshlang.",
  ramka: "Savoldan oldin ramka: «Avval 2-3 ta savol beraman, keyin variant va narxni aytaman, maylimi?»",
  ehtiyoj: "Narxdan oldin har doim 3 savol: nima uchun · nechta · qachonga.",
  tavsiya: "Narxdan oldin bitta aniq variant taklif qiling va nega aynan shu ekanini ayting.",
  narx: "Narxni muddat va «tiraj oshsa arzonlashadi» bilan birga ayting.",
  etiroz: "«Qimmat» desa, chegirmadan oldin so'rang: «Nimaga solishtiryapsiz?»",
  yopish: "Har suhbat oxirida o'zingiz taklif qiling: maket, hisob yoki avans.",
  keyingi: "Suhbat aniq vaqt bilan tugasin: «Ertaga soat 11 da maketni yuboraman».",
};

// ERP `calls` rows → the shape pickCalls takes. Talk time is answer → end
// (the duration field counts ringing too); contacts' calls (office, staff,
// suppliers) are not sales calls. `staffName` = Map(email → full name).
function erpCalls(rows, staffName = new Map()) {
  return (rows || [])
    .filter((c) => c.answered && !c.contact)
    .map((c) => {
      const a = Date.parse(c.answer_time || "");
      const e = Date.parse(c.end_time || "");
      const talk = Number.isFinite(a) && Number.isFinite(e) && e > a ? Math.round((e - a) / 1000) : Number(c.duration_seconds || 0);
      const email = String(c.staff_email || "").toLowerCase();
      return { id: c.id, record: c.recording_url || "", duration: talk, manager: staffName.get(email) || "", at: c.start_time || c.created_at || "", dir: c.direction || "", staff_email: email, lead_id: c.lead_id || null };
    });
}

// Which calls to review: answered, with a
// recording, 90+ s, from the last `days` days, not reviewed yet; taken in
// turn per manager so each gets some, newest first. Calls with no manager
// only fill what is left.
function pickCalls({ calls, reviewed, n = 10, now = Date.now(), days = 7 }) {
  const from = now - days * DAY;
  const fresh = calls
    .filter((c) => c.record && Number(c.duration || 0) >= MIN_SEC && !reviewed.has(c.id))
    .filter((c) => Date.parse(c.at || "") >= from)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const byManager = new Map();
  for (const c of fresh) {
    const k = c.manager || "";
    if (!byManager.has(k)) byManager.set(k, []);
    byManager.get(k).push(c);
  }
  const queues = [...byManager.entries()].filter(([k]) => k).sort((a, b) => a[0].localeCompare(b[0])).map(([, q]) => q);
  const out = [];
  while (out.length < n && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < n) out.push(q.shift());
  for (const c of byManager.get("") || []) if (out.length < n) out.push(c);
  return out;
}

// The tool Claude fills in.
const REVIEW_TOOL = {
  name: "call_review",
  description: "Sotuv qo'ng'irog'ining bahosi",
  input_schema: {
    type: "object",
    properties: {
      sales_call: { type: "boolean", description: "Bu sotuv suhbatimi (mijoz bilan buyurtma/narx haqida)? Ichki yoki texnik gap bo'lsa false." },
      topic: { type: "string", description: "Mijoz nima so'radi — bir gap" },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: { type: "string", enum: STEPS.map((s) => s.key) },
            done: { type: "string", enum: ["ha", "qisman", "yo'q", "kerak emas"] },
            note: { type: "string", description: "qisqa izoh yoki suhbatdan iqtibos" },
          },
          required: ["key", "done", "note"],
        },
      },
      score: { type: "integer", minimum: 0, maximum: 100 },
      talk_share: { type: "string", enum: ["menejer ko'p gapirdi", "teng", "mijoz ko'p gapirdi"] },
      best: { type: "string", description: "Eng yaxshi qilingan narsa — bir gap" },
      missed: { type: "string", description: "Eng muhim yetishmagan narsa — bir gap" },
      advice: { type: "string", description: "Keyingi qo'ng'iroq uchun bitta aniq maslahat, aytiladigan gap bilan" },
      outcome: { type: "string", enum: ["buyurtma kelishildi", "keyingi qadam kelishildi", "aniq kelishuv yo'q", "rad etdi"] },
      verdict: { type: "string", description: "Rahbarning xulosasi, 1-2 gap: nima bo'ldi va bitimni hali qaytarish mumkinmi" },
      customer: {
        type: "object",
        properties: {
          need: { type: "string", description: "Mijozga aslida nima kerak; suhbatdan bilinmasa «aniqlanmadi»" },
          deadline: { type: "string", description: "Qachonga kerak; bilinmasa «so'ralmadi»" },
          worry: { type: "string", description: "Nimadan xavotirda yoki nimaga ikkilanyapti; bo'lmasa «bildirmadi»" },
        },
        required: ["need", "deadline", "worry"],
      },
      moments: {
        type: "array",
        description: "Suhbatning 3-6 ta eng muhim daqiqasi, vaqt tartibida",
        items: {
          type: "object",
          properties: {
            time: { type: "string", description: "Matndagi [m:ss] vaqt, masalan 1:55" },
            kind: { type: "string", enum: ["yaxshi", "xato", "chala"] },
            title: { type: "string", description: "Qisqa sarlavha, masalan «Narxni savol bermasdan aytdi»" },
            said: { type: "string", description: "Matndan aynan aytilgan gap (qisqa)" },
            better: { type: "string", description: "Shu joyda menejer aynan qanday deyishi mumkin edi (yaxshi bo'lsa bo'sh)" },
            why: { type: "string", description: "Nega shunday — bir gap (yaxshi bo'lsa bo'sh)" },
          },
          required: ["time", "kind", "title", "said", "better", "why"],
        },
      },
      next_action: {
        type: "object",
        properties: {
          what: { type: "string", description: "Endi nima qilish kerak — bir gap" },
          when: { type: "string", enum: ["bugun", "ertaga", "shu hafta", "kerak emas"] },
          message: { type: "string", description: "Mijozga yuborish uchun tayyor qisqa xabar (ism yozmasdan); kerak bo'lmasa bo'sh" },
        },
        required: ["what", "when", "message"],
      },
      recoverable: { type: "boolean", description: "Buyurtma hali kelishilmagan, lekin to'g'ri qadam bilan qaytarsa bo'ladimi" },
      recover_reason: { type: "string", description: "Qaytarsa bo'ladigan bo'lsa 3-8 so'z sabab (ism va telefonsiz), aks holda bo'sh" },
    },
    required: ["sales_call", "topic", "steps", "score", "talk_share", "best", "missed", "advice", "outcome", "verdict", "customer", "moments", "next_action", "recoverable", "recover_reason"],
  },
};

const SYSTEM = [
  "Sen Vodiy Print (Farg'ona, poligrafiya va brendlash: paket, bloknot, futbolka, gift box va h.k.) sotuv bo'limi boshlig'isan (ROP).",
  "Senga menejerning mijoz bilan qo'ng'irog'i matni beriladi (ovozdan avtomatik yozilgan, xatolar bo'lishi mumkin; o'zbek va rus aralash). Har gap boshida [daqiqa:soniya] vaqti bor.",
  "Haqiqiy, tajribali rahbardek tahlil qil: umumiy gap emas, aniq daqiqa, aniq aytilgan so'z va o'rniga aytsa bo'ladigan tayyor gap. Menejerni kamsitma, o'rgat.",
  "Uni kompaniyaning qo'ng'iroq tartibi bo'yicha bahola. Bosqichlar:",
  ...STEPS.map((s, i) => `${i + 1}. ${s.title} — ${s.what}`),
  "Qoidalar: faqat matnda bor narsaga tayan, o'ylab topma. Bosqich vaziyatga to'g'ri kelmasa (masalan e'tiroz bo'lmagan) — «kerak emas».",
  "Ball: 100 — hamma kerakli bosqich to'liq; har tushib qolgan muhim bosqich uchun kamaytir. Qisqa, aniq, o'zbek tilida (lotin) yoz.",
  "Maslahat menejer ertaga ishlata oladigan bitta aniq gap bo'lsin.",
  "«better» va tayyor xabar jonli, sodda o'zbek tilida, telefonda aytsa bo'ladigan gap bo'lsin.",
  "Narx, chegirma, muddat, sifat kafolati yoki mahsulot xususiyatini o'ylab topma: suhbatda aytilmagan raqam yoki va'dani «better» yoki xabarga qo'shma — o'rniga savol ber yoki «namuna yuboraman» kabi qadam taklif qil.",
  "Javobingda mijozning ismi, telefoni yoki manzilini yozma; iqtibosda ham o'rniga «mijoz» yoz.",
].join("\n");

const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);

// A phone number that slipped into the review text is blanked (names are
// kept out by the prompt; prices like «1 800 000» don't match).
const PHONE = /\+?998[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}|\b(?:20|33|50|55|77|88|9[0-9])[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g;
function scrub(v) {
  if (typeof v === "string") return v.replace(PHONE, "…");
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
  return v;
}

// The day's N calls: today's first (in turn per manager), then the rest of
// the last `days` days if today has too few.
function pickDay({ calls, reviewed, n = 10, now = Date.now(), days = 4 }) {
  const today = dayOf(now);
  const fresh = calls.filter((c) => dayOf(Date.parse(c.at || "") || 0) === today);
  const first = pickCalls({ calls: fresh, reviewed, n, now, days: 2 });
  const taken = new Set([...reviewed, ...first.map((c) => c.id)]);
  const more = first.length < n ? pickCalls({ calls, reviewed: taken, n: n - first.length, now, days }) : [];
  return { picked: [...first, ...more], today: first.length };
}

// Each seller's habit for the week: the step they missed most in the week
// before (else in this week so far), and how today's calls did on it.
// `rows` = call_reviews docs. The same rule as src/lib/aiRop.ts drillFor.
function drillFor(rows, now = Date.now()) {
  const d = new Date(now + TZ);
  const monday = dayOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) - TZ);
  const prevMonday = dayOf(Date.parse(`${monday}T00:00:00+05:00`) - 7 * DAY);
  const sales = rows.filter((r) => r.review && r.review.sales_call !== false && r.at);
  const day = (r) => dayOf(Date.parse(r.at));
  let base = sales.filter((r) => day(r) >= prevMonday && day(r) < monday);
  if (!base.length) base = sales.filter((r) => day(r) >= monday);
  const missed = {};
  for (const r of base) for (const s of r.review.steps || []) if (s.done === "yo'q" || s.done === "qisman") missed[s.key] = (missed[s.key] || 0) + (s.done === "yo'q" ? 2 : 1);
  const key = STEPS.map((s) => s.key).filter((k) => missed[k]).sort((a, b) => missed[b] - missed[a])[0];
  if (!key) return null;
  const today = sales.filter((r) => day(r) === dayOf(now));
  const relevant = today.filter((r) => (r.review.steps || []).some((s) => s.key === key && s.done !== "kerak emas"));
  const done = relevant.filter((r) => r.review.steps.some((s) => s.key === key && s.done === "ha")).length;
  return { key, text: DRILLS[key], done, of: relevant.length };
}

const lidOf = (r) => (r.lead_number ? r.lead_number : "lid yo'q");

// The admins' 20:00 summary. `reviews` = today's run, `all` = every stored
// review (for the drills), `prevAvg` = the last run's average.
function summaryText({ reviews, all = [], prevAvg = null, failed = 0, fromToday = null, now = Date.now(), url = "https://printvodiy.uz/leads?v=airop" }) {
  const ok = reviews.filter((r) => r.review && r.review.sales_call !== false);
  const avg = ok.length ? Math.round(ok.reduce((s, r) => s + (r.review.score || 0), 0) / ok.length) : null;
  const head = [`🎧 AI ROP — bugun, ${reviews.length} ta qo'ng'iroq`];
  if (fromToday !== null && fromToday < reviews.length) head.push(`(bugungisi ${fromToday} ta, qolgani oldingi kunlardan)`);
  if (avg === null) head.push("Sotuv suhbati topilmadi.");
  else head.push(`O'rtacha: ${avg}/100${prevAvg !== null && prevAvg !== undefined ? ` (oldingi ${prevAvg} → ${avg - prevAvg >= 0 ? "+" : ""}${avg - prevAvg})` : ""}`);
  const blocks = [head.join("\n")];

  const missed = {};
  for (const r of ok) for (const s of r.review.steps || []) if (s.done === "yo'q") missed[s.key] = (missed[s.key] || 0) + 1;
  const top = Object.entries(missed).sort((a, b) => b[1] - a[1])[0];
  const mid = [];
  if (top) mid.push(`Eng ko'p xato: ${STEPS.find((s) => s.key === top[0]).title.toLowerCase()} yo'q — ${ok.length} tadan ${top[1]} tasida`);
  const rec = ok.filter((r) => r.review.recoverable && r.review.outcome !== "buyurtma kelishildi").sort((a, b) => (b.review.score || 0) - (a.review.score || 0)).slice(0, 3);
  if (rec.length) mid.push(`Qaytarish mumkin bo'lgan ${rec.length} ta bitim:`, ...rec.map((r) => `• ${lidOf(r)} (${r.manager || "?"}) — ${r.review.recover_reason || r.review.topic}`));
  if (mid.length) blocks.push(mid.join("\n"));

  const best = [...ok].sort((a, b) => (b.review.score || 0) - (a.review.score || 0))[0];
  const tail = [];
  if (best) {
    const good = (best.review.moments || []).find((m) => m.kind === "yaxshi");
    tail.push(`Eng yaxshi: ${best.manager || "?"}, ${best.review.score}/100 — ${good ? `${good.time} ${good.title}` : best.review.best} 👏`);
  }
  const byManager = new Map();
  for (const r of ok) if (r.staff_email) byManager.set(r.staff_email, r.manager || r.staff_email);
  for (const [email, name] of byManager) {
    const drill = drillFor(all.filter((r) => r.staff_email === email), now);
    if (drill) tail.push(`Mashq (${name}): ${drill.text}${drill.of ? ` Bugun ${drill.of} tadan ${drill.done} tasida bajarildi.` : ""}`);
  }
  if (failed) tail.push(`⚠️ ${failed} ta qo'ng'iroqni tahlil qilib bo'lmadi.`);
  if (tail.length) blocks.push(tail.join("\n"));
  blocks.push(`Batafsil: ERP → Sotuv bo'limi → AI ROP\n${url}`);
  return blocks.join("\n\n");
}
module.exports = { STEPS, DRILLS, REVIEW_TOOL, SYSTEM, MIN_SEC, erpCalls, pickCalls, pickDay, scrub, drillFor, summaryText };
