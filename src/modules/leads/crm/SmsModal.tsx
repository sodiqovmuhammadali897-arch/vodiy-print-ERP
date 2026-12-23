import { useEffect, useMemo, useState } from "react";
import Modal from "../../../components/ui/Modal";
import { deleteOne, insertOne, subscribeOne, subscribeWhere, updateOne, upsertOne } from "../../../lib/firestoreDb";
import { useAuth } from "../../../lib/AuthContext";
import {
  asTemplate,
  fillSms,
  firstName,
  sendSms,
  smsParts,
  smsSettings,
  smsStatus,
  templateProblem,
  type PersonalSmsTemplate,
  type SmsStatus,
} from "../../../lib/sms";
import type { Lead } from "../../../lib/types";

// «✉️ SMS» on the lead card (2026-12-16, mockup approved «Boshla»): a ready
// text or one's own, sent through Mois Zvonki from the lead's mas'ul's phone
// (meta-webhook/sms.js); the server puts it on the lead's timeline.
// 2026-12-18 (mockup approved «Boshla»): «＋ Yangi shablon» and «💾 Shablon
// sifatida saqlash» — a seller's own templates (👤, sms_templates, only they
// see them, ✎ / ✕); the owner may save one «Hamma uchun» (crm_settings.sms).
const chipCls = (on: boolean, mine = false) =>
  `inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold ${
    on ? "border-brand-500 bg-brand-500/10 text-brand-700" : mine ? "border-violet-300 text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:text-violet-300" : "border-ink-200 text-ink-600 hover:bg-ink-50"
  }`;

