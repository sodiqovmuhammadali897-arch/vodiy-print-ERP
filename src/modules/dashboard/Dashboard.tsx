import { useEffect, useMemo, useState } from "react";
import { Target, TrendingUp, Wallet, Info } from "lucide-react";
import { getOne, listAll } from "../../lib/firestoreDb";
import { formatMoney, formatMoneyShort } from "../../lib/format";
import { computeWorkdayStats, startOfDay } from "../../lib/workdays";
import { currentMonth, isSale, saleDay } from "../../lib/salesPeriod";
import { useAuth } from "../../lib/AuthContext";
import { homeKind, type HomeKind } from "../../lib/homeKind";
import WorkHome from "./WorkHome";
import type { Expense, Holiday, Manager, MonthlyPlan, Order, OrderPayment } from "../../lib/types";
import StatCard from "../../components/ui/StatCard";
import DashboardHero from "./DashboardHero";
import WorkdaysPanel from "./WorkdaysPanel";
import ManagerStatsPanel from "./ManagerStatsPanel";
import RecentOrdersPanel from "./RecentOrdersPanel";
import SalesToday from "./SalesToday";
import { planLine, workDaysLeft } from "../../lib/managerHome";

type Stats = {
  plan: number;
  revenue: number;
  debt: number;
  activeCount: number;
  todayCount: number;
  doneCount: number;
  todayIncome: number;
  todayExpense: number;
  unfinishedCount: number;
};

const emptyStats: Stats = {
  plan: 0,
  revenue: 0,
  debt: 0,
  activeCount: 0,
  todayCount: 0,
  doneCount: 0,
  todayIncome: 0,
  todayExpense: 0,
  unfinishedCount: 0,
};

const planId = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

// Three Bosh sahifa by who is looking (lib/homeKind.ts). Production staff get
// their own page, which never reads payments, expenses or plans.
export default function Dashboard() {
  const { staff } = useAuth();
  const kind = homeKind(staff);
  return kind === "work" ? <WorkHome /> : <SalesHome kind={kind} />;
}

