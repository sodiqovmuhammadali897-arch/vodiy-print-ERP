import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { taskTypeInfo } from "../../lib/crm";
import { dayLabelShort, daysOf, onTimeToReach, reasonCounts, reasonText, REASONS, type LateReason } from "../../lib/taskWhy";
import type { KpiRow } from "./useKpiMonth";

// «Vazifalar nega 79%?» under the KPI card's «Batafsil» (2026-12-04): the
// month's tasks — due, on time, late — what brings the % back, the late
// ones by reason and by day, and each late task with its reason.
const short = (n: number) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toString().replace(".", ",")} mln` : n >= 1e3 ? `${Math.round(n / 1e3)} ming` : String(Math.round(n)));

export default function TaskWhy({ row, threshold }: { row: KpiRow; threshold: number }) {
  const doc = row.amo;
  const [reason, setReason] = useState<LateReason | "">("");
  const [all, setAll] = useState(false);
  const late = useMemo(() => doc?.late_list || [], [doc]);
  const counts = useMemo(() => reasonCounts(late), [late]);
  const days = useMemo(() => daysOf(doc?.by_day), [doc]);
  if (!doc || !doc.due) return null;
  const real = doc.pct ?? (doc.due ? (doc.on_time / doc.due) * 100 : null);
  const need = onTimeToReach(doc.due, doc.on_time, threshold);
  const shown = late.filter((r) => !reason || r.reason === reason);
  const list = all ? shown : shown.slice(0, 8);
  const maxDue = Math.max(1, ...days.map((d) => d.due));
  const bonus = row.result.collectPotential;
  const pctLabel = real === null ? "—" : `${String(Math.round(real * 10) / 10).replace(".", ",")}%`;

  return (
    <div className="card p-4 sm:p-5">
      <h3 className="font-display text-base font-bold text-ink-900">📉 Vazifalar nega {pctLabel}?</h3>
      {row.taskFree && <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">Bu oy vazifalar sharti istisno — KPI'da 100% hisoblanadi. Pastda haqiqiy holat.</p>}

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-ink-50 px-3 py-2">
          <div className="text-xl font-bold text-ink-900" data-no-count>{doc.due}</div>
          <div className="text-[11px] text-ink-500">muddati kelgan</div>
        </div>
        <div className="rounded-xl bg-ink-50 px-3 py-2">
          <div className="text-xl font-bold text-emerald-600" data-no-count>{doc.on_time}</div>
          <div className="text-[11px] text-ink-500">o'z vaqtida</div>
        </div>
        <div className="rounded-xl bg-ink-50 px-3 py-2">
          <div className="text-xl font-bold text-rose-600" data-no-count>{doc.late}</div>
          <div className="text-[11px] text-ink-500">kechikkan</div>
        </div>
      </div>

      {!row.taskFree && need > 0 && (
        <div className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:bg-sky-900/20 dark:text-sky-200">
          🎯 {threshold}% ga chiqish uchun: <b>keyingi {need} ta zadachani vaqtida bajaring</b>
          {bonus > 0 ? ` — shunda ${short(bonus)} kirim bonusi ochiladi.` : "."}
        </div>
      )}

      {late.length > 0 && (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[{ key: "" as const, label: "Hammasi", n: late.length }, ...REASONS.map((r) => ({ key: r.key, label: r.label, n: counts[r.key] }))]
              .filter((x) => x.n > 0)
              .map((x) => (
                <button
                  key={x.key || "all"}
                  type="button"
                  onClick={() => setReason(x.key)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${reason === x.key ? "border-rose-600 bg-rose-600 text-white" : "border-rose-200 bg-surface text-rose-700 dark:border-rose-800 dark:text-rose-300"}`}
                >
                  {x.label} {x.n}
                </button>
              ))}
          </div>

          {days.length > 0 && (
            <div className="mt-3 flex items-end gap-1.5 overflow-x-auto pb-1">
              {days.map((d) => (
                <div key={d.day} className="flex w-9 shrink-0 flex-col items-center text-[10px] text-ink-500" title={`${dayLabelShort(d.day)}: ${d.due} ta, kechikkan ${d.late}`}>
                  <div className="flex h-14 w-full flex-col justify-end overflow-hidden rounded-md bg-ink-50">
                    <div className="bg-rose-400" style={{ height: `${(d.late / maxDue) * 100}%` }} />
                    <div className="bg-emerald-400" style={{ height: `${((d.due - d.late) / maxDue) * 100}%` }} />
                  </div>
                  <span className="mt-0.5">{dayLabelShort(d.day)}</span>
                  <b className={d.late ? "text-rose-600" : "text-ink-400"}>{d.late}</b>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-100">
            {list.map((r) => {
              const t = taskTypeInfo(r.type);
              return (
                <div key={r.id} className="grid grid-cols-[78px_1fr] gap-2 px-3 py-2 text-sm">
                  <div className="text-xs text-ink-500">
                    <b className="block text-[13px] text-ink-900">{dayLabelShort(r.due_date)}</b>
                    {r.due_time}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">
                      {r.lead_id ? (
                        <Link to={`/leads/${r.lead_id}`} className="text-brand-600 hover:underline">
                          {r.lead || "Lid"}
                        </Link>
                      ) : (
                        r.lead || "Lid"
                      )}{" "}
                      — {t.icon} {t.label}
                    </div>
                    <div className="text-xs text-ink-600">
                      <b className="text-rose-600">{REASONS.find((x) => x.key === r.reason)?.label}:</b> {reasonText(r)}
                    </div>
                  </div>
                </div>
              );
            })}
            {shown.length > list.length && (
              <button type="button" onClick={() => setAll(true)} className="block w-full px-3 py-2 text-center text-sm font-semibold text-brand-600">
                … yana {shown.length - list.length} ta — hammasini ko'rish
              </button>
            )}
          </div>
        </>
      )}
      {!late.length && <p className="mt-3 text-sm text-emerald-700">Bu oy kechikkan zadacha yo'q 👍</p>}
      <p className="mt-2 text-[11px] text-ink-400">Ro'yxat har 30 daqiqada yangilanadi. Zadacha muddatidan 30 daqiqa o'tsa, menejer va rahbarga Telegram'da darhol xabar boradi.</p>
    </div>
  );
}
