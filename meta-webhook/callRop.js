// AI ROP, every day (2026-12-23, the owner: «har kuni 10tadan qo'ng'iroqni
// tahlil qilsin … odam ROPday»; mockup approved «Boshla»). At 19:30
// Tashkent: 10 recorded calls (today's first, in turn per manager) → speech
// to text with times (Gemini) → a deep review (Claude) → call_reviews; at
// 20:00 the admins get one Telegram summary. Survives restarts: the day's
// list and progress are in crm_meta/ai_rop. AI_ROP=off stops it,
// AI_ROP_COUNT changes the number. The review rules are in callReview.js.
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");
const R = require("./callReview");

const TZ = 5 * 3600e3;
const DAY = 864e5;
const START = "19:30";
const SEND = "20:00";
const MAX_TRIES = 2;
const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
const hmOf = (ms) => new Date(ms + TZ).toISOString().slice(11, 16);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Speech to text: Gemini (owner, 2026-12-22: «OpenAI emas, Gemini ulaymiz»).
const GEMINI = () => process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-flash-latest";
const GEMINI_LITE = "gemini-flash-lite-latest";
const MODEL = () => process.env.CALL_REVIEW_MODEL || process.env.ASSISTANT_MODEL || "claude-sonnet-5";

function ffmpegPath() {
  try {
    return require("ffmpeg-static") || "ffmpeg";
  } catch {
    return "ffmpeg";
  }
}
const run = (args) =>
  new Promise((resolve, reject) =>
    execFile(ffmpegPath(), args, { timeout: 120000, maxBuffer: 10 * 1024 * 1024 }, (err, _o, stderr) => (err ? reject(new Error(`ffmpeg: ${String(stderr).slice(-200)}`)) : resolve())),
  );

const PROMPT =
  "Bu Vodiy Print (Farg'ona, poligrafiya) menejeri va mijozning telefon suhbati, o'zbek va rus tilida aralash. Aytilganini so'zma-so'z yoz (o'zbekcha lotin alifbosida). Har bir gapni alohida qatorda, boshida u aytilgan vaqtni [daqiqa:soniya] ko'rinishida, keyin «Menejer:» yoki «Mijoz:» bilan yoz, masalan «[1:05] Mijoz: …». Faqat matnni qaytar. Lug'at: paket, bloknot, futbolka, kepka, gift box, logotip, maket, tiraj, dona, narx, chegirma, avans, buyurtma.";

// Recording → 16 kHz mono mp3 → timed text (Gemini reads the audio itself).
async function transcribe(url, dir, apiFetch = fetch) {
  const res = await apiFetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`yozuv yuklanmadi: HTTP ${res.status}`);
  const type = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
  const src = path.join(dir, "call.aac");
  fs.writeFileSync(src, Buffer.from(await res.arrayBuffer()));
  const mp3 = path.join(dir, "call.mp3");
  await run(["-hide_banner", "-loglevel", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", "-y", mp3]);
  const audio = fs.readFileSync(mp3).toString("base64");
  // Gemini is sometimes «high demand» (503/429): wait and try again, then a
  // lighter model.
  let last = "";
  let busyWhy = ""; // why the main model did not answer (shown in the log)
  for (const [model, wait] of [[GEMINI(), 0], [GEMINI(), 8000], [GEMINI(), 20000], [GEMINI_LITE, 5000], [GEMINI_LITE, 20000]]) {
    if (wait) await pause(wait);
    const r = await apiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: "audio/mp3", data: audio } }, { text: PROMPT }] }] }),
      signal: AbortSignal.timeout(180000),
    });
    const data = await r.json().catch(() => ({}));
    const text = (((data.candidates || [])[0] || {}).content?.parts || []).map((p) => p.text || "").join("").trim();
    if (r.ok && text) return { text, model: data.modelVersion || model, type, usage: data.usageMetadata || {}, busyWhy: model === GEMINI_LITE ? busyWhy : "" };
    last = (data.error && data.error.message) || String(r.status);
    if (model !== GEMINI_LITE) busyWhy = `${r.status}: ${last.slice(0, 200)}`;
    if (r.status !== 429 && r.status !== 500 && r.status !== 503) break;
  }
  throw new Error(`matnga aylantirilmadi: ${last}`);
}

