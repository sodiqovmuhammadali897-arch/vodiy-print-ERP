// «Vodiy Print Portfolio» Telegram channel (2026-12-28, owner: «botdan
// yuborasan, tasdiqlasam ishga olasan, har kuni 17:30da video yuborasan»):
// at 17:30 the bot sends the owner the next video in the queue with
// «Kanalga chiqar / Boshqasi / O'chirish»; only an approved one is posted.
// Videos come from portfolio-media/list.json (made with the deploy) and from
// the owner's own videos sent to the bot with a caption starting «portfolio».
// The channel is linked by making the bot its admin, or by forwarding any
// channel post to the bot. PORTFOLIO=off stops it; PORTFOLIO_TIME moves it.
const fs = require("fs");
const path = require("path");
const { telegram, BOT_TOKEN } = require("./telegram");

const MEDIA_DIR = path.join(__dirname, "portfolio-media");
const TIME = process.env.PORTFOLIO_TIME || "17:30";
const UNTIL = "21:00"; // a restart after this waits for tomorrow

const tashkent = (now) => new Date(now + 5 * 3600e3).toISOString();

// Once a day, from TIME on.
function dueNow(now, lastDay, time = TIME) {
  const iso = tashkent(now);
  const day = iso.slice(0, 10);
  const hm = iso.slice(11, 16);
  return lastDay !== day && hm >= time && hm < UNTIL;
}

// The one still waiting for an answer, else the first in the queue.
function pickNext(items) {
  const bySeq = (a, b) => (a.seq || 0) - (b.seq || 0);
  return items.filter((i) => i.status === "asked").sort(bySeq)[0] || items.filter((i) => i.status === "queued").sort(bySeq)[0] || null;
}

