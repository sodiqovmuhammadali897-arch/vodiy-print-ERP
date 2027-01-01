import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { subscribeOne, upsertOne } from "../../../lib/firestoreDb";
import { fillSms, sendTestSms, smsParts, smsSettings, smsStatus, SMS_AUTO_KINDS, SMS_SAMPLE, type SmsAuto, type SmsAutoKind, type SmsPhone, type SmsSettings as Cfg, type SmsStatus } from "../../../lib/sms";

// Sotuv bo'limi → Sozlamalar → «✉️ SMS (Mois Zvonki orqali)» (2026-12-16,
// mockup approved «Boshla»): each phone's key and today's count, the daily
// cap, the ready texts for the lead card, the automatic SMS (each off
// until switched on). Saved in crm_settings/main.sms; the server reads it
// within a minute (meta-webhook/sms.js).
const AUTO_INFO: Record<SmsAutoKind, { title: string; hint: string }> = {
  accepted: { title: "🧾 Buyurtma qabul qilinganda", hint: "Yangi buyurtma saqlangach 2–3 daqiqada → buyurtma managerining telefonidan. 09:00–21:00, har kuni (kechasi kiritilsa ertalab). Bir saqlashda bir nechta mahsulot bo'lsa — bitta SMS." },
  noanswer: { title: "📞 Javob bermasa", hint: "Lidga chiquvchi qo'ng'iroq qilindi, ko'tarmadi → qo'ng'iroq qilgan telefondan. Bitta lidga kuniga 1 marta." },
  ready: { title: "📦 Buyurtma tayyor bo'lganda", hint: "Buyurtma «Tayyor» holatiga o'tganda → buyurtma managerining telefonidan. Yoqilgandan keyin tayyor bo'lganlarga." },
  debt: { title: "💰 Qarzdorlarga eslatma", hint: "Yetkazilgan, to'lanmagan, 3 kundan oshgan. Haftasiga 1 marta, jami 3 martagacha, 11:00 dan keyin." },
};

