import { useEffect, useMemo, useState } from "react";
import Modal from "../../../components/ui/Modal";
import { subscribeOne } from "../../../lib/firestoreDb";
import { fillSms, firstName, sendSms, smsParts, smsSettings, smsStatus, type SmsStatus } from "../../../lib/sms";
import type { Lead } from "../../../lib/types";

// «✉️ SMS» on the lead card (2026-12-16, mockup approved «Boshla»): a ready
// text or one's own, sent through Mois Zvonki from the manager's own phone
// (meta-webhook/sms.js); the server puts it on the lead's timeline.
export default function SmsModal({ lead, onClose, onSent }: { lead: Lead; onClose: () => void; onSent: (msg: string) => void }) {
  const [raw, setRaw] = useState<unknown>(null);
  const [status, setStatus] = useState<SmsStatus | null>(null);
  const [statusErr, setStatusErr] = useState("");
  const [picked, setPicked] = useState<string>("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => subscribeOne<{ sms?: unknown }>("crm_settings", "main", (d) => setRaw(d?.sms ?? null)), []);
  useEffect(() => {
    smsStatus(lead.id).then(setStatus).catch((e: Error) => setStatusErr(e.message));
  }, []);
  const cfg = useMemo(() => smsSettings(raw), [raw]);
  const name = firstName(lead.full_name);

  const pick = (key: string) => {
    setPicked(key);
    const t = cfg.templates.find((x) => x.key === key);
    setText(t ? fillSms(t.text, { name }) : "");
  };
  // The first ready text from the start.
  useEffect(() => {
    if (!picked && cfg.templates.length) pick(cfg.templates[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  const p = smsParts(text);
  const from = status?.from;
  const send = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await sendSms({ lead_id: lead.id, text });
      onSent(`✉️ SMS yuborildi — ${r.sender} telefonidan (…${r.line})`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "SMS ketmadi");
    } finally {
      setBusy(false);
    }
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
          <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>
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
              <button
                key={t.key}
                type="button"
                onClick={() => pick(t.key)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${picked === t.key ? "border-brand-500 bg-brand-500/10 text-brand-700" : "border-ink-200 text-ink-600 hover:bg-ink-50"}`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setPicked("own");
                setText(name ? `Assalomu alaykum, ${name}! ` : "Assalomu alaykum! ");
              }}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${picked === "own" ? "border-brand-500 bg-brand-500/10 text-brand-700" : "border-ink-200 text-ink-600 hover:bg-ink-50"}`}
            >
              O'zim yozaman
            </button>
          </div>
        </div>
        <textarea className="input min-h-[120px] w-full" value={text} onChange={(e) => setText(e.target.value)} maxLength={640} />
        <div className="flex justify-between text-xs">
          <span className="text-ink-500">
            {p.chars} / {p.limit} belgi ·{" "}
            <b className={p.parts > 1 ? "text-amber-600" : "text-emerald-600"}>{p.parts || 0} ta SMS</b>
            {p.unicode && <span className="text-amber-600"> · kirill/maxsus harf bor — har SMS 70 belgi</span>}
          </span>
          {from && (
            <span className="text-ink-400">
              Bugun: {from.today} / {status?.cap}
            </span>
          )}
        </div>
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