function SalesHome({ kind }: { kind: Exclude<HomeKind, "work"> }) {
  const { can, isAdmin, staff } = useAuth();
  // Orders/finance data is permission-gated in Firestore rules (see
  // firestore.rules); a staff member can have dashboard.view without
  // orders.view or finance.view (e.g. attendance-only accounts). Querying
  // those collections anyway throws permission-denied, which used to
  // reject the whole Promise.all and freeze every stat — including ones
  // that don't depend on orders/finance — at its zero default.
  const canOrders = isAdmin || can("orders", "view");
  const canFinance = isAdmin || can("finance", "view");

  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<OrderPayment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [companyPlan, setCompanyPlan] = useState(0);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const today = new Date();
      // Each query falls back on its own, so one permission error can't
      // leave the page spinning.
      const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
      try {
        const [allOrders, planRow, holidaysData, paymentRows, expenseRows, managerRows] = await Promise.all([
          canOrders ? safe(listAll<Order>("orders", { orderBy: ["created_at", "desc"] }), []) : Promise.resolve([]),
          safe(getOne<MonthlyPlan>("monthly_plans", planId(today.getFullYear(), today.getMonth() + 1)), null),
          safe(listAll<Holiday>("holidays"), []),
          canOrders ? safe(listAll<OrderPayment>("order_payments"), []) : Promise.resolve([]),
          canFinance ? safe(listAll<Expense>("expenses"), []) : Promise.resolve([]),
          canOrders ? safe(listAll<Manager>("managers", { orderBy: ["created_at", "asc"] }), []) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setOrders(allOrders);
        setCompanyPlan(planRow?.plan_amount ?? 0);
        setHolidays(holidaysData);
        setPayments(paymentRows);
        setExpenses(expenseRows);
        setManagers(managerRows);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [canOrders, canFinance]);

  // A seller sees only their own numbers here, even with «Hammasini» set for
  // Buyurtmalar (2026-12-28); the owner sees the company and may pick one.
  const ownOnly = kind === "seller";
  const myManager = useMemo(
    () => (ownOnly ? managers.find((m) => m.id === staff?.report_manager_id) || null : null),
    [ownOnly, managers, staff],
  );
  const manager = ownOnly ? myManager : managers.find((m) => m.id === picked) || null;

  const { stats, recentOrders } = useMemo(() => {
    const today = new Date();
    const dayStart = startOfDay(today).toISOString();
    const todayDateStr = dayStart.slice(0, 10);
    const name = manager ? manager.name.trim().toLowerCase() : "";
    // A linked account whose manager record is gone sees nothing rather than the company.
    const scoped = manager
      ? orders.filter((o) => (o.manager_name || "").trim().toLowerCase() === name)
      : ownOnly
        ? []
        : orders;
    const scopedIds = new Set(scoped.map((o) => o.id));

    const todayIncome = payments
      .filter((p) => p.payment_date === todayDateStr && (!manager || scopedIds.has(p.order_id)))
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const todayExpense = expenses.filter((e) => e.date === todayDateStr).reduce((s, e) => s + Number(e.amount || 0), 0);
    const open = (o: Order) => o.status !== "delivered" && o.status !== "closed" && o.status !== "cancelled";
    // Same rule as Hisobot and Marja: the order's Sana, no cancelled or drafts.
    const month = currentMonth(today);
    const monthOrders = scoped.filter((o) => isSale(o) && saleDay(o).startsWith(month));

    const next: Stats = {
      plan: manager ? Number(manager.monthly_plan) || 0 : companyPlan,
      revenue: monthOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0),
      debt: monthOrders.reduce((s, o) => s + Math.max(0, Number(o.total_amount || 0) - Number(o.paid_amount || 0)), 0),
      activeCount: monthOrders.filter(open).length,
      todayCount: scoped.filter((o) => o.created_at >= dayStart).length,
      doneCount: scoped.filter(
        (o) => (o.status === "delivered" || o.status === "closed") && !!o.completed_at && o.completed_at >= dayStart,
      ).length,
      todayIncome,
      todayExpense,
      unfinishedCount: scoped.filter(open).length,
    };
    return { stats: loading ? emptyStats : next, recentOrders: scoped.slice(0, 6) };
  }, [orders, payments, expenses, companyPlan, manager, ownOnly, loading]);

  const workday = computeWorkdayStats(new Date(), holidays);
  const planProgress = stats.plan > 0 ? (stats.revenue / stats.plan) * 100 : 0;
  // What is left of the plan per working day (2026-11-26, the owner's «hammasi qo'shilsin»).
  const daysLeft = workDaysLeft(Date.now(), holidays.map((h) => h.date));
  const pl = planLine(stats.plan, stats.revenue, daysLeft);
  const perDay = stats.plan > 0 && pl.left > 0 && daysLeft > 0 ? { left: pl.left, days: daysLeft, perDay: pl.perDay } : null;
  // «Bugungi sotuv»: calls and reminders, for anyone who works with leads.
  const canSales = isAdmin || can("leads", "view");

  return (
    <div className="space-y-6">
      <DashboardHero />

      {canOrders && (ownOnly || managers.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink-900">
              {ownOnly ? "Mening ko'rsatkichlarim" : manager ? manager.name : "Kompaniya bo'yicha"}
            </h2>
            <p className="text-xs text-ink-500">
              {manager
                ? `${manager.name} — shaxsiy reja, sotuv va buyurtmalar`
                : !ownOnly
                  ? "Barcha menejerlarning umumiy ko'rsatkichlari"
                  : loading
                    ? "Yuklanmoqda…"
                    : "Akkauntingiz menejerga bog'lanmagan — rahbarga ayting."}
            </p>
          </div>
          {!ownOnly && (
            <select className="input w-auto" value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Kimning ko'rsatkichlari">
              <option value="">Umumiy (kompaniya)</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {canOrders && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {canOrders && (
            <>
              <StatCard
                title={ownOnly ? "Bu oy rejam" : "Bu oy rejasi"}
                value={formatMoneyShort(stats.plan)}
                hint={stats.plan > 0 ? <>Reja: {formatMoney(stats.plan)}</> : "Reja belgilanmagan"}
                tone="brand"
                icon={<Target className="h-5 w-5" />}
                progress={planProgress}
                progressLabel={`${planProgress.toFixed(1)}% bajarilgan`}
              />
              <StatCard
                title={ownOnly ? "Bu oy sotuvim" : "Bu oy aylanmasi"}
                value={formatMoneyShort(stats.revenue)}
                hint={
                  <>
                    Real sotuv: {formatMoney(stats.revenue)}
                    {perDay && (
                      <span className="mt-1 block font-semibold text-ink-700">
                        Qoldi {formatMoneyShort(perDay.left)} · {perDay.days} ish kuni → kuniga ~{formatMoneyShort(perDay.perDay)}
                      </span>
                    )}
                  </>
                }
                tone="emerald"
                icon={<TrendingUp className="h-5 w-5" />}
                progress={Math.min(100, planProgress)}
                progressLabel="Rejaga nisbatan"
              />
              <StatCard
                title={ownOnly ? "Mijozlarim qarzi" : "Bu oy qarzdorlik"}
                value={formatMoneyShort(stats.debt)}
                hint={<>{ownOnly ? "Bu oy buyurtmalarim bo'yicha" : manager ? "Qarz" : "Umumiy qarz"}: {formatMoney(stats.debt)}</>}
                tone="rose"
                icon={<Wallet className="h-5 w-5" />}
              />
            </>
          )}
        </div>
      )}

      {canSales && <SalesToday />}

      {ownOnly ? (
        <>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <WorkdaysPanel stats={workday} />
            {canOrders && (
              <div className="min-w-0 xl:col-span-2">
                <RecentOrdersPanel orders={recentOrders} loading={loading} mine />
              </div>
            )}
          </div>
          {/* Only when the owner has switched «Umumiy» on. */}
          {canOrders && <ManagerStatsPanel owner={false} myId={staff?.report_manager_id || null} />}
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <WorkdaysPanel stats={workday} />
            {canOrders && (
              <div className="xl:col-span-2">
                <ManagerStatsPanel owner={isAdmin} myId={null} actorEmail={staff?.email || ""} />
              </div>
            )}
          </div>
          {canOrders ? (
            <RecentOrdersPanel orders={recentOrders} loading={loading} />
          ) : (
            !canFinance && (
              <div className="card flex items-center gap-3 p-5 text-sm text-ink-600">
                <Info className="h-5 w-5 shrink-0 text-ink-400" />
                Buyurtmalar va moliya ko'rsatkichlarini ko'rish uchun sizda ruxsat
                yo'q. Kerak bo'lsa administratorga murojaat qiling.
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
