import { isSeller } from "../../../lib/staffPosition";
import { useEffect, useMemo, useState } from "react";
import { listAll, subscribeAll, subscribeOne, subscribeWhere } from "../../../lib/firestoreDb";
import { applyCrmSettings, type CrmSettingsDoc } from "../../../lib/crmSettings";
import { useAuth } from "../../../lib/AuthContext";
import type { Staff } from "../../../lib/permissions";
import type { Lead, LeadTask, Order } from "../../../lib/types";
import { ownersOf, shownTask } from "../../../lib/taskOwner";
import type { Actor } from "../../../lib/crmService";

// Live leads, lead tasks (own, or everyone's for an admin), the orders the
// converted leads point to, and the sellers a lead can be given to.
// `enabled` false: no subscriptions (the caller got the data from a parent —
// Sotuv bo'limi reads it once for all its sections).
export function useCrm(enabled = true) {
  const auth = useAuth();
  const email = (auth.user?.email || "").toLowerCase();
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [tasks, setTasks] = useState<LeadTask[]>([]);
  const [orders, setOrders] = useState<Record<string, Pick<Order, "status" | "order_number" | "total_amount" | "created_at">>>({});
  const [staff, setStaff] = useState<Staff[]>([]);
  // Leads that are closed (lost): their leftover open tasks are not shown or
  // counted (2026-12-03 — 137 overdue tasks hung on closed leads; the owner:
  // «muddati o'tgan 182 ta deyapsan, kimda u»).
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set());
  // Lead → its mas'ul: open tasks held by someone else are not shown (taskOwner.ts shownTask).
  const [owners, setOwners] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  // Sotuv bo'limi → Sozlamalar: stages, names, types (crmSettings.ts). A new
  // version re-renders every CRM screen with the owner's names.
  const [settingsVersion, setSettingsVersion] = useState(0);
  useEffect(
    () =>
      subscribeOne<CrmSettingsDoc>("crm_settings", "main", (d) => {
        applyCrmSettings(d);
        setSettingsVersion((v) => v + 1);
      }),
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    const onErr = (e: Error) => setError(e.message);
    // A manager sees only their own leads, and the new ones nobody took yet
    // (to take with «Qabul qildim») — the owner, 2026-11-26: «sotuv
    // bo'limida faqat manager o'zini ma'lumotlari o'ziga ko'rinsin».
    const onLeads = (rows: Lead[]) => {
      setClosedIds(new Set(rows.filter((l) => l.status === "lost").map((l) => l.id)));
      setOwners(ownersOf(rows));
      setLeads(auth.isAdmin ? rows : rows.filter((l) => visibleToManager(l, email)));
    };
    // A manager reads only their own leads and the unclaimed ones — two
    // queries the Firestore rules allow (2026-12-14: leads locked to their
    // mas'ul in the database, not only on screen). The owner reads all.
    let offLeads: () => void;
    if (auth.isAdmin) offLeads = subscribeAll<Lead>("leads", onLeads, undefined);
    else {
      let mine: Lead[] | null = null;
      let free: Lead[] | null = null;
      const merge = () => {
        if (!mine || !free) return;
        const m = new Map<string, Lead>();
        for (const l of [...mine, ...free]) m.set(l.id, l);
        onLeads([...m.values()]);
      };
      const a = subscribeWhere<Lead>("leads", "assigned_to_email", email, (r) => ((mine = r), merge()), undefined, onErr);
      const b = subscribeWhere<Lead>("leads", "assigned_to_email", "", (r) => ((free = r), merge()), undefined, onErr);
      offLeads = () => {
        a();
        b();
      };
    }
    const offTasks = auth.isAdmin
      ? subscribeAll<LeadTask>("lead_tasks", setTasks)
      : subscribeWhere<LeadTask>("lead_tasks", "assigned_to_email", email, setTasks, undefined, onErr);
    const offOrders = subscribeAll<Order>("orders", (rows) => setOrders(Object.fromEntries(rows.map((o) => [o.id, { status: o.status, order_number: o.order_number, total_amount: o.total_amount, created_at: o.created_at }]))));
    void listAll<Staff & { id: string }>("staff")
      .then((rows) => setStaff(rows))
      .catch(() => setStaff([]));
    return () => {
      offLeads();
      offTasks();
      offOrders();
    };
  }, [auth.isAdmin, email, enabled]);

  const actor: Actor = useMemo(() => ({ email, name: auth.staff?.full_name || email }), [email, auth.staff?.full_name]);
  // Who can own a lead: the sales managers (lib/staffPosition.ts isSeller —
  // «Lavozim: Sotuv menejeri», or, with no position set, linked to
  // Managerlar or allowed to edit leads).
  const sellers = useMemo(
    () =>
      staff
        .filter(isSeller)
        .map((s) => ({ email: s.email.toLowerCase(), name: s.full_name || s.email, managerId: s.report_manager_id || "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [staff],
  );
  const liveTasks = useMemo(() => tasks.filter((t) => !closedIds.has(t.lead_id) && shownTask(t, owners)), [tasks, closedIds, owners]);
  return { leads, tasks: liveTasks, orders, sellers, actor, isAdmin: auth.isAdmin, email, error, settingsVersion };
}
export type CrmData = ReturnType<typeof useCrm>;

// A manager's own lead, or a new one nobody has taken.
export const visibleToManager = (l: Pick<Lead, "assigned_to_email" | "status">, email: string) =>
  String(l.assigned_to_email || "").toLowerCase() === email || (!l.assigned_to_email && (l.status === "new" || !l.status));