async function review(call, text, apiFetch = fetch) {
  const res = await apiFetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL(),
      max_tokens: 8000,
      system: R.SYSTEM,
      tools: [R.REVIEW_TOOL],
      tool_choice: { type: "tool", name: R.REVIEW_TOOL.name },
      messages: [
        {
          role: "user",
          content: `Qo'ng'iroq: ${call.dir === "out" ? "menejer qo'ng'iroq qildi" : "mijoz qo'ng'iroq qildi"}, ${call.duration} soniya${call.source ? `, lid manbasi: ${call.source}` : ""}.\n\nMatn:\n${text.slice(0, 30000)}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(180000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude: ${(data.error && data.error.message) || res.status}`);
  if (data.stop_reason === "max_tokens") throw new Error("Claude javobi kesilib qoldi");
  const use = (data.content || []).find((c) => c.type === "tool_use");
  if (!use) throw new Error("Claude baho qaytarmadi");
  return { review: R.scrub(use.input), usage: data.usage || {} };
}

function create(db, { telegram = null, apiFetch = fetch, transcriber = transcribe, reviewer = review, log = console.log, count = Number(process.env.AI_ROP_COUNT) || 10, clock = Date.now } = {}) {
  let busy = false;

  const staffRows = async () => (await db.collection("staff").get()).docs.map((d) => ({ email: String(d.id).toLowerCase(), ...d.data() }));

  // ERP calls of the last days, and the reviews of the last three weeks
  // (enough to know what is done and to set the drills).
  const load = async (now, days) => {
    const [callsSnap, doneSnap, staff] = await Promise.all([
      db.collection("calls").where("created_at", ">=", new Date(now - days * DAY).toISOString()).get(),
      db.collection("call_reviews").where("reviewed_at", ">=", new Date(now - 21 * DAY).toISOString()).get(),
      staffRows(),
    ]);
    const staffName = new Map(staff.map((s) => [s.email, s.full_name || ""]));
    const calls = R.erpCalls(callsSnap.docs.map((d) => ({ id: d.id, ...d.data() })), staffName);
    const reviews = doneSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return { calls, reviews, staff };
  };

  // One call: the recording → text → review → call_reviews. Returns the doc.
  const reviewOne = async (c) => {
    const lead = c.lead_id ? await db.collection("leads").doc(c.lead_id).get().catch(() => null) : null;
    const l = lead && lead.exists ? lead.data() : {};
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rop-"));
    try {
      const t = await transcriber(c.record, dir, apiFetch);
      const { review: rv, usage } = await reviewer({ ...c, source: l.source || "" }, t.text, apiFetch);
      const doc = {
        call_id: c.id,
        source: "erp",
        at: c.at || null,
        direction: c.dir || null,
        duration: Number(c.duration || 0),
        manager: c.manager || "",
        staff_email: c.staff_email || null,
        lead_id: c.lead_id || null,
        lead_number: l.lead_number || null,
        lead_source: l.source || null,
        transcript: t.text,
        transcribe_model: t.model,
        transcribe_note: t.busyWhy || null,
        model: MODEL(),
        review: rv,
        reviewed_at: new Date().toISOString(),
      };
      await db.collection("call_reviews").doc(c.id).set(doc);
      // Counts only: no names or call text in logs.
      if (t.busyWhy) log(`AI ROP: lighter model used, main one said ${t.busyWhy}`);
      log(
        `AI ROP reviewed: ${doc.duration} s, audio ${t.type || "?"}, ${t.model}, ${t.text.length} chars, gemini tokens ${t.usage?.promptTokenCount ?? "?"}+${t.usage?.candidatesTokenCount ?? "?"}, claude tokens ${usage.input_tokens ?? "?"}+${usage.output_tokens ?? "?"}, sales_call=${rv.sales_call}, score=${rv.score}, moments=${(rv.moments || []).length}`,
      );
      return doc;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const admins = async () => (await staffRows()).filter((s) => s.role === "admin" && !s.report_manager_id && s.telegram_chat_id && s.active !== false);

  const tell = async (text) => {
    if (!telegram) return 0;
    const to = await admins();
    const parts = [];
    let cur = "";
    for (const block of text.split("\n\n")) {
      if (cur && (cur + "\n\n" + block).length > 3800) {
        parts.push(cur);
        cur = block;
      } else cur = cur ? `${cur}\n\n${block}` : block;
    }
    if (cur) parts.push(cur);
    for (const a of to) for (const p of parts) await telegram("sendMessage", { chat_id: a.telegram_chat_id, text: p, disable_web_page_preview: true });
    return to.length;
  };

  // The day's run, called every few minutes. `clock` is injected in tests.
  const tick = async () => {
    const now = clock();
    if (busy || hmOf(now) < START) return null;
    busy = true;
    try {
      const day = dayOf(now);
      const ref = db.collection("crm_meta").doc("ai_rop");
      const snap = await ref.get();
      let state = snap.exists ? snap.data() : {};
      if (state.day === day && state.sent_at) return state;
      const { calls, reviews } = await load(now, 5);
      const done = new Set(reviews.map((r) => r.id));
      if (state.day !== day) {
        const { picked, today } = R.pickDay({ calls, reviewed: done, n: count, now });
        state = { day, ids: picked.map((c) => c.id), from_today: today, tries: {}, prev_avg: state.last_avg ?? null, last_avg: state.last_avg ?? null, started_at: new Date(now).toISOString(), sent_at: null };
        await ref.set(state);
        log(`AI ROP ${day}: ${picked.length} calls picked (${today} from today)`);
      }
      // Review what is left, one at a time; a failed call gets one more try.
      const byId = new Map(calls.map((c) => [c.id, c]));
      for (let round = 0; round < MAX_TRIES; round++) {
        for (const id of state.ids) {
          if (done.has(id) || (state.tries[id] || 0) >= MAX_TRIES) continue;
          state.tries[id] = (state.tries[id] || 0) + 1;
          await ref.set(state);
          try {
            if (!byId.has(id)) throw new Error("qo'ng'iroq topilmadi");
            await reviewOne(byId.get(id));
            done.add(id);
          } catch (e) {
            state.error = String(e.message || e).slice(0, 200);
            await ref.set(state);
            log(`AI ROP failed: ${state.error}`);
          }
        }
      }
      // The summary waits for 20:00.
      const at = clock();
      if (dayOf(at) === day && hmOf(at) < SEND) return state;
      return await send(state, ref, now);
    } finally {
      busy = false;
    }
  };

  const send = async (state, ref, now) => {
    const { reviews } = await load(clock(), 1);
    const ids = new Set(state.ids);
    const todays = reviews.filter((r) => ids.has(r.id));
    const failed = state.ids.length - todays.length;
    if (!state.ids.length) log(`AI ROP ${state.day}: no calls to review`);
    else if (!todays.length) await tell(`🎧 AI ROP bugun ${state.ids.length} ta qo'ng'iroqni tahlil qila olmadi: ${state.error || "sabab noma'lum"}`);
    else await tell(R.summaryText({ reviews: todays, all: reviews, prevAvg: state.prev_avg, failed, fromToday: state.from_today, now }));
    const ok = todays.filter((r) => r.review && r.review.sales_call !== false);
    state.sent_at = new Date().toISOString();
    if (ok.length) state.last_avg = Math.round(ok.reduce((s, r) => s + (r.review.score || 0), 0) / ok.length);
    await ref.set(state);
    log(`AI ROP ${state.day}: done ${todays.length}/${state.ids.length}, summary sent`);
    return state;
  };

  return {
    tick,
    reviewOne,
    load,
    tell,
    start() {
      if (process.env.AI_ROP === "off") return;
      if (!process.env.GEMINI_API_KEY || !process.env.ANTHROPIC_API_KEY) return log("AI ROP: GEMINI_API_KEY yoki ANTHROPIC_API_KEY yo'q — o'chiq");
      const go = () => tick().catch((e) => console.error("AI ROP:", e.message));
      setTimeout(go, 60e3);
      setInterval(go, 5 * 60e3);
    },
  };
}

module.exports = { create, transcribe, review, START, SEND };
