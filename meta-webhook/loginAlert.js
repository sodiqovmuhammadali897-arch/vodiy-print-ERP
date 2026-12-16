// «Kimdir kirmoqchi bo'lsa eslatma bersin» (2026-12-16, the owner): the
// sign-in page reports a failed sign-in (wrong password, unknown e-mail,
// blocked account, too many tries) to POST /webhooks/login-fail, and the
// admins get a Telegram message: the e-mail typed (and whose it is), why it
// failed, the how-many-th try from that address today, IP, browser, time.
// No auth (the person is not signed in), so it is throttled: per IP the
// 1st, 3rd, 10th, 25th, then every 50th try; at most DAY_CAP messages a day.
// Nothing is written to the database; logs show counts only.

const REASONS = {
  "auth/invalid-credential": "e-mail yoki parol noto'g'ri",
  "auth/wrong-password": "parol noto'g'ri",
  "auth/user-not-found": "bunday akkaunt yo'q",
  "auth/invalid-email": "e-mail noto'g'ri yozilgan",
  "auth/user-disabled": "akkaunt bloklangan",
  "auth/too-many-requests": "juda ko'p urinish — Firebase vaqtincha to'xtatdi",
  "auth/missing-password": "parol kiritilmagan",
};
const DAY_CAP = 40;

const reasonText = (code) => REASONS[code] || (/^auth\/[a-z0-9-]{3,60}$/.test(String(code || "")) && code !== "auth/network-request-failed" ? `boshqa xato: ${code}` : null);

// The tries from one address on which a message goes out.
const shouldSend = (n) => n === 1 || n === 3 || n === 10 || n === 25 || (n > 25 && n % 50 === 0);

const uaText = (ua) => {
  const s = String(ua || "");
  const browser = /YaBrowser/.test(s) ? "Yandex" : /Edg\//.test(s) ? "Edge" : /OPR\//.test(s) ? "Opera" : /Firefox\//.test(s) ? "Firefox" : /Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "noma'lum brauzer";
  const os = /Android/.test(s) ? "Android" : /iPhone|iPad/.test(s) ? "iPhone" : /Windows/.test(s) ? "Windows" : /Mac OS X/.test(s) ? "Mac" : /Linux/.test(s) ? "Linux" : "noma'lum tizim";
  return `${browser} · ${os}`;
};

const tashkentTime = (ms) => new Date(ms + 5 * 3600e3).toISOString().slice(11, 16);
const tashkentDay = (ms) => new Date(ms + 5 * 3600e3).toISOString().slice(0, 10);

const alertText = ({ email, owner, reason, n, ip, ua, at }) =>
  [
    "⚠️ Kimdir ERP'ga kirmoqchi bo'ldi — kirish xato",
    `📧 E-mail: ${email || "(bo'sh)"} — ${owner ? `${owner} (xodim)` : "xodim emas"}`,
    `❌ Sabab: ${reason}`,
    `🔢 Shu manzildan bugun: ${n}-urinish`,
    `🌐 IP: ${ip || "noma'lum"}`,
    `💻 ${uaText(ua)}`,
    `🕒 ${tashkentTime(at)}`,
    owner ? "Agar bu siz yoki xodimingiz bo'lmasa — parolni almashtiring." : "",
  ]
    .filter(Boolean)
    .join("\n");

const create = (db, { telegram } = {}) => {
  let day = "";
  let sentToday = 0;
  let capNoted = false;
  let byIp = new Map();
  let staffCache = { at: 0, rows: [] };

  const staffAll = async () => {
    if (Date.now() - staffCache.at < 5 * 60e3) return staffCache.rows;
    const rows = (await db.collection("staff").get()).docs.map((d) => ({ email: d.id.toLowerCase(), ...d.data() }));
    staffCache = { at: Date.now(), rows };
    return rows;
  };

  const toAdmins = async (staff, text) => {
    if (!telegram) return;
    for (const s of staff.filter((x) => x.role === "admin" && !x.report_manager_id && x.telegram_chat_id)) {
      await telegram("sendMessage", { chat_id: Number(s.telegram_chat_id), text }).catch(() => null);
    }
  };

  // One failed sign-in; returns what was done (for tests).
  const report = async ({ email, code, ip, ua, now = Date.now() }) => {
    const reason = reasonText(code);
    if (!reason) return "ignored";
    const today = tashkentDay(now);
    if (today !== day) {
      day = today;
      sentToday = 0;
      capNoted = false;
      byIp = new Map();
    }
    const key = ip || "?";
    const n = (byIp.get(key) || 0) + 1;
    byIp.set(key, n);
    if (!shouldSend(n)) return "counted";
    const staff = await staffAll();
    if (sentToday >= DAY_CAP) {
      if (!capNoted) {
        capNoted = true;
        await toAdmins(staff, `⚠️ Bugun ${DAY_CAP} tadan ortiq xato kirish xabari bo'ldi — kimdir ko'p urinyapti. Bugungi qolgan xabarlar to'xtatildi.`);
      }
      return "capped";
    }
    sentToday += 1;
    const em = String(email || "").trim().toLowerCase().slice(0, 120);
    const owner = staff.find((s) => s.email === em);
    await toAdmins(staff, alertText({ email: em, owner: owner ? owner.full_name || "xodim" : null, reason, n, ip, ua, at: now }));
    console.log(`login-fail alert sent (${sentToday} today)`);
    return "sent";
  };

  const register = (app) => {
    app.post("/webhooks/login-fail", async (req, res) => {
      res.sendStatus(204);
      try {
        const body = req.body || {};
        await report({
          email: typeof body.email === "string" ? body.email : "",
          code: typeof body.code === "string" ? body.code.slice(0, 60) : "",
          ip: String(req.get("x-real-ip") || req.ip || "").slice(0, 60),
          ua: String(req.get("user-agent") || "").slice(0, 300),
        });
      } catch (err) {
        console.error("login-fail alert failed", err.message);
      }
    });
  };

  return { register, report };
};

module.exports = { create, reasonText, shouldSend, uaText, alertText, DAY_CAP };
