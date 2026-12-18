import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Lock, PackageCheck, Printer, Search, X } from "lucide-react";
import { listAll, subscribeAll, updateOne } from "../../lib/firestoreDb";
import type { Brand, Holiday, Order, OrderFile, OrderProduct, OrderStatus } from "../../lib/types";
import type { Staff } from "../../lib/permissions";
import { ORDER_CLOSED_STATUSES, PRODUCTION_COMPANIES, PRODUCTION_LINE_STATUSES, deadlineDone } from "../../lib/orderConstants";
import { useAuth } from "../../lib/AuthContext";
import { deadlineInfo } from "../../lib/workingDays";
import { formatDate } from "../../lib/format";
import {
  NO_PRINTER,
  byColor,
  dueText,
  needsPrinter,
  prodCounts,
  prodVisible,
  tabCounts,
  type ProdFilters,
  type ProdRow,
  type ProdTile,
} from "../../lib/productionBoard";
import AsyncState from "../../components/ui/AsyncState";
import StatusBadge, { orderStatusLabel } from "../../components/ui/StatusBadge";
import ProductionBadge from "../../components/ui/ProductionBadge";

// Ishlab chiqarish (2026-12-09, the owner: «zamonaviy, tushunarli … mijoz
// shaxsiy ma'lumotlari ishlab chiqarishga ko'rinishi shart emas …
// buyurtmalar paneli kabi ketma-ketlikda»; mockup approved «boshla»): one
// table row per order line, the most urgent first, a «Fayl» column next to
// the product (plain blue links), and a right panel for the line. No
// customer name, phone or price is read or shown here. The brand is shown
// (2026-12-09, the owner: «brend degan ustun ham qo'sh») — the logo is printed.
type Row = ProdRow & { product: OrderProduct; order: Order };

const TONE: Record<string, string> = { rose: "text-rose-600", amber: "text-amber-700", emerald: "text-emerald-700", "": "text-ink-400" };

