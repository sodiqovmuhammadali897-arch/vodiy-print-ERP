import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, ChevronRight, Layers } from "lucide-react";
import { listAll } from "../../lib/firestoreDb";
import { costSplit, SPLIT_TABS, UNSET, type SplitBy } from "../../lib/costSplit";
import type { MarginRow } from "../../lib/margin";
import type { Expense, ProductionCompany } from "../../lib/types";
import { formatMoney, formatMoneyShort } from "../../lib/format";
import { exportCsv } from "../../lib/exportCsv";

type Props = {
  rows: MarginRow[]; // the period's sale-order lines (with or without a cost)
  expenses: Expense[]; // the period's expenses
  range: { from: string; to: string };
};

const dm = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : "");
const pct = (n: number) => `${n < 1 && n > 0 ? "<1" : Math.round(n)}%`;
const marginText = (m: number | null) => (m === null ? "—" : `${m.toFixed(1)}%`);
const marginChip = (m: number | null) =>
  m === null ? "text-ink-400" : m < 15 ? "bg-rose-50 text-rose-700" : m < 25 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700";

// Moliya → «Tannarx taqsimoti»: who the period's typed cost goes to.
export default function CostSplitPanel({ rows, expenses, range }: Props) {
  const [by, setBy] = useState<SplitBy>("vendor");
  const [open, setOpen] = useState<string | null>(null);
  const [vendors, setVendors] = useState<ProductionCompany[]>([]);

  useEffect(() => {
    void listAll<ProductionCompany>("production_companies").then(setVendors).catch(() => undefined);
  }, []);
  const names = useMemo(() => new Map(vendors.map((v) => [v.id, v.name])), [vendors]);
  const split = useMemo(() => costSplit(rows, by, expenses, names), [rows, by, expenses, names]);
  const isVendor = by === "vendor";
  const month = range.from.slice(0, 7);
  const fillLink = `/margin?m=${month}&f=novendor`;

  const exportRows = () =>
    exportCsv(
      `tannarx-taqsimoti-${range.from}_${range.to}`,
      ["Guruh", "Sana", "Buyurtma", "Menejer", "Mahsulot", "Soni", "Sotuv", "Tannarx", "Foyda", "Marja %", "Kimga", "Ishlab chiqaruvchi"],
      split.groups.flatMap((g) =>
        g.lines.map((r) => [
          g.name,
          String(r.order.order_date || r.order.created_at || "").slice(0, 10),
          r.order.order_number || "",
          r.order.manager_name || "",
          r.name,
          r.quantity,
          Math.round(r.revenue),
          Math.round(r.cost || 0),
          Math.round(r.revenue - (r.cost || 0)),
          r.margin === null ? "" : Math.round(r.margin * 10) / 10,
          r.vendorName || "",
          r.line?.production_company || "",
        ]),
      ),
    );

  return (
    <div className="card p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-ink-900">Tannarx taqsimoti</h2>
          <p className="text-xs text-ink-500">
            {dm(range.from)}–{dm(range.to)} · Marja sahifasida yozilgan tannarxlar
          </p>
        </div>
        <div className="flex max-w-full gap-1 overflow-x-auto whitespace-nowrap rounded-xl bg-ink-100 p-1">
          {SPLIT_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => {
                setBy(t.key);
                setOpen(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${by === t.key ? "bg-surface text-brand-700 shadow-sm dark:bg-ink-200" : "text-ink-500"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile value={formatMoneyShort(split.revenue)} label={`Sotuv (tannarxi yozilgan ${split.lineCount} qator)`} />
        <Tile value={formatMoneyShort(split.total)} label="Tannarx" />
        <Tile value={formatMoneyShort(split.profit)} label="Yalpi foyda" tone={split.profit >= 0 ? "emerald" : "rose"} />
        <Tile value={marginText(split.margin)} label="O'rtacha marja" />
      </div>
      {isVendor && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile
            small
            value={formatMoneyShort(split.linked)}
            label={`Ta'minotchiga bog'langan tannarx · ${split.total ? Math.round((split.linked / split.total) * 100) : 0}%`}
          />
          <Tile small value={formatMoneyShort(split.paid)} label="To'langan (Ta'minotchiga to'lov)" tone="emerald" />
          <Tile small value={formatMoneyShort(split.debt)} label="Ta'minotchilarga qarzimiz" tone={split.debt > 0 ? "rose" : undefined} />
        </div>
      )}
      {!isVendor && <div className="mb-1" />}

      {split.groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-sm text-ink-500">
          <Layers className="h-5 w-5 text-ink-400" />
          Bu davrda tannarx yozilmagan.
          <Link to={`/margin?m=${month}`} className="font-semibold text-brand-700 hover:underline">
            Marja panelida tannarx kiritish →
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-ink-100">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-ink-50/60">
              <tr>
                <th className="table-th">{SPLIT_TABS.find((t) => t.key === by)?.label.split(" (")[0]}</th>
                <th className={`table-th hidden ${isVendor ? "2xl:table-cell" : "xl:table-cell"}`}>Tannarx + foyda</th>
                <th className="table-th text-right">Sotuv</th>
                <th className="table-th text-right">Tannarx</th>
                <th className="table-th text-right">Foyda</th>
                <th className="table-th text-right">Marja</th>
                <th className="table-th text-right" title="Shu davrdagi umumiy yalpi foydadan ulushi">Foyda ulushi</th>
                <th className="table-th text-right">Buyurtma</th>
                {isVendor && <th className="table-th text-right">To'landi</th>}
                {isVendor && <th className="table-th text-right">Qarzimiz</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {split.groups.map((g) => {
                const unset = g.key === UNSET;
                const expanded = open === g.key;
                return (
                  <Fragment key={g.key}>
                    <tr className={`cursor-pointer ${expanded ? "bg-brand-50/40" : "hover:bg-ink-50/50"}`} onClick={() => setOpen(expanded ? null : g.key)}>
                      <td className={`table-td font-semibold ${unset ? "text-amber-700" : "text-ink-800"}`}>
                        <span className="inline-flex items-center gap-1.5">
                          {expanded ? <ChevronDown className="h-4 w-4 text-ink-400" /> : <ChevronRight className="h-4 w-4 text-ink-400" />}
                          {unset && <AlertTriangle className="h-4 w-4" />}
                          {g.name}
                        </span>
                      </td>
                      <td className={`table-td hidden ${isVendor ? "2xl:table-cell" : "xl:table-cell"}`}>
                        <SplitBar cost={g.cost} revenue={g.revenue} />
                      </td>
                      <td className="table-td whitespace-nowrap text-right font-semibold text-ink-900">{formatMoneyShort(g.revenue)}</td>
                      <td className="table-td whitespace-nowrap text-right text-ink-700">
                        {formatMoneyShort(g.cost)}
                        <div className="text-[11px] text-ink-400">{pct(g.share)} tannarxning</div>
                      </td>
                      <td className={`table-td whitespace-nowrap text-right font-semibold ${g.profit < 0 ? "text-rose-600" : "text-emerald-600"}`}>{formatMoneyShort(g.profit)}</td>
                      <td className="table-td text-right">
                        <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${marginChip(g.margin)}`}>{marginText(g.margin)}</span>
                      </td>
                      <td className="table-td text-right text-ink-600">{g.revenue > 0 ? pct(Math.max(0, g.profitShare)) : "—"}</td>
                      <td className="table-td text-right text-ink-600">{g.orders}</td>
                      {isVendor && <td className="table-td whitespace-nowrap text-right text-ink-700">{g.paid === null ? "—" : formatMoneyShort(g.paid)}</td>}
                      {isVendor && (
                        <td
                          className={`table-td whitespace-nowrap text-right font-semibold ${
                            g.debt === null ? "text-ink-400" : g.debt > 0 ? "text-rose-600" : "text-emerald-600"
                          }`}
                          title={g.debt !== null && g.debt < 0 ? "Tannarxidan ko'p to'langan (oldindan yoki oldingi davr uchun)" : undefined}
                        >
                          {g.debt === null ? "—" : g.debt > 0 ? formatMoneyShort(g.debt) : g.debt < 0 ? `+${formatMoneyShort(-g.debt)} oldindan` : "0"}
                        </td>
                      )}
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={isVendor ? 10 : 8} className="bg-ink-50/40 px-4 py-3">
                          {g.lines.length === 0 ? (
                            <div className="text-xs text-ink-500">Bu davrda tannarx yozilmagan — faqat to'lov bor.</div>
                          ) : (
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-ink-500">
                                  <th className="py-1 pr-3 font-semibold">Buyurtma</th>
                                  <th className="py-1 pr-3 font-semibold">Mahsulot</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Soni</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Sotuv</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Tannarx</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Foyda</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Marja</th>
                                  <th className="py-1 pr-3 font-semibold">{isVendor ? "Ishlab chiqaruvchi" : "Kimga"}</th>
                                  <th className="py-1 font-semibold">Menejer</th>
                                </tr>
                              </thead>
                              <tbody>
                                {g.lines.map((r) => (
                                  <tr key={r.key} className="border-t border-ink-100">
                                    <td className="py-1.5 pr-3 whitespace-nowrap">
                                      <Link to={`/orders/${r.order.id}`} className="font-semibold text-brand-700 hover:underline">
                                        {r.order.order_number || "Buyurtma"}
                                      </Link>
                                      <span className="ml-1 text-ink-400">{dm(String(r.order.order_date || r.order.created_at || "").slice(0, 10))}</span>
                                    </td>
                                    <td className="py-1.5 pr-3 text-ink-700">{r.name}</td>
                                    <td className="py-1.5 pr-3 text-right">{r.quantity.toLocaleString("ru-RU")}</td>
                                    <td className="py-1.5 pr-3 whitespace-nowrap text-right">{formatMoney(Math.round(r.revenue))}</td>
                                    <td className="py-1.5 pr-3 whitespace-nowrap text-right">{formatMoney(Math.round(r.cost || 0))}</td>
                                    <td className={`py-1.5 pr-3 whitespace-nowrap text-right font-semibold ${(r.profit ?? 0) < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                                      {formatMoney(Math.round(r.profit ?? 0))}
                                    </td>
                                    <td className="py-1.5 pr-3 text-right">{marginText(r.margin)}</td>
                                    <td className={`py-1.5 pr-3 ${(isVendor ? r.line?.production_company : r.vendorName) ? "text-ink-600" : "text-amber-700"}`}>
                                      {(isVendor ? r.line?.production_company : r.vendorName) || "—"}
                                    </td>
                                    <td className="py-1.5 text-ink-600">{r.order.manager_name || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {isVendor && split.unset.lines > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4" />
          {split.unset.orders} ta buyurtmada ({split.unset.lines} qator, {formatMoneyShort(split.unset.cost)}) tannarx kimga ketgani yozilmagan →
          <Link to={fillLink} className="font-semibold text-brand-700 hover:underline">
            Marjada to'ldirish
          </Link>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-500">
        <span>
          Sotuv — buyurtma summasining shu mahsulotga to'g'ri keladigan qismi (chegirmadan keyin). Foyda = sotuv − tannarx. Qatorni bossangiz — buyurtmalari ochiladi.
          {isVendor && " «To'landi» — shu davrdagi «Ta'minotchiga to'lov» xarajatlari."}
        </span>
        {split.lineCount > 0 && (
          <button className="font-semibold text-brand-700 hover:underline" onClick={exportRows}>
            Excel (CSV)
          </button>
        )}
      </div>
    </div>
  );
}

// Grey = cost, green = profit; together they are the sale.
function SplitBar({ cost, revenue }: { cost: number; revenue: number }) {
  if (revenue <= 0) return <div className="h-2.5 w-40 rounded-full bg-ink-100" />;
  const c = Math.min(100, (cost / revenue) * 100);
  return (
    <div className="flex h-2.5 w-40 overflow-hidden rounded-full bg-ink-100" title={`Tannarx ${Math.round(c)}% · foyda ${Math.round(100 - c)}%`}>
      <div className="h-full bg-ink-300 dark:bg-ink-500" style={{ width: `${c}%` }} />
      <div className="h-full bg-emerald-500" style={{ width: `${100 - c}%` }} />
    </div>
  );
}

function Tile({ value, label, tone, small }: { value: string; label: string; tone?: "emerald" | "rose" | "amber"; small?: boolean }) {
  const color = tone === "emerald" ? "text-emerald-600" : tone === "rose" ? "text-rose-600" : tone === "amber" ? "text-amber-600" : "text-ink-900";
  return (
    <div className="rounded-xl border border-ink-100 px-4 py-3">
      <div className={`font-display ${small ? "text-base" : "text-xl"} font-bold ${color}`}>{value}</div>
      <div className="text-xs text-ink-500">{label}</div>
    </div>
  );
}
