import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getOne, listAll, listWhere } from "../../../lib/firestoreDb";
import { inPeriod, isSales, ROP_PERIODS, ROP_STEPS, ropSummary, type CallReview, type RopPeriod } from "../../../lib/aiRop";
import { formatDateTime } from "../../../lib/format";
import { sectionLabel } from "../../../lib/crmSettings";
import { useAuth } from "../../../lib/AuthContext";
import { useLeadHref } from "./leadLink";
import type { CrmData } from "./useCrm";

// Sotuv bo'limi → AI ROP (owner 2026-12-22): the owner sees every manager's
// call reviews together, a manager only their own (the rules enforce it).
const mm = (s = 0) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const tone = (n: number) => (n >= 60 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400");
const CHIP: Record<string, string> = {
  ha: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  qisman: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  "yo'q": "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
};

export default function AiRopPage({ crm }: { crm: CrmData }) {
  const auth = useAuth();
  const seeAll = crm.isAdmin && !auth.isManagerAccount;
  const [rows, setRows] = useState<CallReview[] | null>(null);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<RopPeriod>("week");
  const leadHref = useLeadHref();

  useEffect(() => {
    let alive = true;
    const load = seeAll ? listAll<CallReview>("call_reviews") : listWhere<CallReview>("call_reviews", "staff_email", crm.email);
    load
      .then((r) => alive && setRows(r))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "O'qib bo'lmadi"));
    return () => {
      alive = false;
    };
  }, [seeAll, crm.email]);

  const shown = useMemo(() => inPeriod(rows || [], period).sort((a, b) => String(b.at).localeCompare(String(a.at))), [rows, period]);
  const s = useMemo(() => ropSummary(shown), [shown]);
  const play = async (r: CallReview) => {
    const tab = window.open("", "_blank");
    const call = await getOne<{ recording_url?: string }>("calls", r.call_id || r.id).catch(() => null);
    if (call?.recording_url && tab) tab.location.href = call.recording_url;
    else {
      tab?.close();
      window.alert("Yozuv topilmadi");
    }
  };

  const Tile = ({ n, label }: { n: string | number; label: string }) => (
    <div className="card p-3">
      <div className="font-display text-2xl font-bold text-ink-900">{n}</div>
      <div className="text-xs text-ink-500">{label}</div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink-900">
          {sectionLabel("airop")}
          {!seeAll && <span className="ml-2 text-base font-semibold text-ink-500">— mening qo'ng'iroqlarim</span>}
        </h1>
        <div className="inline-flex rounded-xl border border-ink-200 bg-surface p-1">
          {ROP_PERIODS.map((p) => (
            <button key={p.key} type="button" onClick={() => setPeriod(p.key)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${period === p.key ? "bg-brand-600 text-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {error && <div className="card p-4 text-sm text-rose-600">{error}</div>}
      {!rows && !error && <div className="card p-8 text-center text-sm text-ink-500">Yuklanmoqda…</div>}
      {rows && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile n={s.calls} label="tahlil qilingan qo'ng'iroq" />
            <Tile n={s.score ?? "—"} label="o'rtacha ball / 100" />
            <Tile n={s.next} label="keyingi qadam bilan" />
            <Tile n={s.none} label="aniq kelishuvsiz" />
          </div>
          {seeAll && s.managers.length > 0 && (
            <div className="card p-4">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-400">Menejerlar</div>
              {s.managers.map((m) => (
                <div key={m.name} className="flex items-center justify-between border-b border-ink-100 py-2 text-sm last:border-0">
                  <span className="text-ink-800">
                    {m.name} <span className="text-ink-400">· {m.calls} ta</span>
                  </span>
                  <b className={`text-base ${tone(m.score)}`}>{m.score}</b>
                </div>
              ))}
            </div>
          )}
          {!seeAll && s.tip && (
            <div className="card border border-emerald-300 p-4 text-sm text-ink-800">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-400">Bugungi bitta vazifa</div>
              {s.tip}
            </div>
          )}
          {s.weak.length > 0 && (
            <div className="card p-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">Ko'p tushib qoladi</div>
              {s.weak.map((w) => (
                <div key={w.key} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                  <span className="text-ink-800">{w.title}</span>
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-32 overflow-hidden rounded-full bg-ink-100">
                      <span className="block h-2 rounded-full bg-rose-400" style={{ width: `${w.share}%` }} />
                    </span>
                    <span className="w-10 text-right text-xs text-ink-500">{w.share}%</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          {shown.filter(isSales).map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex items-center gap-2">
                <b className="text-sm text-ink-900">{seeAll ? r.manager || "Aniqlanmagan" : "Qo'ng'irog'im"}</b>
                <span className="text-xs text-ink-400">
                  {r.direction === "out" ? "chiquvchi" : "kiruvchi"} · {mm(r.duration)} · {r.at ? formatDateTime(r.at) : ""}
                </span>
                <b className={`ml-auto text-xl ${tone(r.review?.score || 0)}`}>{r.review?.score}</b>
              </div>
              <div className="mt-1 text-sm text-ink-700">{r.review?.topic}</div>
              <div className="mt-2 flex flex-wrap gap-1">
                {ROP_STEPS.map((st) => {
                  const x = (r.review?.steps || []).find((v) => v.key === st.key);
                  if (!x || !CHIP[x.done]) return null;
                  return (
                    <span key={st.key} title={x.note} className={`rounded-md px-2 py-0.5 text-xs font-semibold ${CHIP[x.done]}`}>
                      {st.title}
                    </span>
                  );
                })}
              </div>
              <div className="mt-2 space-y-1 text-sm text-ink-700">
                <div>👍 {r.review?.best}</div>
                <div>⚠️ {r.review?.missed}</div>
              </div>
              <div className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-ink-800 dark:bg-brand-900/30">💡 {r.review?.advice}</div>
              <div className="mt-2 flex gap-4 text-sm font-semibold text-brand-600">
                <button type="button" onClick={() => void play(r)}>▶ Yozuv</button>
                {r.lead_id && <Link to={leadHref(r.lead_id)}>Lidni ochish</Link>}
              </div>
            </div>
          ))}
          {s.calls === 0 && <div className="card p-8 text-center text-sm text-ink-500">Bu davrda tahlil qilingan qo'ng'iroq yo'q.</div>}
          {s.skipped > 0 && <div className="text-xs text-ink-400">{s.skipped} ta qo'ng'iroq sotuv suhbati emas.</div>}
        </>
      )}
    </div>
  );
}
