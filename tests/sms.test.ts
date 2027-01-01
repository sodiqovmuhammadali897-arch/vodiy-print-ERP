import { describe, expect, it } from "vitest";
import * as App from "../src/lib/sms";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const T = require("../meta-webhook/smsText.js");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const S = require("../meta-webhook/sms.js");

// A tiny in-memory Firestore for sms.js.
function fakeDb(seed: Record<string, Record<string, Record<string, unknown>>> = {}) {
  const data: Record<string, Map<string, Record<string, unknown>>> = {};
  const col = (n: string) => (data[n] ||= new Map(Object.entries(seed[n] || {})));
  let auto = 0;
  const merge = (a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" ? merge(out[k] as Record<string, unknown>, v as Record<string, unknown>) : v;
    return out;
  };
  const docRef = (n: string, id: string) => ({
    id,
    get: async () => ({ exists: col(n).has(id), id, data: () => col(n).get(id) }),
    set: async (v: Record<string, unknown>, o?: { merge?: boolean }) => void col(n).set(id, o?.merge ? merge(col(n).get(id) || {}, v) : v),
    update: async (v: Record<string, unknown>) => void col(n).set(id, merge(col(n).get(id) || {}, v)),
  });
  const query = (n: string, f: [string, string, unknown][] = []) => ({
    where: (k: string, op: string, v: unknown) => query(n, [...f, [k, op, v]]),
    limit: () => query(n, f),
    get: async () => {
      const docs = [...col(n).entries()].filter(([, d]) => f.every(([k, op, v]) => (op === ">=" ? String(d[k]) >= String(v) : d[k] === v))).map(([id, d]) => ({ id, data: () => d, ref: docRef(n, id) }));
      return { empty: !docs.length, docs };
    },
  });
  const db = {
    data,
    collection: (n: string) => ({ doc: (id: string) => docRef(n, id), add: async (v: Record<string, unknown>) => { const id = `a${++auto}`; col(n).set(id, v); return { id }; }, where: query(n).where, get: query(n).get }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ get: (r: { get: () => Promise<unknown> }) => r.get(), set: (r: { set: (v: unknown, o: unknown) => Promise<void> }, v: unknown, o: unknown) => r.set(v, o) }),
  };
  return db;
}

describe("SMS texts", () => {
  it("fills the name, or drops it with its comma", () => {
    expect(T.fillSms("Assalomu alaykum, {Ism}! Salom", { name: "Dilshod" })).toBe("Assalomu alaykum, Dilshod! Salom");
    expect(T.fillSms("Assalomu alaykum, {Ism}! Salom", {})).toBe("Assalomu alaykum! Salom");
    expect(T.fillSms("{Buyurtma} tayyor, {Qoldiq} so'm", { order: "VP-12", rest: T.groupSum(1250000) })).toBe("VP-12 tayyor, 1 250 000 so'm");
  });
  it("keeps Uzbek letters as plain ' so a part is 160 characters", () => {
    expect(T.fillSms("O‘zbek g‘isht")).toBe("O'zbek g'isht");
    expect(T.smsParts("a".repeat(160))).toMatchObject({ parts: 1, unicode: false });
    expect(T.smsParts("a".repeat(161)).parts).toBe(2);
    expect(T.smsParts("Привет").unicode).toBe(true);
    expect(T.smsParts("п".repeat(71)).parts).toBe(2);
  });
  it("app and server agree", () => {
    for (const s of ["Assalomu alaykum, {Ism}!", "{Ism}, salom", "Qoldi {Qoldiq} so'm"]) {
      expect(App.fillSms(s, { name: "Ali", rest: "5 000" })).toBe(T.fillSms(s, { name: "Ali", rest: "5 000" }));
    }
    expect(App.smsSettings(null)).toEqual(T.smsSettings(null));
    expect(App.firstName("Noma'lum (qo'ng'iroq)")).toBe("");
    expect(T.firstName("Dilshod Karimov")).toBe("Dilshod");
    expect(App.smsParts("ab€").chars).toBe(T.smsParts("ab€").chars);
  });
  it("every automatic SMS starts off", () => {
    const s = T.smsSettings({ auto: { ready: { on: true } } });
    expect(s.auto.noanswer.on).toBe(false);
    expect(s.auto.ready.on).toBe(true);
    expect(s.auto.ready.text).toContain("{Buyurtma}");
    expect(s.daily_cap).toBe(50);
  });
  it("reads the keys secret", () => {
    const k = S.parseKeys("3377=abc123\n+998901238855=boss@x.uz:def456, bad");
    expect(k.get("3377")).toEqual({ login: "", key: "abc123" });
    expect(k.get("8855")).toEqual({ login: "boss@x.uz", key: "def456" });
    expect(k.size).toBe(2);
  });
});

