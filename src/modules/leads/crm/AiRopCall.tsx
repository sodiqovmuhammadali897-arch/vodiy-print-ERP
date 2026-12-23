import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getOne } from "../../../lib/firestoreDb";
import { momentSeconds, ROP_STEPS, taskSlot, type CallReview } from "../../../lib/aiRop";
import { addLeadTask } from "../../../lib/crmService";
import { formatDate, formatDateTime } from "../../../lib/format";
import type { Lead } from "../../../lib/types";
import SmsModal from "./SmsModal";
import { useLeadHref } from "./leadLink";
import type { CrmData } from "./useCrm";

// One reviewed call (mockup approved 2026-12-23): the head of sales' verdict,
// what the customer wants, the key moments («aytildi» → «shunday deyish
// mumkin edi», ▶ plays the recording from there) and the next step.
const mm = (s = 0) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const tone = (n: number) => (n >= 60 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400");
const CHIP: Record<string, string> = {
  ha: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  qisman: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  "yo'q": "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
};
const MARK: Record<string, string> = { yaxshi: "✅", chala: "🟡", xato: "❌" };
const head = "text-xs font-bold uppercase tracking-wider text-ink-400";

export default function AiRopCall({ r, crm, who, open, onToggle }: { r: CallReview; crm: CrmData; who: string; open: boolean; onToggle: () => void }) {
  const leadHref = useLeadHref();
  const audio = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [smsLead, setSmsLead] = useState<Lead | null>(null);
  const v = r.review || {};
  const next = v.next_action;

  // ▶ from a moment: the recording is loaded on the first click.
  const play = async (sec: number) => {
    setMsg("");
    let url = src;
    if (!url) {
      const call = await getOne<{ recording_url?: string }>("calls", r.call_id || r.id).catch(() => null);
      url = call?.recording_url || "";
      if (!url) return setMsg("Yozuv topilmadi");
      setSrc(url);
    }
    const seek = () => {
      const a = audio.current;
      if (!a) return;
      const go = () => {
        try {
          a.currentTime = sec;
        } catch {
          /* the file can't be sought: plays from the start */
        }
        void a.play().catch(() => undefined);
      };
      if (a.readyState >= 1) go();
      else {
        a.addEventListener("loadedmetadata", go, { once: true });
        a.load();
      }
    };
    requestAnimationFrame(seek);
  };

  const lead = async () => {
    const l = r.lead_id ? await getOne<Lead>("leads", r.lead_id).catch(() => null) : null;
    if (!l) setMsg("Lid topilmadi yoki boshqa menejerda");
    return l;
  };

  const addTask = async () => {
    setBusy("task");
    setMsg("");
    try {
      const l = await lead();
      if (!l) return;
      const { date, time } = taskSlot(next?.when, Date.now());
      await addLeadTask(l, "follow_up", date, time, next?.what || "AI ROP: qayta aloqa", crm.actor);
      setMsg(`✓ Zadacha qo'yildi: ${formatDate(date)} ${time}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Zadacha qo'yilmadi");
    } finally {
      setBusy("");
    }
  };

  const openSms = async () => {
    setBusy("sms");
    setMsg("");
    const l = await lead();
    if (l) setSmsLead(l);
    setBusy("");
  };

  return (
    <div className="card p-4">
      <button type="button" onClick={onToggle} className="block w-full text-left" aria-expanded={open}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <b className="text-sm text-ink-900">{who}</b>
              <span className="text-xs text-ink-400">
                {r.direction === "out" ? "chiquvchi" : "kiruvchi"} · {mm(r.duration)} · {r.at ? formatDateTime(r.at) : ""}
                {r.lead_number ? ` · ${r.lead_number}` : ""}
                {r.lead_source ? ` · ${r.lead_source}` : ""}
              </span>
            </div>
            <div className="mt-1 text-sm text-ink-700">{v.topic}</div>
          </div>
          <div className="shrink-0 text-right">
            <b className={`font-display text-2xl ${tone(v.score || 0)}`}>{v.score}</b>
            <span className="text-xs text-ink-400">/100</span>
          </div>
        </div>
        {v.verdict && (
          <div className={`mt-2 rounded-lg border px-3 py-2 text-sm text-ink-800 ${v.recoverable ? "border-amber-300 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-900/20" : "border-ink-200 bg-ink-50"}`}>{v.verdict}</div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {ROP_STEPS.map((st) => {
            const x = (v.steps || []).find((s) => s.key === st.key);
            if (!x || !CHIP[x.done]) return null;
            return (
              <span key={st.key} title={x.note} className={`rounded-md px-2 py-0.5 text-xs font-semibold ${CHIP[x.done]}`}>
                {st.title}
              </span>
            );
          })}
          <span className="ml-auto text-sm font-semibold text-brand-600">{open ? "Yopish ▴" : "Batafsil ▾"}</span>
        </div>
      </button>

      {open && (
        <div className="mt-4 space-y-4 border-t border-ink-100 pt-4">
          {v.customer && (
            <div>
              <div className={`${head} mb-2`}>Mijoz aslida nima xohlaydi</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["Ehtiyoj", v.customer.need],
                    ["Muddat", v.customer.deadline],
                    ["Xavotir", v.customer.worry],
                  ] as const
                ).map(([k, val]) => (
                  <div key={k} className="rounded-lg bg-ink-50 px-3 py-2">
                    <div className="text-xs text-ink-400">{k}</div>
                    <div className="text-sm text-ink-800">{val || "—"}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!!v.moments?.length && (
            <div>
              <div className={`${head} mb-1`}>Suhbatdagi muhim daqiqalar</div>
              {v.moments.map((m, i) => (
                <div key={i} className="flex gap-3 border-b border-ink-100 py-3 last:border-0">
                  <button type="button" onClick={() => void play(momentSeconds(m.time, r.duration))} className="h-fit w-14 shrink-0 text-left text-sm font-bold tabular-nums text-brand-600" title="Yozuvni shu joydan eshitish">
                    ▶ {m.time}
                  </button>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-sm font-semibold text-ink-900">
                      {MARK[m.kind] || "•"} {m.title}
                    </div>
                    {m.said && (
                      <div className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">
                        <div className="text-[11px] font-bold uppercase text-ink-400">Aytildi</div>«{m.said.replace(/^«|»$/g, "")}»
                      </div>
                    )}
                    {m.kind !== "yaxshi" && m.better && (
                      <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-ink-800 dark:border-emerald-800/60 dark:bg-emerald-900/20">
                        <div className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Shunday deyish mumkin edi</div>«{m.better.replace(/^«|»$/g, "")}»
                      </div>
                    )}
                    {m.kind !== "yaxshi" && m.why && <div className="text-xs text-ink-500">Nega: {m.why}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!v.moments?.length && (
            <div className="space-y-1 text-sm text-ink-700">
              <div>👍 {v.best}</div>
              <div>⚠️ {v.missed}</div>
              <div className="rounded-lg bg-brand-50 px-3 py-2 text-ink-800 dark:bg-brand-900/30">💡 {v.advice}</div>
            </div>
          )}

          {next && next.when !== "kerak emas" && (
            <div className="rounded-xl border border-brand-300 p-3 dark:border-brand-800">
              <div className={`${head} mb-1`}>Endi nima qilish kerak ({next.when})</div>
              <div className="text-sm text-ink-800">{next.what}</div>
              {next.message && <div className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">Tayyor xabar: «{next.message.replace(/^«|»$/g, "")}»</div>}
              {r.lead_id && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void addTask()}>
                    {busy === "task" ? "Qo'yilmoqda…" : "+ Zadacha qo'yish"}
                  </button>
                  {next.message && (
                    <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => void openSms()}>
                      ✉️ SMS yuborish
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-4 text-sm font-semibold text-brand-600">
            <button type="button" onClick={() => void play(0)}>
              ▶ Butun yozuv
            </button>
            {r.lead_id && <Link to={leadHref(r.lead_id)}>Lidni ochish</Link>}
          </div>
        </div>
      )}

      {src && <audio ref={audio} controls preload="metadata" src={src} className="mt-3 h-9 w-full" />}
      {msg && <div className="mt-2 text-sm text-ink-700">{msg}</div>}
      {smsLead && <SmsModal lead={smsLead} initialText={next?.message || ""} onClose={() => setSmsLead(null)} onSent={(m) => setMsg(m)} />}
    </div>
  );
}