export default function SmsModal({ lead, onClose, onSent, initialText }: { lead: Lead; onClose: () => void; onSent: (msg: string) => void; initialText?: string }) {
  const { user, isAdmin, isManagerAccount } = useAuth();
  const me = String(user?.email || "").toLowerCase();
  const owner = isAdmin && !isManagerAccount;
  const [raw, setRaw] = useState<unknown>(null);
  const [mine, setMine] = useState<PersonalSmsTemplate[]>([]);
  const [status, setStatus] = useState<SmsStatus | null>(null);
  const [statusErr, setStatusErr] = useState("");
  // A ready text from elsewhere (AI ROP's next step) starts as one's own.
  const [picked, setPicked] = useState<string>(initialText ? "own" : "");
  const [text, setText] = useState(initialText || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // The «save as template» panel: a new one, or editing my template `editId`.
  const [saving, setSaving] = useState<{ editId: string | null; label: string; shared: boolean } | null>(null);
  const [saveMsg, setSaveMsg] = useState("");

  useEffect(() => subscribeOne<{ sms?: unknown }>("crm_settings", "main", (d) => setRaw(d?.sms ?? null)), []);
  useEffect(() => (me ? subscribeWhere<PersonalSmsTemplate>("sms_templates", "owner_email", me, (rows) => setMine(rows)) : undefined), [me]);
  useEffect(() => {
    smsStatus(lead.id).then(setStatus).catch((e: Error) => setStatusErr(e.message));
  }, [lead.id]);
  const cfg = useMemo(() => smsSettings(raw), [raw]);
  const name = firstName(lead.full_name);

  const pick = (key: string, tpl: string | null) => {
    setPicked(key);
    setSaving(null);
    setSaveMsg("");
    setText(tpl ? fillSms(tpl, { name }) : "");
  };
  // The first ready text from the start.
  useEffect(() => {
    if (!picked && cfg.templates.length) pick(cfg.templates[0].key, cfg.templates[0].text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  // What goes out: {Ism} → this customer's name (an edited template may keep it).
  const outText = fillSms(text, { name });
  const p = smsParts(outText);
  const from = status?.from;
  const pickedMine = mine.find((t) => `my_${t.id}` === picked) || null;
  // Saving makes sense for one's own text, or a ready text that was changed.
  const canSave = !!text.trim() && !saving;

  const send = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await sendSms({ lead_id: lead.id, text: outText });
      onSent(`✉️ SMS yuborildi — ${r.sender} telefonidan (…${r.line})`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "SMS ketmadi");
    } finally {
      setBusy(false);
    }
  };

  const saveTemplate = async () => {
    if (!saving) return;
    const body = asTemplate(text, name);
    const problem = templateProblem(saving.label, body);
    if (problem) return setSaveMsg(problem);
    setSaveMsg("");
    try {
      if (saving.editId) {
        await updateOne("sms_templates", saving.editId, { owner_email: me, label: saving.label.trim(), text: body });
        setSaveMsg("✓ Shablon yangilandi");
      } else if (saving.shared && owner) {
        const templates = [...cfg.templates, { key: `t${Date.now().toString(36)}`, label: saving.label.trim(), text: body }];
        await upsertOne("crm_settings", "main", { sms: { ...cfg, templates } });
        setSaveMsg("✓ Hamma uchun saqlandi");
      } else {
        const row = await insertOne("sms_templates", { owner_email: me, label: saving.label.trim(), text: body });
        setPicked(`my_${row.id}`);
        setSaveMsg("✓ Saqlandi — faqat sizga ko'rinadi");
      }
      setSaving(null);
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Saqlab bo'lmadi");
    }
  };

  const removeMine = async (t: PersonalSmsTemplate) => {
    if (!window.confirm(`«${t.label}» shablonini o'chiraymi?`)) return;
    await deleteOne("sms_templates", t.id).catch((e: Error) => setSaveMsg(e.message));
    if (picked === `my_${t.id}`) pick("own", null);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="✉️ SMS yuborish"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Bekor
          </button>
          <button type="button" className="btn-primary" disabled={busy || !outText.trim()} onClick={() => void send()}>
            {busy ? "Yuborilmoqda…" : "Yuborish"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="text-ink-500">
          {lead.full_name || "Mijoz"} · {lead.phone}
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">Tayyor matnlar</div>
          <div className="flex flex-wrap gap-2">
            {cfg.templates.map((t) => (
              <button key={t.key} type="button" onClick={() => pick(t.key, t.text)} className={chipCls(picked === t.key)}>
                {t.label}
              </button>
            ))}
            {mine.map((t) => (
              <span key={t.id} className={chipCls(picked === `my_${t.id}`, true)}>
                <button type="button" onClick={() => pick(`my_${t.id}`, t.text)} title="Shaxsiy shablon — faqat sizga ko'rinadi">
                  👤 {t.label}
                </button>
                {picked === `my_${t.id}` && (
                  <>
                    <button
                      type="button"
                      aria-label="O'zgartirish"
                      title="O'zgartirish"
                      className="ml-1 text-ink-400 hover:text-ink-700"
                      onClick={() => {
                        setText(t.text);
                        setSaving({ editId: t.id, label: t.label, shared: false });
                        setSaveMsg("");
                      }}
                    >
                      ✎
                    </button>
                    <button type="button" aria-label="O'chirish" title="O'chirish" className="text-ink-400 hover:text-rose-600" onClick={() => void removeMine(t)}>
                      ✕
                    </button>
                  </>
                )}
              </span>
            ))}
            <button
              type="button"
              onClick={() => {
                pick("own", null);
                setText(name ? `Assalomu alaykum, ${name}! ` : "Assalomu alaykum! ");
              }}
              className={chipCls(picked === "own")}
            >
              O'zim yozaman
            </button>
            <button
              type="button"
              onClick={() => {
                pick("new", null);
                setSaving({ editId: null, label: "", shared: false });
              }}
              className={`rounded-full border border-dashed px-3 py-1.5 text-xs font-semibold ${picked === "new" ? "border-brand-500 bg-brand-500/10 text-brand-700" : "border-brand-400 text-brand-600 hover:bg-brand-50"}`}
            >
              ＋ Yangi shablon
            </button>
          </div>
        </div>
        <textarea
          className="input min-h-[120px] w-full"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={640}
          placeholder={picked === "new" ? "Shablon matnini yozing. Mijoz ismi o'rniga {Ism} yozing — o'zi qo'yiladi." : undefined}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-ink-500">
            {p.chars} / {p.limit} belgi ·{" "}
            <b className={p.parts > 1 ? "text-amber-600" : "text-emerald-600"}>{p.parts || 0} ta SMS</b>
            {p.unicode && <span className="text-amber-600"> · kirill/maxsus harf bor — har SMS 70 belgi</span>}
            {pickedMine && <span className="text-violet-600 dark:text-violet-300"> · 👤 shaxsiy shablon — faqat sizga ko'rinadi</span>}
          </span>
          <span className="flex items-center gap-3">
            {canSave && (
              <button
                type="button"
                className="font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                onClick={() => {
                  setSaving({ editId: null, label: "", shared: false });
                  setSaveMsg("");
                }}
              >
                💾 Shablon sifatida saqlash
              </button>
            )}
            {from && (
              <span className="text-ink-400">
                Bugun: {from.today} / {status?.cap}
              </span>
            )}
          </span>
        </div>
        {saving && (
          <div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
            <div className="text-xs text-ink-500">{saving.editId ? "Shablonni o'zgartirish" : "Shablon nomi"}</div>
            <input
              className="input w-full"
              value={saving.label}
              maxLength={40}
              autoFocus
              placeholder="Masalan: To'lov qabul qilindi"
              onChange={(e) => setSaving({ ...saving, label: e.target.value })}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!saving.editId && (
                <div className="inline-flex overflow-hidden rounded-lg border border-ink-200 text-xs font-semibold">
                  <button type="button" className={`px-3 py-1.5 ${!saving.shared ? "bg-brand-600 text-white" : "text-ink-500"}`} onClick={() => setSaving({ ...saving, shared: false })}>
                    Faqat menga
                  </button>
                  <button
                    type="button"
                    disabled={!owner}
                    title={owner ? "" : "«Hamma uchun» shablonni faqat rahbar saqlaydi"}
                    className={`px-3 py-1.5 ${saving.shared ? "bg-brand-600 text-white" : "text-ink-500"} disabled:opacity-40`}
                    onClick={() => setSaving({ ...saving, shared: true })}
                  >
                    Hamma uchun
                  </button>
                </div>
              )}
              <span className="ml-auto flex gap-2">
                <button type="button" className="btn-secondary py-1.5" onClick={() => setSaving(null)}>
                  Bekor
                </button>
                <button type="button" className="btn-primary bg-emerald-600 py-1.5 hover:bg-emerald-700" onClick={() => void saveTemplate()}>
                  Saqlash
                </button>
              </span>
            </div>
            <div className="text-[11px] text-ink-500">
              Mijoz ismi o'rniga <b>{"{Ism}"}</b> yoziladi (bu mijozning ismi o'zi almashtiriladi). «Hamma uchun» — faqat rahbar tanlay oladi.
            </div>
          </div>
        )}
        {saveMsg && <div className={`text-xs ${saveMsg.startsWith("✓") ? "text-emerald-600" : "text-rose-600"}`}>{saveMsg}</div>}
        <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900 dark:border-brand-900/50 dark:bg-brand-900/20 dark:text-brand-100">
          {from ? (
            <>
              📱 <b>{from.mine ? "Sizning telefoningizdan" : `${from.name} telefonidan`}</b> ketadi (…{from.line}, SIM-karta orqali)
              {from.mine ? "" : " — lid mas'uli"}. Mijoz javob yozsa — shu telefonga keladi.
            </>
          ) : statusErr ? (
            <>⚠ {statusErr}</>
          ) : status ? (
            <>⚠ Lid mas'ulining ish raqamiga Mois Zvonki kaliti qo'yilmagan — SMS ketmaydi.</>
          ) : (
            <>📱 Tekshirilmoqda…</>
          )}
        </div>
        {err && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}
      </div>
    </Modal>
  );
}