describe("sms.js", () => {
  const staff = {
    "nur@x.uz": { full_name: "Nuriddin", phone: "+998 90 123 33 77", position: "sales" },
    "diy@x.uz": { full_name: "Muhammaddiyor", phone: "998901238855", position: "sales" },
  };
  const mk = (seed = {}, opts: Record<string, unknown> = {}) => {
    const db = fakeDb({ staff, ...seed });
    const calls: Array<Record<string, unknown>> = [];
    const apiFetch = async (_url: string, init: { body: string }) => {
      calls.push(JSON.parse(init.body));
      return { ok: true, text: async () => "{}" };
    };
    const sms = S.create(db, { domain: "vp.moizvonki.ru", keysRaw: "3377=nur@x.uz:K1", apiFetch, ...opts });
    return { db, sms, calls };
  };
  const at = Date.parse("2026-12-16T06:00:00Z"); // 11:00 Tashkent, Wednesday

  it("sends from the line with its login, logs it and puts it on the lead", async () => {
    const { db, sms, calls } = mk();
    const r = await sms.send({ line: "3377", to: "90 111 22 33", text: "Salom", lead: { id: "L1" }, now: at });
    expect(r.ok).toBe(true);
    expect(calls[0]).toMatchObject({ user_name: "nur@x.uz", api_key: "K1", action: "calls.send_sms", to: "+998901112233", text: "Salom" });
    const log = [...db.data.sms_log.values()][0];
    expect(log).toMatchObject({ line: "3377", sender: "Nuriddin", ok: true, kind: "manual" });
    const act = [...db.data.lead_activities.values()][0];
    expect(act).toMatchObject({ lead_id: "L1", kind: "sms", sms_ok: true });
    expect(String(act.text)).toContain("Nuriddin telefonidan (…3377)");
  });
  it("«Buyurtma qabul qilindi»: once per save, all its numbers, the ready day and hour", async () => {
    const on = { crm_settings: { main: { sms: { auto: { accepted: { on: true } } } } }, crm_meta: { sms: { accepted_since: "2027-01-02T04:00:00.000Z" } } };
    const order = (n: string, title: string) => ({ order_number: n, title, customer_id: "c1", manager_name: "Nuriddin", total_amount: 1000000, paid_amount: 400000, status: "new", deadline: "2027-01-07", deadline_time: "14:00" });
    const { db, sms, calls } = mk({
      ...on,
      customers: { c1: { first_name: "Dilshod", phone: "+998 91 555 44 33" } },
      orders: { o1: order("VP-1432", "Paket"), o2: order("VP-1433", "Bloknot") },
      celebrations: { x1: { created_at: "2027-01-02T06:00:00.000Z", order_id: "o1", order_numbers: ["VP-1432", "VP-1433"] } },
    });
    const saved = Date.parse("2027-01-02T06:00:00.000Z");
    await sms.tickOrders(saved + 60e3); // not yet two minutes
    expect(calls).toHaveLength(0);
    await sms.tickOrders(saved + 3 * 60e3);
    await sms.tickOrders(saved + 4 * 60e3);
    expect(calls).toHaveLength(1);
    expect(calls[0].to).toBe("+998915554433");
    expect(calls[0].text).toBe("Assalomu alaykum, Dilshod! Buyurtmangiz VP-1432, VP-1433 ID bilan qabul qilindi. 07.01.2027 kuni soat 14:00 da tayyor bo'ladi. Muammo bo'lsa @vodiyprint_ceo rahbariyatga Telegramdan yozing.");
    expect(db.data.orders.get("o1")).toMatchObject({ sms_accepted: { ok: true, line: "3377" } });
  });
  it("«qabul qilindi»: waits for the morning; no phone → the chosen line or nothing", async () => {
    const seed = (fallback: string) => ({
      crm_settings: { main: { sms: { auto: { accepted: { on: true, fallback_line: fallback } } } } },
      crm_meta: { sms: { accepted_since: "2027-01-01T00:00:00.000Z" } },
      customers: { c1: { first_name: "Ali", phone: "915554433" } },
      orders: { o1: { order_number: "VP-1", customer_id: "c1", manager_name: "Muhammadali", status: "new" } },
      celebrations: { x1: { created_at: "2027-01-02T18:00:00.000Z", order_id: "o1", order_numbers: ["VP-1"] } },
    });
    const night = Date.parse("2027-01-02T18:05:00.000Z"); // 23:05 Tashkent
    const morning = Date.parse("2027-01-03T04:05:00.000Z"); // 09:05, a Sunday
    const a = mk(seed(""));
    await a.sms.tickOrders(night);
    await a.sms.tickOrders(morning);
    expect(a.calls).toHaveLength(0);
    expect(a.db.data.orders.get("o1")).toMatchObject({ sms_accepted: { ok: false } });
    const b = mk(seed("3377"));
    await b.sms.tickOrders(night);
    expect(b.calls).toHaveLength(0);
    await b.sms.tickOrders(morning);
    expect(b.calls).toHaveLength(1);
    // No ready day on the order: that sentence is left out whole.
    expect(b.calls[0].text).toBe("Assalomu alaykum, Ali! Buyurtmangiz VP-1 ID bilan qabul qilindi. Muammo bo'lsa @vodiyprint_ceo rahbariyatga Telegramdan yozing.");
  });
  it("stops at the daily cap", async () => {
    const { sms } = mk({ crm_settings: { main: { sms: { daily_cap: 1 } } } });
    expect((await sms.send({ line: "3377", to: "901112233", text: "a", now: at })).ok).toBe(true);
    const r = await sms.send({ line: "3377", to: "901112233", text: "b", now: at });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("kunlik chek");
  });
  it("says why when a phone has no key", async () => {
    const { sms } = mk();
    expect((await sms.send({ line: "", to: "901112233", text: "a", now: at })).error).toContain("kaliti qo'yilmagan");
    expect(sms.lineOfStaff(staff["diy@x.uz"])).toBe("");
    expect(sms.lineOfStaff(staff["nur@x.uz"])).toBe("3377");
  });
  it("«Javob bermasa»: only when on, once a day, not to staff", async () => {
    const lead = { id: "L9", phone: "901112233", full_name: "Dilshod Karimov" };
    const off = mk();
    expect(await off.sms.autoNoAnswer({ lead, srcNumber: "998901233377", now: at })).toBe("off");
    const { sms, calls } = mk({ crm_settings: { main: { sms: { auto: { noanswer: { on: true } } } } } });
    expect(await sms.autoNoAnswer({ lead, srcNumber: "998901233377", now: at })).toBe("sent");
    expect(String(calls[0].text)).toContain("Vodiy Print'dan qo'ng'iroq qildik");
    expect(await sms.autoNoAnswer({ lead, srcNumber: "998901233377", now: at + 3600e3 })).toBe("done-today");
    expect(await sms.autoNoAnswer({ lead: { id: "L8", phone: staff["diy@x.uz"].phone }, srcNumber: "998901233377", now: at })).toBe("own");
    expect(await sms.autoNoAnswer({ lead: { id: "L7", phone: "901112244" }, srcNumber: "998901238855", now: at })).toBe("no-key");
  });
  it("the phone's «sms.message» confirms ours, logs a hand-sent one and a reply", async () => {
    const { db, sms } = mk({ leads: { L1: { phone: "+998 90 111 22 33", status: "accepted", created_at: "2026-12-10" } } });
    const r = await sms.send({ line: "3377", to: "901112233", text: "Salom do'stim", lead: { id: "L1" }, now: at });
    expect(r.ok).toBe(true);
    const ev = (dir: number, text: string, src = "998901233377") => ({ direction: dir, client_number: "998901112233", text, src_number: src, event_created: Math.floor((at + 60e3) / 1000) });
    expect(await sms.onPhoneSms({}, ev(1, "Salom do'stim"), {}, at + 60e3)).toBe("confirmed");
    const acts = [...db.data.lead_activities.values()];
    expect(acts[0]).toMatchObject({ sms_phone: "sent" });
    expect(await sms.onPhoneSms({}, ev(1, "Boshqa matn"), {}, at + 120e3)).toBe("phone-sent");
    expect(await sms.onPhoneSms({}, ev(0, "Rahmat, ertaga kelaman"), {}, at + 180e3)).toBe("reply");
    const last = [...db.data.lead_activities.values()].pop() as Record<string, unknown>;
    expect(last).toMatchObject({ lead_id: "L1", sms_dir: "in", sms_text: "Rahmat, ertaga kelaman" });
    expect(await sms.onPhoneSms({}, ev(0, "x", "998908351302"), { allowed: async (n: string) => !String(n).endsWith("1302") }, at)).toBe("not-erp-line");
  });
  it("flags an SMS no phone reported within 15 minutes — once phones do report", async () => {
    const { db, sms } = mk();
    await sms.send({ line: "3377", to: "901112233", text: "a", lead: { id: "L1" }, now: at });
    await sms.flagLate(at + 20 * 60e3);
    expect([...db.data.lead_activities.values()][0].sms_phone).toBeUndefined(); // no hook seen yet
    await db.collection("crm_meta").doc("sms").set({ hook_seen_at: new Date(at).toISOString() }, { merge: true });
    await sms.flagLate(at + 20 * 60e3);
    expect([...db.data.lead_activities.values()][0].sms_phone).toBe("late");
  });
  it("learns a line's login from the call webhook", async () => {
    const { db, sms } = mk({}, { keysRaw: "8855=K2" });
    await sms.learn({ user_login: "Diy@X.uz" }, { src_number: "998901238855" });
    expect((db.data.crm_meta.get("mz_lines") as { lines: Record<string, { login: string }> }).lines["8855"].login).toBe("diy@x.uz");
  });
});

describe("SMS templates from the window", () => {
  it("turns the customer's name into {Ism}, whole words only", () => {
    expect(App.asTemplate("Assalomu alaykum, Dilshod! Dilshodbek emas.", "Dilshod")).toBe("Assalomu alaykum, {Ism}! Dilshodbek emas.");
    expect(App.asTemplate("Salom, ALI!", "Ali")).toBe("Salom, {Ism}!");
    expect(App.asTemplate("Salom!", "")).toBe("Salom!");
    expect(App.fillSms(App.asTemplate("Rahmat, Dilshod!", "Dilshod"), { name: "Aziz" })).toBe("Rahmat, Aziz!");
  });
  it("says why a template can't be saved", () => {
    expect(App.templateProblem("", "a")).toContain("nom");
    expect(App.templateProblem("Nom", " ")).toContain("bo'sh");
    expect(App.templateProblem("x".repeat(41), "a")).toContain("40");
    expect(App.templateProblem("To'lov", "Rahmat")).toBeNull();
  });
});