export default function SmsSettings() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [status, setStatus] = useState<SmsStatus | null>(null);
  const [statusErr, setStatusErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => subscribeOne<{ sms?: unknown }>("crm_settings", "main", (d) => setCfg((c) => c || smsSettings(d?.sms))), []);
  useEffect(() => {
    smsStatus().then(setStatus).catch((e: Error) => setStatusErr(e.message));
  }, []);
  const month = status?.month || {};

  const save = async () => {
    if (!cfg) return;
    setBusy(true);
    setMsg(null);
    try {
      await upsertOne("crm_settings", "main", { sms: cfg });
      setMsg("Saqlandi — server bir daqiqa ichida yangi sozlamani oladi.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Saqlab bo'lmadi");
    }
    setBusy(false);
  };
  const phones = useMemo(() => status?.phones || [], [status]);
  if (!cfg) return null;

  return (
    <section className="rounded-2xl border border-ink-100 bg-surface p-4">
      <h3 className="font-display text-sm font-extrabold text-ink-900">✉️ SMS (Mois Zvonki orqali)</h3>
      <p className="mb-3 text-xs text-ink-500">SMS managerning o'z telefonidan, SIM-karta orqali ketadi. «Buyurtma qabul qilindi» har kuni 09:00–21:00, qolgan avtomatik SMS'lar 09:00–19:00 (yakshanba va bayramda ketmaydi).</p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <div className="rounded-xl border border-ink-100">
            <div className="border-b border-ink-100 px-3 py-2 text-sm font-semibold">Telefonlar</div>
            {statusErr && <div className="px-3 py-3 text-xs text-rose-600">{statusErr}</div>}
            {!status && !statusErr && <div className="px-3 py-3 text-xs text-ink-400">Tekshirilmoqda…</div>}
            {status && !phones.length && <div className="px-3 py-3 text-xs text-amber-600">Hali birorta telefonga Mois Zvonki kaliti qo'yilmagan — SMS ketmaydi.</div>}
            {phones.map((p) => {
              const ok = p.key && p.check === "ok";
              return (
                <div key={p.line} className="flex items-start gap-3 border-b border-ink-100 px-3 py-2.5 last:border-0">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-rose-500"}`} />
                  <div className="min-w-0 flex-1 text-sm">
                    <b>{p.name || "Noma'lum"}</b> · …{p.line}
                    <div className={`text-xs ${ok ? "text-ink-500" : "text-rose-600"}`}>
                      {!p.key ? "Kalit qo'yilmagan — SMS ketmaydi" : ok ? `Kalit ishlayapti · bugun ${p.today} ta SMS` : `Kalit ishlamayapti: ${p.check || "tekshirilmadi"}`}
                    </div>
                    {p.key && (
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100">
                        <i className="block h-full bg-brand-500" style={{ width: `${Math.min(100, (p.today / (cfg.daily_cap || 1)) * 100)}%` }} />
                      </div>
                    )}
                  </div>
                  {p.key && <span className="text-xs text-ink-400">{p.today} / {cfg.daily_cap}</span>}
                </div>
              );
            })}
          </div>
          <div className="rounded-xl border border-ink-100 p-3">
            <div className="mb-2 text-sm font-semibold">Bir telefondan kuniga ko'pi bilan</div>
            <div className="flex items-center gap-2 text-sm">
              <input type="number" min={1} max={500} className="input w-24" value={cfg.daily_cap} onChange={(e) => setCfg({ ...cfg, daily_cap: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })} />
              <span className="text-ink-500">ta SMS — operator SIM-kartani bloklamasligi uchun</span>
            </div>
          </div>
          <div className="rounded-xl border border-ink-100 p-3">
            <div className="mb-2 text-sm font-semibold">Qo'lda yuboriladigan tayyor matnlar</div>
            <div className="space-y-3">
              {cfg.templates.map((t, i) => (
                <div key={t.key} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input className="input py-1.5 text-sm font-semibold" value={t.label} onChange={(e) => setCfg({ ...cfg, templates: cfg.templates.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                    <button type="button" aria-label="O'chirish" className="rounded-lg p-1 text-rose-500 hover:bg-rose-50" onClick={() => setCfg({ ...cfg, templates: cfg.templates.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <TextBox value={t.text} onChange={(v) => setCfg({ ...cfg, templates: cfg.templates.map((x, j) => (j === i ? { ...x, text: v } : x)) })} />
                </div>
              ))}
              <button type="button" className="w-full rounded-xl border border-dashed border-brand-300 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-300" onClick={() => setCfg({ ...cfg, templates: [...cfg.templates, { key: `t${Date.now().toString(36)}`, label: "Yangi matn", text: "Assalomu alaykum, {Ism}! " }] })}>
                + Matn qo'shish
              </button>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-ink-100">
          <div className="border-b border-ink-100 px-3 py-2 text-sm font-semibold">
            Avtomatik SMS'lar <span className="font-normal text-ink-400">· hammasi o'chiq holda boshlanadi</span>
          </div>
          {SMS_AUTO_KINDS.map((k) => {
            const a = cfg.auto[k];
            return (
              <div key={k} className="flex gap-3 border-b border-ink-100 px-3 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{AUTO_INFO[k].title}</div>
                  <div className="text-xs text-ink-500">{AUTO_INFO[k].hint}</div>
                  <div className="mt-2">
                    {k === "accepted" ? (
                      <AcceptedBox a={a} phones={phones} onChange={(next) => setCfg({ ...cfg, auto: { ...cfg.auto, accepted: next } })} />
                    ) : (
                      <TextBox value={a.text} onChange={(v) => setCfg({ ...cfg, auto: { ...cfg.auto, [k]: { ...a, text: v } } })} />
                    )}
                  </div>
                  <div className="mt-1 text-xs text-ink-400">Bu oy: {Number(month[k] || 0)} ta yuborildi{a.on ? "" : " (o'chiq)"}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={a.on}
                  aria-label={AUTO_INFO[k].title}
                  onClick={() => setCfg({ ...cfg, auto: { ...cfg.auto, [k]: { ...a, on: !a.on } } })}
                  className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${a.on ? "bg-brand-600" : "bg-ink-300"}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${a.on ? "left-[22px]" : "left-0.5"}`} />
                </button>
              </div>
            );
          })}
          <div className="px-3 py-3 text-xs text-ink-500">
            So'zlar: <b>{"{Ism}"}</b> — mijoz ismi, <b>{"{Buyurtma}"}</b> — VP-1234, <b>{"{Muddat}"}</b> va <b>{"{Soat}"}</b> — tayyor bo'lish kuni va soati, <b>{"{Summa}"}</b>, <b>{"{Avans}"}</b>, <b>{"{Qoldiq}"}</b>, <b>{"{Mahsulot}"}</b>, <b>{"{Menejer}"}</b>. Lotin yozuvida 1 SMS = 160 belgi; o‘ va g‘ oddiy o' g' bo'lib ketadi.
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saqlanmoqda…" : "SMS sozlamalarini saqlash"}
        </button>
        {msg && <span className="text-xs text-ink-500">{msg}</span>}
      </div>
    </section>
  );
}

const WORD_CHIPS = [
  ["{Ism}", "Ism"], ["{Buyurtma}", "Buyurtma raqami"], ["{Muddat}", "Kun"], ["{Soat}", "Soat"], ["{Mahsulot}", "Mahsulot"],
  ["{Summa}", "Summa"], ["{Avans}", "To'langan"], ["{Qoldiq}", "Qoldiq"], ["{Menejer}", "Menejer"],
] as const;

// The «qabul qilindi» SMS: the text with its words as buttons, how the
// customer will see it, which phone when the manager has none, a test SMS.
function AcceptedBox({ a, phones, onChange }: { a: SmsAuto; phones: SmsPhone[]; onChange: (next: SmsAuto) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState("");
  const [sending, setSending] = useState(false);
  const preview = fillSms(a.text, SMS_SAMPLE);
  const insert = (word: string) => {
    const el = area.current;
    const at = el ? el.selectionStart : a.text.length;
    const end = el ? el.selectionEnd : a.text.length;
    onChange({ ...a, text: a.text.slice(0, at) + word + a.text.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + word.length, at + word.length);
    });
  };
  const test = async () => {
    setSending(true);
    setTestMsg("");
    try {
      const r = await sendTestSms({ phone: testPhone, text: preview, line: a.fallback_line || "" });
      setTestMsg(`Yuborildi — ${r.sender} telefonidan.`);
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : "Yuborib bo'lmadi");
    }
    setSending(false);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {WORD_CHIPS.map(([word, label]) => (
          <button key={word} type="button" className="chip bg-brand-50 text-brand-700 hover:bg-brand-100" onClick={() => insert(word)}>
            + {label}
          </button>
        ))}
      </div>
      <TextBox areaRef={area} value={a.text} onChange={(text) => onChange({ ...a, text })} />
      <div className="rounded-xl bg-ink-100 px-3 py-2 text-sm text-ink-800">
        <div className="mb-1 text-[11px] font-semibold text-ink-500">Mijoz shunday ko'radi (namuna)</div>
        {preview}
      </div>
      <label className="block text-xs text-ink-500">
        Managerning telefoni ulanmagan bo'lsa
        <select className="input mt-1 text-sm" value={a.fallback_line || ""} onChange={(e) => onChange({ ...a, fallback_line: e.target.value })}>
          <option value="">Yubormaslik</option>
          {phones.filter((p) => p.key).map((p) => (
            <option key={p.line} value={p.line}>{p.name || "Noma'lum"} telefonidan (…{p.line})</option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-44 py-1.5 text-sm" placeholder="+998 raqamingiz" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
        <button type="button" className="btn-secondary" disabled={sending || !testPhone.trim()} onClick={() => void test()}>
          {sending ? "Yuborilmoqda…" : "Sinov SMS"}
        </button>
        {testMsg && <span className="text-xs text-ink-500">{testMsg}</span>}
      </div>
    </div>
  );
}

function TextBox({ value, onChange, areaRef }: { value: string; onChange: (v: string) => void; areaRef?: React.Ref<HTMLTextAreaElement> }) {
  const p = smsParts(fillSms(value, SMS_SAMPLE));
  return (
    <div>
      <textarea ref={areaRef} className="input min-h-[64px] w-full text-sm" value={value} maxLength={480} onChange={(e) => onChange(e.target.value)} />
      <div className={`text-right text-[11px] ${p.parts > 1 || p.unicode ? "text-amber-600" : "text-ink-400"}`}>
        ~{p.chars} belgi · {p.parts} ta SMS{p.unicode ? " · kirill/maxsus harf — 70 belgidan" : ""}
      </div>
    </div>
  );
}
