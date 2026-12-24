import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { subscribeOne } from "../../../lib/firestoreDb";
import { reorderCounts, reorderFilter, stateChip, type ReorderFilter, type ReorderList } from "../../../lib/reorder";
import { sectionLabel } from "../../../lib/crmSettings";
import { formatDateTime, groupDigits } from "../../../lib/format";
import { useAuth } from "../../../lib/AuthContext";
import type { CrmData } from "./useCrm";

// Sotuv bo'limi → «Qayta buyurtma» (mockup approved 2026-12-24): customers
// due to buy again, by their own rhythm (meta-webhook/reorder.js). The owner
// sees everyone, a seller their own. The bot gives the due ones first.
const CHIP = {
  due: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  late: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  soon: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  muted: "bg-ink-100 text-ink-600",
};
const mln = (n: number) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toString().replace(".", ",")} mln` : `${groupDigits(Math.round(n / 1000))} ming`);
const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const PAGE = 50;

export default function ReorderPage({ crm }: { crm: CrmData }) {
  const auth = useAuth();
  const seeAll = crm.isAdmin && !auth.isManagerAccount;
  const [list, setList] = useState<ReorderList | null | undefined>(undefined);
  const [filter, setFilter] = useState<ReorderFilter>("all");
  const [seller, setSeller] = useState("");
  const [more, setMore] = useState(1);

  useEffect(() => subscribeOne<ReorderList>("reorder_lists", seeAll ? "all" : crm.email, (d) => setList(d ?? null), () => setList(null)), [seeAll, crm.email]);

  const rows = useMemo(() => (list?.rows || []).filter((r) => !seller || (seller === "-" ? !r.seller : r.seller === seller)), [list, seller]);
  const sellers = useMemo(() => [...new Set((list?.rows || []).map((r) => r.seller).filter(Boolean))].sort(), [list]);
  const n = reorderCounts(rows);
  const shown = reorderFilter(rows, filter);

  const tile = (key: ReorderFilter, value: number, label: string, tone: string) => (
    <button type="button" onClick={() => setFilter(filter === key ? "all" : key)} aria-pressed={filter === key} className={`card p-3 text-left ${filter === key ? "ring-2 ring-brand-500" : ""}`}>
      <div className={`font-display text-2xl font-bold ${tone}`}>{value}</div>
      <div className="text-xs text-ink-500">{label}</div>
    </button>
  );
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" onClick={onClick} className={`rounded-full border px-3 py-1 text-sm font-semibold ${on ? "border-brand-600 bg-brand-600 text-white" : "border-ink-200 text-ink-600"}`}>
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink-900">{sectionLabel("qayta")}</h1>
        <p className="text-sm text-ink-500">
          Mijoz o'z odatiy oralig'ida yana oladigan vaqt. Vaqti kelganlarni bot menejerga birinchi beradi.
          {list?.updated_at ? ` Yangilandi: ${formatDateTime(list.updated_at)}.` : ""}
        </p>
      </div>
      {list === undefined && <div className="card p-8 text-center text-sm text-ink-500">Yuklanmoqda…</div>}
      {list === null && <div className="card p-8 text-center text-sm text-ink-500">Ro'yxat hali tayyor emas — server bir necha daqiqada yozadi.</div>}
      {list && (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {tile("due", n.due, "vaqti keldi", "text-amber-700 dark:text-amber-300")}
            {tile("late", n.late, "2 haftadan ko'p kechikdi", "text-rose-700 dark:text-rose-300")}
            {tile("soon", n.soon, "kelasi 2 haftada", "text-ink-900")}
            <div className="card p-3">
              <div className="font-display text-2xl font-bold text-emerald-700 dark:text-emerald-300">{seller ? "—" : list.returned.n}</div>
              <div className="text-xs text-ink-500">shu oy qayta oldi{!seller && list.returned.sum ? ` · ${mln(list.returned.sum)} so'm` : ""}</div>
            </div>
          </div>
          {seeAll && sellers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chip(!seller, "Hammasi", () => setSeller(""))}
              {sellers.map((s) => chip(seller === s, s, () => setSeller(seller === s ? "" : s)))}
              {(list.rows || []).some((r) => !r.seller) && chip(seller === "-", "Egasiz", () => setSeller(seller === "-" ? "" : "-"))}
            </div>
          )}
          <div className="card divide-y divide-ink-100">
            {shown.slice(0, more * PAGE).map((r) => {
              const c = stateChip(r);
              return (
                <div key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 p-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_150px_180px_90px]">
                  <div className="min-w-0">
                    <Link to={`/customers/${r.id}`} className="block truncate text-sm font-semibold text-ink-900 hover:text-brand-600">
                      {r.name}
                    </Link>
                    <div className="text-xs text-ink-400">
                      <a href={`tel:${r.phone}`} className="text-brand-600">
                        {r.phone}
                      </a>
                      {seeAll && r.seller ? ` · ${r.seller}` : ""}
                    </div>
                  </div>
                  <div className="col-span-2 min-w-0 text-sm text-ink-700 md:col-span-1">
                    <div className="truncate">
                      {r.product || "—"}
                      {r.qty ? ` · ${groupDigits(r.qty)} ta` : ""}
                    </div>
                    <div className="text-xs text-ink-400">
                      {mln(r.sum)} · {dm(r.last)}
                    </div>
                  </div>
                  <div className="text-xs text-ink-500">
                    {r.own ? `odatda ~${r.gap} kun` : `${r.gap} kun (1 ta buyurtma)`}
                    <div>
                      o'tdi <b className="text-ink-800">{r.elapsed}</b> kun
                    </div>
                  </div>
                  <span className={`justify-self-end whitespace-nowrap rounded-lg px-2 py-1 text-xs font-bold ${CHIP[c.tone]}`}>{c.text}</span>
                  <Link to={`/orders/new?customer=${r.id}`} className="col-span-2 justify-self-end whitespace-nowrap text-sm font-semibold text-brand-600 md:col-span-1">
                    + Buyurtma
                  </Link>
                </div>
              );
            })}
            {!shown.length && <div className="p-8 text-center text-sm text-ink-500">Bu yerda mijoz yo'q.</div>}
          </div>
          {shown.length > more * PAGE && (
            <button type="button" className="btn-secondary w-full" onClick={() => setMore(more + 1)}>
              Yana ko'rsatish ({shown.length - more * PAGE})
            </button>
          )}
        </>
      )}
    </div>
  );
}
