import { shouldCelebrate } from "../../../lib/celebrate";
import { announceOrder } from "../../../lib/celebrateService";
import { regionProblem } from "../../../lib/orderRegion";
import { deadlineProblem } from "../../../lib/orderDeadline";
import { customerNameProblem } from "../../../lib/leadReady";
import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Save,
  FileText,
  User,
  Package,
  ClipboardCheck,
} from "lucide-react";
import { listAll, listWhere, getOne } from "../../../lib/firestoreDb";
import type { Brand, Customer, Manager, Order, OrderFile, OrderProduct, OrderPayment, OrderStatus, TextileCompany } from "../../../lib/types";
import { ORDER_STATUSES } from "../../../lib/orderConstants";
import { saveOrder } from "../../../lib/orderService";
import { splitDraft, splitOrder, splitsOnSave } from "../../../lib/orderSplit";
import { nextOrderNumber } from "../../../lib/numbering";
import { orderNumberRange, rangeLabel } from "../../../lib/orderNumbers";
import type { OrderPayload, WizardPayment, WizardProduct } from "../../../lib/orderService";
import { computeOrderTotals, discountShare } from "../../../lib/orderCalculations";
import { formatDateTime, formatMoney } from "../../../lib/format";
import { clearDraft, readDraft, writeDraft } from "../../../lib/orderDraft";
import { useAuth } from "../../../lib/AuthContext";
import type { Staff } from "../../../lib/permissions";
import CustomerStep from "./CustomerStep";
import ProductionStep from "./ProductionStep";
import ReviewStep from "./ReviewStep";

const STEPS = [
  { key: "customer", label: "Mijoz", icon: User },
  { key: "production", label: "Mahsulot va to'lov", icon: Package },
  { key: "review", label: "Tekshirish", icon: ClipboardCheck },
] as const;

const todayISO = () => new Date().toISOString().slice(0, 10);

const emptyPayload = (): OrderPayload => ({
  order_number: null,
  brand_id: null,
  customer_id: null,
  manager_id: null,
  manager_name: "",
  title: "",
  description: "",
  status: "new",
  order_date: todayISO(),
  deadline: null,
  deadline_time: null,
  customer_source: "",
  production_company: "Vodiy Print",
  textile_company_id: null,
  textile_company_name: "",
  designer_name: "",
  designer_status: "Dizayn kerak emas",
  production_manager: "",
  logistics_manager: "",
  qc_manager: "",
  assigned_printer_email: "",
  assigned_printer_name: "",
  delivery_type: "",
  delivery_address: "",
  delivery_location_url: "",
  delivery_phone: "",
  courier: "",
  delivery_date: null,
  delivery_time: "",
  delivery_cost: 0,
  payment_type: "Naqd",
  telegram_link: "",
  customer_note: "",
  production_note: "",
  logistics_note: "",
  private_note: "",
  client_request_note: "",
  discount_amount: 0,
  is_draft: false,
  is_historical: false,
  historical_ref: "",
});