// «portfolio Yangi vizitkalar» → «Yangi vizitkalar»; null = not for the queue.
function captionFromVideo(caption) {
  const m = String(caption || "").match(/^\s*#?portfolio(?=$|[\s:.,—-])[\s:.,—-]*/i);
  return m ? String(caption).slice(m[0].length).trim() : null;
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const buttons = (id) => ({
  inline_keyboard: [
    [{ text: "✅ Kanalga chiqar", callback_data: `pf:${id}:ok` }],
    [
      { text: "⏭ Boshqasi", callback_data: `pf:${id}:next` },
      { text: "🗑 O'chirish", callback_data: `pf:${id}:del` },
    ],
  ],
});

// A video from the server's disk (Bot API multipart upload).
async function uploadVideo(chatId, file, caption, markup) {
  const fd = new FormData();
  fd.append("chat_id", String(chatId));
  fd.append("video", new Blob([fs.readFileSync(path.join(MEDIA_DIR, path.basename(file)))], { type: "video/mp4" }), path.basename(file));
  fd.append("width", "1080");
  fd.append("height", "1920");
  fd.append("supports_streaming", "true");
  if (caption) fd.append("caption", clip(caption, 1024));
  if (markup) fd.append("reply_markup", JSON.stringify(markup));
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendVideo`, { method: "POST", body: fd });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) console.error("Portfolio sendVideo failed:", data.description || res.status);
  return data;
}

// `tg` and `upload` are swapped out in tests.
function create(db, { tg = telegram, upload = uploadVideo } = {}) {
  const queue = db.collection("portfolio_queue");
  const stateRef = db.collection("crm_meta").doc("portfolio");
  const configRef = db.collection("telegram_config").doc("main");

  // The owner: an admin who is not a manager account.
  const owners = async () => {
    const snap = await db.collection("staff").where("role", "==", "admin").get();
    return snap.docs.map((d) => d.data()).filter((s) => !s.report_manager_id && s.telegram_chat_id);
  };
  const isOwner = async (userId) => (await owners()).some((s) => Number(s.telegram_chat_id) === Number(userId));
  const channel = async () => (await configRef.get()).data()?.portfolio_channel || null;
  const all = async () => (await queue.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const say = (chatId, text) => tg("sendMessage", { chat_id: chatId, text });
  const tellOwners = async (text) => {
    for (const o of await owners()) await say(o.telegram_chat_id, text);
  };

  // Sends one queued video to the owner(s) for approval.
  async function ask(item, note = "") {
    const list = await owners();
    if (!list.length) return false;
    const caption = `${note || "🎬 Kanal uchun video — chiqaraymi?"}\n\n${item.caption || ""}`.trim();
    let fileId = item.file_id || null;
    let sent = false;
    for (const o of list) {
      const data = fileId
        ? await tg("sendVideo", { chat_id: o.telegram_chat_id, video: fileId, caption: clip(caption, 1024), reply_markup: buttons(item.id) })
        : await upload(o.telegram_chat_id, item.file, caption, buttons(item.id));
      if (data.ok) {
        sent = true;
        fileId = data.result?.video?.file_id || fileId;
      }
    }
    if (sent) await queue.doc(item.id).set({ status: "asked", asked_at: new Date().toISOString(), ...(fileId ? { file_id: fileId } : {}) }, { merge: true });
    return sent;
  }

  async function askNext(chatId) {
    const item = pickNext(await all());
    if (!item) return void (await say(chatId, "Navbatda boshqa video yo'q. Videoni botga «portfolio» deb boshlanadigan izoh bilan yuboring."));
    await ask(item);
  }

  async function tick(now = Date.now()) {
    const state = (await stateRef.get()).data() || {};
    if (!dueNow(now, state.last_day)) return;
    const day = tashkent(now).slice(0, 10);
    const item = pickNext(await all());
    if (item) {
      const ok = await ask(item, item.status === "asked" ? "⏰ Bu video hali tasdiqlanmagan — kanalga chiqaraymi?" : "");
      if (ok) await stateRef.set({ last_day: day, empty_told: false }, { merge: true });
      return;
    }
    // Empty queue: say it once, not every evening.
    if (!state.empty_told) await tellOwners("📭 Portfolio navbatida video qolmadi. Videoni botga «portfolio» izohi bilan yuboring yoki yangi video buyurtma qiling.");
    await stateRef.set({ last_day: day, empty_told: true }, { merge: true });
  }

  async function handleCallback(cq) {
    const answer = (text, alert = false) => tg("answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: alert });
    const [, id, act] = String(cq.data || "").split(":");
    if (!(await isOwner(cq.from?.id))) return void (await answer("Faqat rahbar tasdiqlaydi", true));
    const snap = await queue.doc(id).get();
    const item = snap.exists ? { id, ...snap.data() } : null;
    const chatId = cq.message?.chat?.id;
    const done = () => tg("editMessageReplyMarkup", { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
    if (!item || item.status === "posted" || item.status === "deleted") {
      await done();
      return void (await answer("Bu video allaqachon hal qilingan"));
    }
    if (act === "ok") {
      const ch = await channel();
      if (!ch) return void (await answer("Avval botni kanalga admin qiling, keyin kanaldagi istalgan xabarni botga forward qiling", true));
      const data = await tg("sendVideo", { chat_id: ch.chat_id, video: item.file_id, caption: clip(item.caption || "", 1024), supports_streaming: true });
      if (!data.ok) return void (await answer(`Kanalga chiqmadi: ${clip(data.description || "xato", 150)}`, true));
      await queue.doc(id).set({ status: "posted", posted_at: new Date().toISOString() }, { merge: true });
      await answer("Kanalga chiqdi ✅");
      await done();
      const left = (await all()).filter((i) => i.status === "queued").length;
      return void (await say(chatId, `✅ «${ch.title || "Kanal"}»ga chiqdi. Navbatda ${left} ta video.${left <= 2 ? " Yangi videolar kerak bo'ladi." : ""}`));
    }
    if (act === "next") {
      await queue.doc(id).set({ status: "queued", seq: Date.now() }, { merge: true });
      await answer("Keyinga qoldirildi");
      await done();
      return askNext(chatId);
    }
    if (act === "del") {
      await queue.doc(id).set({ status: "deleted" }, { merge: true });
      await answer("O'chirildi");
      await done();
      return askNext(chatId);
    }
    await answer("");
  }

  const link = async (chat, chatId) => {
    await configRef.set({ portfolio_channel: { chat_id: chat.id, title: chat.title || "" } }, { merge: true });
    await say(chatId, `✅ Kanal ulandi: «${chat.title || chat.id}». Har kuni ${TIME} da video yuboraman, tasdiqlasangiz shu kanalga chiqadi.\n\nHozir bittasini ko'rish uchun /video yozing.`);
  };

  // The bot was made admin of a channel by the owner.
  async function handleMember(update) {
    const chat = update.chat;
    if (chat?.type !== "channel" || update.new_chat_member?.status !== "administrator") return;
    if (!(await isOwner(update.from?.id))) return;
    await link(chat, update.from.id);
  }

  // The owner's private messages that belong here; false = someone else's.
  async function handlePrivateMessage(msg) {
    const origin = msg.forward_origin?.type === "channel" ? msg.forward_origin.chat : null;
    const text = String(msg.text || "").trim();
    const videoCaption = msg.video ? captionFromVideo(msg.caption) : null;
    if (!origin && videoCaption === null && !/^\/video\b/i.test(text)) return false;
    if (!(await isOwner(msg.from?.id))) return false;
    if (videoCaption !== null) {
      await queue.doc(`tg_${msg.message_id}_${Date.now()}`).set({ seq: Date.now(), file_id: msg.video.file_id, caption: videoCaption, status: "queued", added_at: new Date().toISOString() });
      const left = (await all()).filter((i) => i.status === "queued").length;
      await say(msg.chat.id, `➕ Navbatga qo'shildi (navbatda ${left} ta).`);
      return true;
    }
    if (/^\/video\b/i.test(text)) {
      await askNext(msg.chat.id);
      return true;
    }
    // A forwarded channel post: link that channel if the bot is its admin.
    const me = await tg("getMe", {});
    const member = await tg("getChatMember", { chat_id: origin.id, user_id: me.result?.id });
    if (member.result?.status !== "administrator") return false;
    await link(origin, msg.chat.id);
    return true;
  }

  // New files from the deploy join the queue once.
  async function seed() {
    let list = [];
    try {
      list = JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, "list.json"), "utf8"));
    } catch {
      return;
    }
    const base = Date.now();
    for (let i = 0; i < list.length; i++) {
      const { file, caption } = list[i];
      const ref = queue.doc(String(file).replace(/[^A-Za-z0-9_-]/g, "_"));
      if ((await ref.get()).exists || !fs.existsSync(path.join(MEDIA_DIR, path.basename(file)))) continue;
      await ref.set({ seq: base + i, file, caption: caption || "", status: "queued", added_at: new Date().toISOString() });
    }
  }

  function start() {
    seed().catch((e) => console.error("Portfolio seed failed:", e.message));
    let busy = false;
    setInterval(async () => {
      if (busy) return;
      busy = true;
      await tick().catch((e) => console.error("Portfolio tick failed:", e.message));
      busy = false;
    }, 60e3);
  }

  return { start, tick, seed, handleCallback, handleMember, handlePrivateMessage };
}

module.exports = { create, dueNow, pickNext, captionFromVideo };
