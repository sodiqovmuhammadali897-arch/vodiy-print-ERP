import { useEffect, useMemo, useState } from "react";
import { listAll, listWhere } from "../../../lib/firestoreDb";
import { drillFor, inPeriod, isSales, recoverable, ROP_PERIODS, ropSummary, type CallReview, type RopPeriod } from "../../../lib/aiRop";
import { sectionLabel } from "../../../lib/crmSettings";
import { useAuth } from "../../../lib/AuthContext";
import AiRopCall from "./AiRopCall";
import type { CrmData } from "./useCrm";

// Sotuv bo'limi → AI ROP (owner 2026-12-22): the owner sees every manager's
// call reviews together, a manager only their own (the rules enforce it).
// The server reviews 10 calls every evening (meta-webhook/callRop.js).
const tone = (n: number) => (n >= 60 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400");

export default function AiRopPage({ crm }: { crm: CrmData }) {
  const auth = useAuth();
  const seeAll = crm.isAdmin && !auth.isManagerAccount;
  const [rows, setRows] = useState<CallReview[] | null>(null);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<RopPeriod>("week");
  const [openId, setOpenId] = useState("");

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
  const save = useMemo(() => recoverable(shown).slice(0, 5), [shown]);
  // Each seller's habit for the week (from all their reviews, not the period).
  const drills = useMemo(() => {
    const by = new Map<string, CallReview[]>();
    for (const r of rows || []) if (r.staff_email) by.set(r.staff_email, [...(by.get(r.staff_email) || []), r]);
    return [...by.values()].flatMap((list) => {
      const d = drillFor(list);
      return d ? [{ ...d, manager: list.find((r) => r.manager)?.manager || "Aniqlanmagan" }] : [];
    });
  }, [rows]);
  const open = (id: string) => {
    setOpenId(id);
    requestAnimationFrame(() => document.getElementById(`rop-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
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
          {drills.length > 0 && (
            <div className="card border border-emerald-300 p-4 dark:border-emerald-800/60">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-400">Shu haftaning bitta mashqi</div>
              {drills.map((d) => (
                <div key={d.manager} className="border-b border-ink-100 py-2 text-sm text-ink-800 last:border-0">
                  {seeAll && <b>{d.manager}: </b>}
                  {d.text}
                  {d.of > 0 && (
                    <span className="text-ink-500">
                      {" "}
                      Bugun {d.of} tadan {d.done} tasida bajarildi.
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          {save.length > 0 && (
            <div className="card border border-amber-300 p-4 dark:border-amber-800/60">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-400">Qaytarsa bo'ladigan bitimlar</div>
              {save.map((r) => (
                <button key={r.id} type="button" onClick={() => open(r.id)} className="flex w-full items-center justify-between gap-3 border-b border-ink-100 py-2 text-left text-sm last:border-0">
                  <span className="text-ink-800">
                    <b>{r.lead_number || "Lid yo'q"}</b>
                    {seeAll && <span className="text-ink-400"> · {r.manager}</span>} — {r.review?.recover_reason || r.review?.topic}
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-brand-600">Ko'rish →</span>
                </button>
              ))}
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
            <div key={r.id} id={`rop-${r.id}`} className="scroll-mt-4">
              <AiRopCall r={r} crm={crm} who={seeAll ? r.manager || "Aniqlanmagan" : "Qo'ng'irog'im"} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? "" : r.id)} />
            </div>
          ))}
          {s.calls === 0 && <div className="card p-8 text-center text-sm text-ink-500">Bu davrda tahlil qilingan qo'ng'iroq yo'q. Har kuni 19:30 da 10 ta qo'ng'iroq tahlil qilinadi.</div>}
          {s.skipped > 0 && <div className="text-xs text-ink-400">{s.skipped} ta qo'ng'iroq sotuv suhbati emas.</div>}
        </>
      )}
    </div>
  );
}
