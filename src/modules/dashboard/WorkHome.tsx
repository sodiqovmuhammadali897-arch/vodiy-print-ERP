import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, PackageOpen } from "lucide-react";
import { listAll, subscribeAll } from "../../lib/firestoreDb";
import type { Brand, Holiday, Order, OrderProduct } from "../../lib/types";
import { useAuth } from "../../lib/AuthContext";
import { buildProdRows, dueText, prodCounts, prodVisible, type ProdTile } from "../../lib/productionBoard";
import { computeWorkdayStats } from "../../lib/workdays";
import { formatDate } from "../../lib/format";
import AsyncState from "../../components/ui/AsyncState";
import StatusBadge from "../../components/ui/StatusBadge";
import DashboardHero from "./DashboardHero";
import WorkdaysPanel from "./WorkdaysPanel";

// The Bosh sahifa of production staff (lib/homeKind.ts, 2026-12-28): today's
// work only — no sums and no customer name or phone. Ishlab chiqarish rights
// show every line; Pechatnik rights show the person's own; neither — just the
// banner and the working days.
const TOP = 8;
const PILL: Record<string, string> = {
  rose: "bg-rose-100 text-rose-700",
  amber: "bg-amber-100 text-amber-700",
  emerald: "bg-emerald-100 text-emerald-700",
  "": "bg-ink-100 text-ink-600",
};

export default function WorkHome() {
  const { can, staff } = useAuth();
  const all = can("production", "view");
  const mineOnly = !all && can("pechatnik", "view");
  const works = all || mineOnly;
  const me = staff?.email || "";

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<OrderProduct[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void listAll<Holiday>("holidays")
      .then((rows) => !cancelled && setHolidays(rows))
      .catch(() => undefined);
    if (!works) return () => void (cancelled = true);
    void listAll<Brand>("brands")
      .then((rows) => !cancelled && setBrands(rows))
      .catch(() => undefined);
    const unsubOrders = subscribeAll<Order>("orders", (rows) => {
      setOrders(rows);
      setLoading(false);
    });
    const unsubProducts = subscribeAll<OrderProduct>("order_products", setProducts);
    return () => {
      cancelled = true;
      unsubOrders();
      unsubProducts();
    };
  }, [works]);

  const brandsMap = useMemo(() => new Map(brands.map((b) => [b.id, b.name])), [brands]);
  const rows = useMemo(() => {
    const lines = buildProdRows(products, orders, holidays, (id) => brandsMap.get(id) || "");
    return mineOnly ? lines.filter((r) => r.printer === me) : lines;
  }, [products, orders, holidays, brandsMap, mineOnly, me]);
  const counts = prodCounts(rows);
  const urgent = prodVisible(rows, { tile: "all", tab: "all", category: "", company: "", printer: "", q: "" }).slice(0, TOP);
  const page = all ? "/production" : "/pechatnik";
  const to = (tile: ProdTile) => (all && tile !== "all" ? `${page}?f=${tile}` : page);

  const tiles: { key: ProdTile; label: string; hint: string; n: number; cls: string }[] = [
    { key: "all", label: "Ishda", hint: "hozir qilinayotgan", n: counts.all, cls: "text-ink-900" },
    { key: "late", label: "Kechikkan", hint: "muddati o'tgan", n: counts.late, cls: "text-rose-600" },
    { key: "soon", label: "Bugun / ertaga", hint: "topshirilishi kerak", n: counts.soon, cls: "text-amber-700" },
    { key: "ready", label: "Tayyor", hint: "hali topshirilmagan", n: counts.ready, cls: "text-emerald-700" },
  ];

  return (
    <div className="space-y-6">
      <DashboardHero />

      {works && (
        <>
          <div>
            <h2 className="font-display text-lg font-bold text-ink-900">{mineOnly ? "Mening ishlarim" : "Bugungi ishlar"}</h2>
            <p className="text-xs text-ink-500">Raqam yoki ID ni bossangiz — {all ? "Ishlab chiqarish" : "Pechatnik"} bo'limi ochiladi.</p>
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {tiles.map((t) => (
              <Link key={t.key} to={to(t.key)} className="card p-4 transition hover:shadow-md">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-ink-500">{t.label}</div>
                <div className={`mt-1 font-display text-3xl font-extrabold ${t.cls}`}>{loading ? "—" : t.n}</div>
                <div className="mt-1 text-xs text-ink-500">{t.hint}</div>
              </Link>
            ))}
          </div>

          <div className="card p-5">
            <h3 className="mb-3 font-display text-base font-bold text-ink-900">Eng shoshilinchlari</h3>
            <AsyncState loading={loading} empty={urgent.length === 0} emptyLabel="Hozir ish yo'q" emptyIcon={<PackageOpen className="h-5 w-5" />}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ink-100">
                      <th className="table-th">ID</th>
                      <th className="table-th hidden md:table-cell">Brend</th>
                      <th className="table-th">Mahsulot</th>
                      <th className="table-th hidden text-right md:table-cell">Soni</th>
                      <th className="table-th">Muddat</th>
                      <th className="table-th hidden md:table-cell">Holat</th>
                      <th className="table-th hidden md:table-cell">Menejer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {urgent.map((r) => {
                      const due = dueText(r);
                      const brand = (r.order.brand_id && brandsMap.get(r.order.brand_id)) || "";
                      const qty = (r.product.quantity || 0).toLocaleString("ru-RU");
                      return (
                        <tr key={r.id} className="whitespace-nowrap">
                          <td className="px-3 py-2.5">
                            <Link to={all ? `${page}?open=${r.id}` : page} className="font-display font-extrabold text-brand-700 hover:underline">
                              {r.order.order_number || "—"}
                            </Link>
                          </td>
                          <td className="hidden max-w-[180px] truncate px-3 py-2.5 text-ink-700 md:table-cell">{brand || "—"}</td>
                          <td className="whitespace-normal px-3 py-2.5 font-semibold text-ink-800">
                            {r.product.product_name || "—"}
                            <span className="block text-xs font-normal text-ink-500 md:hidden">{[brand, `${qty} dona`].filter(Boolean).join(" · ")}</span>
                          </td>
                          <td className="hidden px-3 py-2.5 text-right font-semibold tabular-nums md:table-cell">{qty}</td>
                          <td className="px-3 py-2.5">
                            {due.text ? <span className={`chip ${PILL[due.tone]}`}>{due.text}</span> : <span className="text-ink-500">{r.deadline ? formatDate(r.deadline) : "—"}</span>}
                          </td>
                          <td className="hidden px-3 py-2.5 md:table-cell">
                            <StatusBadge status={r.status} />
                          </td>
                          <td className="hidden px-3 py-2.5 text-ink-500 md:table-cell">{r.order.manager_name || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </AsyncState>
            <Link to={page} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
              {all ? "Ishlab chiqarish bo'limini to'liq ochish" : "Pechatnik bo'limini ochish"} <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <WorkdaysPanel stats={computeWorkdayStats(new Date(), holidays)} />
      </div>
    </div>
  );
}