export default function Production() {
  const { can } = useAuth();
  const canEdit = can("production", "edit");
  const canOrders = can("orders", "view");

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<OrderProduct[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [files, setFiles] = useState<OrderFile[]>([]);
  const [printers, setPrinters] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [f, setF] = useState<ProdFilters>({ tile: "all", tab: "all", category: "", company: "", printer: "", q: "" });
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [holidaysData, filesData, staffData, brandsData] = await Promise.all([
        listAll<Holiday>("holidays"),
        listAll<OrderFile>("order_files"),
        listAll<Staff>("staff", { orderBy: ["full_name", "asc"] }),
        listAll<Brand>("brands").catch(() => [] as Brand[]),
      ]);
      if (cancelled) return;
      setHolidays(holidaysData);
      setBrands(brandsData);
      setFiles(filesData);
      setPrinters(staffData.filter((s) => s.role === "admin" || s.permissions?.pechatnik?.edit));
    })().catch(() => undefined);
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
  }, []);

  const ordersMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const brandsMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const brandOf = (o: Order) => (o.brand_id ? brandsMap.get(o.brand_id) || null : null);
  const filesOf = useMemo(() => {
    const map = new Map<string, OrderFile[]>();
    for (const file of files) map.set(file.order_id, [...(map.get(file.order_id) || []), file]);
    return map;
  }, [files]);
  // A file saved before per-product files existed has no product_position — it shows on every line.
  const lineFiles = (p: OrderProduct) => (filesOf.get(p.order_id) || []).filter((x) => x.product_position === p.position || x.product_position == null);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const product of products) {
      const order = ordersMap.get(product.order_id);
      if (!order || ORDER_CLOSED_STATUSES.includes(order.status)) continue;
      const dl = deadlineDone(order.status) ? null : deadlineInfo(order.deadline, holidays);
      out.push({
        id: product.id,
        product,
        order,
        status: product.production_status || "new",
        category: product.category || "",
        company: product.production_company || "",
        printer: product.assigned_printer_email || "",
        overdue: !!dl?.overdue,
        daysLeft: dl ? (dl.overdue ? -dl.days : dl.days) : null,
        deadline: order.deadline || null,
        text: `${order.order_number || ""} ${product.product_name || ""} ${(order.brand_id && brandsMap.get(order.brand_id)?.name) || ""}`,
      });
    }
    return out;
  }, [products, ordersMap, holidays, brandsMap]);

  const counts = useMemo(() => prodCounts(rows), [rows]);
  const tabs = useMemo(() => tabCounts(rows), [rows]);
  const visible = useMemo(() => prodVisible(rows, f), [rows, f]);
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category).filter(Boolean))].sort(), [rows]);
  const open = rows.find((r) => r.id === openId) || null;

  const save = async (id: string, patch: Partial<OrderProduct>) => {
    try {
      await updateOne("order_products", id, patch);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik yuz berdi");
    }
  };
  const setStatus = (id: string, status: OrderStatus) => {
    if (status === "ready" && !confirm("Bu mahsulotni «Tayyor» deb belgilaysizmi?")) return;
    void save(id, { production_status: status });
  };
  const setPrinter = (id: string, email: string) => {
    const p = printers.find((x) => x.email === email);
    void save(id, { assigned_printer_email: email, assigned_printer_name: p?.full_name || "" });
  };
  const pickTile = (tile: ProdTile) => setF((s) => ({ ...s, tile: s.tile === tile ? "all" : tile, tab: "all" }));

  const TILES: { key: ProdTile; label: string; n: number; cls: string }[] = [
    { key: "all", label: "Ishda", n: counts.all, cls: "text-brand-700" },
    { key: "late", label: "Kechikkan", n: counts.late, cls: "text-rose-600" },
    { key: "soon", label: "Bugun / ertaga topshiriladi", n: counts.soon, cls: "text-amber-700" },
    { key: "noprinter", label: "Pechatnik biriktirilmagan", n: counts.noprinter, cls: "text-amber-700" },
    { key: "qc", label: "Sifat nazoratida", n: counts.qc, cls: "text-ink-800" },
    { key: "ready", label: "Tayyor", n: counts.ready, cls: "text-emerald-700" },
  ];

  const printerSelect = (r: Row, wide = false) =>
    !needsPrinter(r) ? (
      <span className="text-xs text-ink-400">— kerak emas</span>
    ) : canEdit ? (
      <select
        className={`input py-1.5 text-sm ${wide ? "w-full" : "w-auto"} ${r.printer ? "" : "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/40 dark:bg-rose-500/10"}`}
        value={r.printer}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setPrinter(r.id, e.target.value)}
      >
        <option value="">— biriktiring</option>
        {printers.map((p) => (
          <option key={p.email} value={p.email}>
            {p.full_name || p.email}
          </option>
        ))}
      </select>
    ) : (
      <span className={r.printer ? "text-ink-700" : "text-rose-600"}>{r.product.assigned_printer_name || "biriktirilmagan"}</span>
    );

  const fileLinks = (p: OrderProduct) => {
    const list = lineFiles(p);
    if (!list.length) return <span className="text-xs text-rose-600">fayl yo'q</span>;
    return (
      <div className="flex flex-col gap-0.5">
        {list.map((x) => (
          <a
            key={x.id}
            href={x.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[220px] truncate text-sm text-blue-600 underline underline-offset-2 hover:text-blue-800"
          >
            {x.filename || "Fayl"}
          </a>
        ))}
      </div>
    );
  };

  const variant = (p: OrderProduct) => {
    const sb = Array.isArray(p.size_breakdown) ? p.size_breakdown : [];
    if (p.category === "Textil" && sb.length) return `${new Set(sb.map((e) => e.color)).size} rang · ${new Set(sb.map((e) => e.size)).size} razmer`;
    return [p.size, p.color].filter(Boolean).join(" · ");
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-ink-900">
          <Printer className="h-6 w-6 text-brand-600" /> Ishlab chiqarish
        </h1>
        <p className="text-sm text-ink-500">Navbat muddat bo'yicha: eng shoshilinchi tepada. Mijoz ma'lumotlari bu yerda ko'rinmaydi.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {TILES.map((t) => (
          <button
            key={t.key}
            onClick={() => pickTile(t.key)}
            className={`card p-3.5 text-left transition hover:shadow-md ${f.tile === t.key && t.key !== "all" ? "ring-2 ring-brand-500" : ""}`}
          >
            <div className="text-xs text-ink-500">{t.label}</div>
            <div className={`mt-1 font-display text-2xl font-bold ${t.cls}`}>{t.n}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {(["all", ...PRODUCTION_LINE_STATUSES] as const).map((k) => (
          <button
            key={k}
            onClick={() => setF((s) => ({ ...s, tab: k, tile: k === "ready" ? "ready" : "all" }))}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
              f.tab === k ? "border-brand-700 bg-brand-700 text-white" : "border-ink-200 bg-surface text-ink-600 hover:bg-ink-50"
            }`}
          >
            {k === "all" ? "Hammasi" : orderStatusLabel(k)}
            <span className={`ml-1.5 rounded-full px-1.5 text-xs ${f.tab === k ? "bg-white/20" : "bg-ink-100"}`}>{tabs[k] || 0}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={f.category} onChange={(e) => setF((s) => ({ ...s, category: e.target.value }))}>
          <option value="">Barcha kategoriyalar</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={f.company} onChange={(e) => setF((s) => ({ ...s, company: e.target.value }))}>
          <option value="">Ishlab chiqaruvchi: hammasi</option>
          {PRODUCTION_COMPANIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.key}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={f.printer} onChange={(e) => setF((s) => ({ ...s, printer: e.target.value }))}>
          <option value="">Pechatnik: hammasi</option>
          <option value={NO_PRINTER}>Biriktirilmagan</option>
          {printers.map((p) => (
            <option key={p.email} value={p.email}>
              {p.full_name || p.email}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 rounded-xl border border-ink-200 bg-surface px-3 py-2 shadow-sm sm:ml-auto">
          <Search className="h-4 w-4 text-ink-400" />
          <input
            value={f.q}
            onChange={(e) => setF((s) => ({ ...s, q: e.target.value }))}
            placeholder="ID, brend yoki mahsulot…"
            className="w-48 bg-transparent text-sm outline-none placeholder-ink-400"
          />
        </div>
      </div>

      <div className={`grid gap-4 ${open ? "xl:grid-cols-[1fr_340px]" : ""}`}>
        <AsyncState
          loading={loading}
          empty={visible.length === 0}
          emptyLabel="Bu yerda ish yo'q"
          emptyDescription="Filtrni o'zgartiring yoki «Hammasi»ni tanlang"
          emptyIcon={<Printer className="h-5 w-5" />}
        >
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-ink-50/60">
                <tr>
                  <th className="table-th">ID</th>
                  <th className="table-th">Brend</th>
                  <th className="table-th">Mahsulot</th>
                  <th className="table-th">Fayl</th>
                  <th className="table-th text-right">Soni</th>
                  <th className="table-th">Kategoriya</th>
                  <th className="table-th">Ishlab chiqaruvchi</th>
                  <th className="table-th">Pechatnik</th>
                  <th className="table-th">Muddat</th>
                  <th className="table-th">Holat</th>
                  <th className="table-th">Menejer</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const due = dueText(r);
                  const v = variant(r.product);
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setOpenId(r.id === openId ? null : r.id)}
                      className={`cursor-pointer border-t border-ink-100 transition hover:bg-ink-50/60 ${r.id === openId ? "bg-brand-50/60" : ""}`}
                    >
                      <td className={`whitespace-nowrap px-3 py-2.5 font-display font-extrabold text-brand-700 ${r.overdue && r.status !== "ready" ? "shadow-[inset_3px_0_0_#e11d48]" : ""}`}>
                        {r.order.order_number || "—"}
                      </td>
                      <td className="max-w-[180px] truncate whitespace-nowrap px-3 py-2.5 text-ink-700">{brandOf(r.order)?.name || <span className="text-ink-400">—</span>}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="font-semibold text-ink-800">{r.product.product_name || "—"}</span>
                        {v && <span className="chip ml-1.5 bg-ink-100 text-ink-600">{v}</span>}
                      </td>
                      <td className="px-3 py-2.5">{fileLinks(r.product)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{(r.product.quantity || 0).toLocaleString("ru-RU")}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-ink-700">{r.category || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <ProductionBadge name={r.company} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{printerSelect(r)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="text-ink-800">{r.deadline ? formatDate(r.deadline) : "—"}</div>
                        {due.text && <div className={`text-xs ${TONE[due.tone]}`}>{due.text}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-ink-500">{r.order.manager_name || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AsyncState>

        {open && (
          <>
            <div className="fixed inset-0 z-40 bg-black/30 xl:hidden" onClick={() => setOpenId(null)} />
            <aside className="card fixed inset-y-0 right-0 z-50 w-full max-w-sm space-y-3 overflow-y-auto p-4 xl:sticky xl:top-4 xl:bottom-auto xl:z-auto xl:max-h-[calc(100vh-6rem)] xl:self-start xl:max-w-none">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-display font-extrabold text-brand-700">
                    {open.order.order_number || "—"}
                    {brandOf(open.order) && <span className="ml-2 font-semibold text-ink-600">· {brandOf(open.order)!.name}</span>}
                  </div>
                  <h2 className="font-display text-xl font-bold text-ink-900">
                    {open.product.product_name || "—"} × {(open.product.quantity || 0).toLocaleString("ru-RU")}
                  </h2>
                </div>
                <button className="rounded-lg p-1 text-ink-400 hover:bg-ink-100" onClick={() => setOpenId(null)} aria-label="Yopish">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <ProductionBadge name={open.company} />
                <StatusBadge status={open.status} />
                {dueText(open).text && (
                  <span className={`chip ${open.overdue ? "bg-rose-100 text-rose-700" : "bg-ink-100 text-ink-700"}`}>
                    {open.deadline ? `${formatDate(open.deadline)} · ` : ""}
                    {dueText(open).text}
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-ink-50 p-3 text-sm">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Mahsulot</div>
                <div className="text-ink-800">
                  {[open.product.product_name, open.product.variant, open.product.material, open.product.size, open.product.color].filter(Boolean).join(" · ") || "—"}
                </div>
                {open.product.note && <div className="mt-1 whitespace-pre-wrap text-ink-600">{open.product.note}</div>}
                {open.product.giftbox?.items?.length ? (
                  <ol className="mt-1 list-decimal pl-5 text-ink-700">
                    {open.product.giftbox.items.map((it, i) => (
                      <li key={i}>
                        {it.name} × {it.qty}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>

              {Array.isArray(open.product.size_breakdown) && open.product.size_breakdown.length > 0 && (
                <div className="rounded-xl bg-ink-50 p-3 text-sm">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Rang va razmerlar</div>
                  <div className="space-y-1.5">
                    {byColor(open.product.size_breakdown).map((g) => (
                      <div key={g.color}>
                        <div className="font-semibold text-ink-800">
                          {g.color} <span className="font-normal text-ink-500">— {g.total} ta</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {g.sizes.map((s, i) => (
                            <span key={i} className="rounded-md border border-ink-200 bg-surface px-2 py-0.5 text-xs">
                              {s.size}: <b>{s.qty}</b>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-ink-50 p-3 text-sm">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Maket va fayllar</div>
                {fileLinks(open.product)}
                {brandOf(open.order)?.logo_url && (
                  <a href={brandOf(open.order)!.logo_url} target="_blank" rel="noreferrer" className="mt-1 block text-sm text-blue-600 underline underline-offset-2">
                    Brend logotipi
                  </a>
                )}
              </div>

              <div className="space-y-2 rounded-xl bg-ink-50 p-3 text-sm">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Biriktirish</div>
                <label className="block">
                  <span className="text-xs text-ink-500">Ishlab chiqaruvchi</span>
                  {canEdit ? (
                    <select className="input mt-0.5 w-full py-1.5 text-sm" value={open.company} onChange={(e) => void save(open.id, { production_company: e.target.value })}>
                      <option value="">— tanlang</option>
                      {PRODUCTION_COMPANIES.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.key}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div>{open.company || "—"}</div>
                  )}
                </label>
                <label className="block">
                  <span className="text-xs text-ink-500">Pechatnik</span>
                  <div className="mt-0.5">{printerSelect(open, true)}</div>
                </label>
                {canEdit && (
                  <label className="block">
                    <span className="text-xs text-ink-500">Holat</span>
                    <select className="input mt-0.5 w-full py-1.5 text-sm" value={open.status} onChange={(e) => setStatus(open.id, e.target.value as OrderStatus)}>
                      {PRODUCTION_LINE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {orderStatusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {canEdit && (open.status === "new" || open.status === "accepted") && (
                <button
                  className="btn-primary w-full justify-center"
                  onClick={() => setStatus(open.id, open.status === "new" ? "accepted" : "production")}
                >
                  <CheckCircle2 className="h-4 w-4" /> {open.status === "new" ? "Qabul qilindi" : "Ishlab chiqarishga"}
                </button>
              )}
              {canEdit && open.status !== "ready" && (
                <button
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                  onClick={() => setStatus(open.id, "ready")}
                >
                  <PackageCheck className="h-4 w-4" /> Tayyor bo'ldi
                </button>
              )}

              <div className="flex gap-2 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Mijoz ismi, telefoni va narxlar ishlab chiqarishga ko'rinmaydi. Savol bo'lsa — menejer: <b>{open.order.manager_name || "—"}</b>
                </span>
              </div>
              {canOrders && (
                <Link to={`/orders/${open.order.id}`} className="block text-center text-xs text-ink-500 underline">
                  Buyurtmani to'liq ochish
                </Link>
              )}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