export default function OrderWizard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomerId = searchParams.get("customer");
  const isNew = !id || id === "new";
  const { can, user, staff } = useAuth();

  const [step, setStep] = useState(0);
  // The next free VP number, fetched on «Tekshirish» for a new order.
  const [nextNumber, setNextNumber] = useState("");
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [discountOkFor, setDiscountOkFor] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [initialStatus, setInitialStatus] = useState<string | null>(null);
  const [wasDraft, setWasDraft] = useState(false);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [managerNames, setManagerNames] = useState<string[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [textileCompanies, setTextileCompanies] = useState<TextileCompany[]>([]);
  const [historyPrices, setHistoryPrices] = useState<Record<string, number>>({});

  const [payload, setPayload] = useState<OrderPayload>(emptyPayload());
  const [products, setProducts] = useState<WizardProduct[]>([]);
  const [payments, setPayments] = useState<WizardPayment[]>([]);
  // What was typed is kept on the device (lib/orderDraft.ts) and brought
  // back when the wizard opens again, until the order is saved.
  const draftId = isNew ? "new" : id || "new";
  const email = user?.email || "";
  const ready = useRef(false);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  // Qarz undirish: a customer owing for an order handed over 30+ days ago —
  // warn before taking a new order (full prepayment is the rule then).
  const [oldDebt, setOldDebt] = useState<{ sum: number; days: number } | null>(null);
  useEffect(() => {
    setOldDebt(null);
    if (!payload.customer_id) return;
    let alive = true;
    void listWhere<Order>("orders", "customer_id", payload.customer_id)
      .then((list) => {
        const today = todayISO();
        const old = list.filter((o) => o.id !== payload.id && Number(o.remaining_amount || 0) > 0 && (o.status === "delivered" || o.status === "closed"))
          .map((o) => ({ rest: Number(o.remaining_amount || 0), days: Math.round((Date.parse(today) - Date.parse(String(o.order_date || o.created_at).slice(0, 10))) / 86400e3) }))
          .filter((d) => d.days > 30);
        if (alive && old.length) setOldDebt({ sum: old.reduce((t, d) => t + d.rest, 0), days: Math.max(...old.map((d) => d.days)) });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [payload.customer_id, payload.id]);

  useEffect(() => {
    const load = async () => {
      const [c, b, m, tx, op, st] = await Promise.all([
        listAll<Customer>("customers", { orderBy: ["first_name", "asc"] }),
        listAll<Brand>("brands", { orderBy: ["name", "asc"] }),
        listAll<Manager>("managers", { orderBy: ["created_at", "asc"] }),
        listAll<TextileCompany>("textile_companies", { orderBy: ["name", "asc"] }),
        listAll<OrderProduct>("order_products"),
        listAll<Staff>("staff").catch(() => [] as Staff[]),
      ]);
      setStaffList(st);
      setCustomers(c);
      setBrands(b);
      setManagerNames(m.map((x) => x.name));
      setTextileCompanies(tx);

      const prices: Record<string, number> = {};
      for (const p of op) {
        if (p.product_name) prices[p.product_name] = p.unit_price;
      }
      setHistoryPrices(prices);

      if (isNew && preselectedCustomerId) {
        const customerBrands = b.filter((br) => br.customer_id === preselectedCustomerId);
        setPayload((p) => ({
          ...p,
          customer_id: preselectedCustomerId,
          brand_id: customerBrands.length === 1 ? customerBrands[0].id : null,
        }));
      }

      if (!isNew && id) {
        const order = await getOne<Order>("orders", id);
        if (order) {
          setInitialStatus(order.status);
          setWasDraft(!!order.is_draft);
          setPayload({
            id: order.id,
            order_number: order.order_number,
            brand_id: order.brand_id,
            customer_id: order.customer_id,
            manager_id: order.manager_id,
            manager_name: order.manager_name || "",
            title: order.title,
            description: order.description || "",
            status: order.status,
            order_date: order.order_date || order.created_at?.slice(0, 10) || todayISO(),
            deadline: order.deadline,
            deadline_time: order.deadline_time || null,
            customer_source: order.customer_source || "",
            production_company: order.production_company || "Vodiy Print",
            textile_company_id: order.textile_company_id || null,
            textile_company_name: order.textile_company_name || "",
            designer_name: order.designer_name || "",
            designer_status: order.designer_status || "Dizayn kerak emas",
            production_manager: order.production_manager || "",
            logistics_manager: order.logistics_manager || "",
            qc_manager: order.qc_manager || "",
            assigned_printer_email: order.assigned_printer_email || "",
            assigned_printer_name: order.assigned_printer_name || "",
            delivery_type: order.delivery_type || "",
            delivery_address: order.delivery_address || "",
            delivery_location_url: order.delivery_location_url || "",
            delivery_phone: order.delivery_phone || "",
            courier: order.courier || "",
            delivery_date: order.delivery_date,
            delivery_time: order.delivery_time || "",
            delivery_cost: Number(order.delivery_cost || 0),
            payment_type: order.payment_type || "Naqd",
            telegram_link: order.telegram_link || "",
            customer_note: order.customer_note || "",
            production_note: order.production_note || "",
            logistics_note: order.logistics_note || "",
            private_note: order.private_note || "",
            client_request_note: order.client_request_note || "",
            discount_amount: Number(order.discount_amount || 0),
            is_draft: !!order.is_draft,
            is_historical: !!order.is_historical,
            historical_ref: order.historical_ref || "",
          });

          const [pr, pay, fl] = await Promise.all([
            listAll<OrderProduct>("order_products"),
            listAll<OrderPayment>("order_payments"),
            listAll<OrderFile>("order_files"),
          ]);
          const orderFiles = fl.filter((f) => f.order_id === id);
          const orderProducts = pr.filter((p) => p.order_id === id).sort((a, b) => a.position - b.position);
          setProducts(
            orderProducts.map((p) => ({
              position: p.position,
              category: p.category,
              product_name: p.product_name,
              variant: p.variant,
              size: p.size,
              material: p.material,
              color: p.color,
              quantity: Number(p.quantity),
              unit_price: Number(p.unit_price),
              discount: Number(p.discount),
              total: Number(p.total),
              note: p.note,
              size_breakdown: Array.isArray(p.size_breakdown) ? p.size_breakdown : [],
              // A file saved before per-product files existed has no
              // product_position — attach it to every line so nothing
              // that used to be visible on the order disappears.
              files: orderFiles
                .filter((f) => f.product_position === p.position || f.product_position == null)
                .map((f) => ({
                  filename: f.filename,
                  url: f.url,
                  link_type: f.link_type || "Boshqa",
                  note: f.note || "",
                })),
              production_status: p.production_status || "new",
              production_company: p.production_company || "Vodiy Print",
              assigned_printer_email: p.assigned_printer_email || "",
              assigned_printer_name: p.assigned_printer_name || "",
              production_accepted_at: p.production_accepted_at || null,
              production_completed_at: p.production_completed_at || null,
              // Kept on edit: the catalog link, a hand-typed price and the
              // gift box (type and items) — without them the price would be
              // recalculated or lost when the order is saved again.
              catalog_product_id: p.catalog_product_id ?? null,
              price_manual: p.price_manual ?? false,
              giftbox: p.giftbox ?? null,
              souvenir: p.souvenir ?? null,
            })),
          );
          setPayments(
            pay
              .filter((p) => p.order_id === id)
              .map((p) => ({
                amount: Number(p.amount),
                payment_type: p.payment_type,
                payment_date: p.payment_date,
                received_by: p.received_by,
                note: p.note,
              })),
          );
        }
        restore();
        setLoading(false);
      }
    };
    // A new order «for this customer» starts fresh when the kept one is for
    // someone else; that one stays in the orders list to continue later.
    const restore = () => {
      const d = readDraft(email, draftId);
      if (d && !(isNew && preselectedCustomerId && d.payload.customer_id !== preselectedCustomerId)) {
        setPayload(d.payload);
        setProducts(d.products);
        setPayments(d.payments);
        setStep(d.step);
        setRestoredAt(d.saved_at);
      }
      ready.current = true;
    };
    if (isNew) restore();
    void load();
  }, [id, isNew]);

  // Written on every change (a few KB), so even leaving right after typing
  // keeps the last letter. Only what the person changed: just opening an
  // order to look at it keeps nothing, so a later change made elsewhere is
  // never covered by an old copy.
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    if (!ready.current) return;
    const now = JSON.stringify({ payload, products, payments });
    if (baseline.current === null) baseline.current = now;
    else if (now !== baseline.current) writeDraft(email, draftId, { payload, products, payments, step });
  }, [email, draftId, payload, products, payments, step]);

  const startOver = () => {
    clearDraft(email, draftId);
    if (!isNew) return window.location.reload();
    setPayload(emptyPayload());
    setProducts([]);
    setPayments([]);
    setStep(0);
    setRestoredAt(null);
    baseline.current = null;
  };

  const onPayloadChange = (patch: Partial<OrderPayload>) =>
    setPayload((p) => ({ ...p, ...patch }));

  const onCustomerCreated = (c: Customer, brand: Brand | null) => {
    setCustomers((cs) => [...cs.filter((x) => x.id !== c.id), c]);
    if (brand) {
      setBrands((bs) => [...bs.filter((b) => b.id !== brand.id), brand]);
    }
  };

  const totals = useMemo(
    () => computeOrderTotals(products, payload.discount_amount, payments),
    [products, payload.discount_amount, payments],
  );

  const linkedCustomer = useMemo(
    () => customers.find((c) => c.id === payload.customer_id) || null,
    [customers, payload.customer_id],
  );
  const linkedBrand = useMemo(
    () => brands.find((b) => b.id === payload.brand_id) || null,
    [brands, payload.brand_id],
  );

  // A new real order (or a draft made real — e.g. from a lead): the seller's
  // «Tabriklayman» dialog and everyone else's toast (lib/celebrate.ts).
  const celebrate = (asDraft: boolean, total: number, numbers: string[], orderId: string) => {
    if (!shouldCelebrate({ asDraft, isNew, wasDraft, total })) return;
    const c = linkedCustomer;
    void announceOrder({
      total,
      orderNumbers: numbers.filter(Boolean),
      orderId,
      customer: c ? c.company || [c.first_name, c.last_name].filter(Boolean).join(" ") : payload.title,
      managerName: payload.manager_name || "",
      actor: { email: (user?.email || "").toLowerCase(), name: staff?.full_name || user?.email || "", managerId: staff?.report_manager_id, isAdmin: staff?.role === "admin" },
    });
  };

  const doSave = async (asDraft: boolean) => {
    // A second click before the first save finishes would save twice.
    if (savingRef.current) return;
    setError(null);
    // A very large discount is usually a paid amount typed into it: ask once.
    const share = discountShare(products, payload.discount_amount);
    if (share.large && discountOkFor !== share.total) {
      setDiscountOkFor(share.total);
      setError(
        `Chegirma juda katta: ${formatMoney(share.total)} (summaning ${share.percent.toFixed(0)}%). Mijoz to'lagan pul bo'lsa — uni "To'lovlar"ga yozing. Chegirma to'g'ri bo'lsa, yana bir marta "Saqlash"ni bosing.`,
      );
      return;
    }
    const filteredProducts = products.filter((p) => p.product_name.trim() || p.quantity > 0);
    if (!payload.title.trim() && !filteredProducts[0]?.product_name) {
      setError("Buyurtma nomi yoki mahsulot kiritilishi shart");
      return;
    }
    const noName = customerNameProblem(linkedCustomer, { asDraft, isNew, wasDraft });
    if (noName) {
      setError(noName);
      setStep(0);
      return;
    }
    const noRegion = regionProblem(linkedCustomer, { asDraft, isNew, wasDraft });
    if (noRegion) {
      setError(noRegion);
      setStep(0);
      return;
    }
    const noDeadline = deadlineProblem(payload, { asDraft, isNew, wasDraft });
    if (noDeadline) {
      setError(noDeadline);
      setStep(0);
      return;
    }
    setSaving(true);
    savingRef.current = true;
    // A new order with several products — or a draft (e.g. from a lead) made
    // real: one order per product, each with its own VP number, all for the
    // same customer. A draft keeps its own number on the first product.
    if (splitsOnSave({ isNew, wasDraft, asDraft, count: filteredProducts.length })) {
      const parts = isNew
        ? splitOrder({ ...payload, is_draft: asDraft }, filteredProducts, payments)
        : splitDraft({ ...payload, is_draft: false }, filteredProducts, payments);
      const saved: string[] = [];
      const savedIds: string[] = [];
      for (const [i, part] of parts.entries()) {
        // The draft's own order (first part) keeps its status history.
        const change =
          !isNew && i === 0 && initialStatus
            ? { previousStatus: initialStatus, actorEmail: user?.email || "", actorName: staff?.full_name || user?.email || "" }
            : undefined;
        const r = await saveOrder(part.payload, part.products, part.payments, change);
        if ("error" in r) {
          setSaving(false);
          savingRef.current = false;
          setError(
            saved.length
              ? `${saved.join(", ")} saqlandi, «${part.payload.title}» saqlanmadi: ${r.error}. Qolganini Buyurtmalar ro'yxatidan tekshiring.`
              : r.error,
          );
          return;
        }
        saved.push(r.order_number);
        savedIds.push(r.id);
      }
      celebrate(asDraft, totals.total, saved, savedIds[0] || "");
      ready.current = false;
      clearDraft(email, draftId);
      setSaving(false);
      savingRef.current = false;
      navigate(`/orders?created=${encodeURIComponent(saved.join(","))}`, { replace: true });
      return;
    }
    const res = await saveOrder(
      {
        ...payload,
        title: payload.title || filteredProducts[0]?.product_name || "Buyurtma",
        is_draft: asDraft,
      },
      filteredProducts,
      payments,
      initialStatus
        ? {
            previousStatus: initialStatus,
            actorEmail: user?.email || "",
            actorName: staff?.full_name || user?.email || "",
          }
        : undefined,
    );
    setSaving(false);
    savingRef.current = false;
    if ("error" in res) {
      setError(res.error);
      return;
    }
    celebrate(asDraft, totals.total, [res.order_number], res.id);
    ready.current = false;
    clearDraft(email, draftId);
    navigate(`/orders/${res.id}`, { replace: true });
  };

  useEffect(() => {
    if (!isNew || step !== STEPS.length - 1) return;
    let live = true;
    void nextOrderNumber()
      .then((n) => live && setNextNumber(n))
      .catch(() => live && setNextNumber(""));
    return () => {
      live = false;
    };
  }, [isNew, step]);
  const activeCount = products.filter((p) => p.product_name.trim() || p.quantity > 0).length;
  const upcoming = isNew ? orderNumberRange(nextNumber, Math.max(1, activeCount)) : [];

  const goNext = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));
  const goPrev = () => setStep((s) => Math.max(0, s - 1));

  if (!can("orders", "edit")) {
    return <Navigate to="/orders" replace />;
  }

  if (loading) {
    return <div className="py-16 text-center text-ink-500">Yuklanmoqda...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate("/orders")} className="btn-ghost -ml-2">
          <ArrowLeft className="h-4 w-4" /> Buyurtmalar
        </button>
        {payload.order_number && (
          <div className="flex items-center gap-2 text-sm text-ink-500">
            Buyurtma ID:
            <span className="font-display text-lg font-extrabold text-brand-700">
              {payload.order_number}
            </span>
          </div>
        )}
      </div>

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-1">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const active = i === step;
            const done = i < step;
            return (
              <button
                key={s.key}
                onClick={() => setStep(i)}
                className={`flex flex-1 min-w-[130px] items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-brand-600 text-white shadow-sm"
                    : done
                    ? "bg-emerald-50 text-emerald-700"
                    : "text-ink-500 hover:bg-ink-50"
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                    active
                      ? "bg-white/20 text-white"
                      : done
                      ? "bg-emerald-600 text-white"
                      : "bg-ink-100 text-ink-500"
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {oldDebt && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          <b>Bu mijozning eski qarzi bor: {formatMoney(oldDebt.sum)}</b> — {oldDebt.days} kundan beri to'lanmagan. Yangi buyurtma faqat to'liq oldindan to'lov bilan olinadi.
        </div>
      )}

      {restoredAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
          <span>
            Avval kiritilgan ma'lumotlar tiklandi — {formatDateTime(restoredAt)} holati. Qolgan joyidan davom eting.
          </span>
          <button type="button" className="shrink-0 font-semibold hover:underline" onClick={startOver}>
            {isNew ? "Yangidan boshlash" : "Saqlangan holatga qaytarish"}
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {step === 0 && (
        <CustomerStep
          customers={customers}
          brands={brands}
          payload={payload}
          onPayloadChange={onPayloadChange}
          onCustomerCreated={onCustomerCreated}
          managerNames={managerNames}
        />
      )}

      {step === 1 && (
        <ProductionStep
          payload={payload}
          onPayloadChange={onPayloadChange}
          products={products}
          setProducts={setProducts}
          payments={payments}
          setPayments={setPayments}
          textileCompanies={textileCompanies}
          staff={staffList}
          historyPrices={historyPrices}
        />
      )}

      {step === 2 && (
        <ReviewStep
          orderNumber={payload.order_number || ""}
          upcoming={upcoming}
          payload={payload}
          customer={linkedCustomer}
          brand={linkedBrand}
          products={products}
          payments={payments}
          totals={totals}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button className="btn-secondary" onClick={goPrev} disabled={step === 0}>
          <ArrowLeft className="h-4 w-4" /> Orqaga
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="input w-auto"
            value={payload.status}
            onChange={(e) => onPayloadChange({ status: e.target.value as OrderStatus })}
          >
            {ORDER_STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <button className="btn-secondary" onClick={() => doSave(true)} disabled={saving}>
            <Save className="h-4 w-4" /> Qoralama
          </button>
          {step < STEPS.length - 1 ? (
            <button className="btn-primary" onClick={goNext}>
              Keyingisi <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button className="btn-primary" onClick={() => doSave(false)} disabled={saving}>
              <FileText className="h-4 w-4" />
              {saving ? "Saqlanmoqda..." : "Buyurtmani saqlash"}
            </button>
          )}
        </div>
      </div>

      {(isNew || wasDraft) && products.filter((p) => p.product_name.trim() || p.quantity > 0).length > 1 && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
          Har bir mahsulot alohida buyurtma bo'lib saqlanadi —{" "}
          <b>
            {activeCount} ta buyurtma{upcoming.length > 1 ? `: ${rangeLabel(upcoming)}` : ""}
          </b>
          , har biri o'z raqami bilan, mijoz bitta.
          Chegirma va to'lov summalarga qarab bo'linadi, yetkazish birinchisiga yoziladi.
        </div>
      )}

      <div className="text-right text-sm text-ink-500">
        Umumiy: <span className="font-semibold text-ink-800">{formatMoney(totals.total)}</span>
        {" · "}Qoldiq: <span className="font-semibold text-ink-800">{formatMoney(totals.remaining)}</span>
      </div>
    </div>
  );
}
