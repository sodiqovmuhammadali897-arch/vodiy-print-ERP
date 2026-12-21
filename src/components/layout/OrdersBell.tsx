import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import { subscribeSince } from "../../lib/firestoreDb";
import { bellManagers, bellSince, bellSummary, bellTime, shortSum, todayRows, unseenCount, type BellRow } from "../../lib/orderBell";
import { firstName, hiddenFromTeam } from "../../lib/celebrate";
import { setAdminOrdersPublic, useAdminOrdersPublic } from "../../lib/adminOrders";

// The top bar's bell: today's orders of every manager, in a panel that grows
// out of the bell and goes back into it (lib/orderBell.ts, index.css
// .bell-panel). New orders' toasts fly into it (components/Celebration.tsx
// sends «vp:bell-in»).
export const BELL_IN_EVENT = "vp:bell-in";
const COLORS = ["#10b981", "#0ea5e9", "#a855f7", "#f59e0b", "#ef4444", "#14b8a6"];
const colorOf = (name: string) => COLORS[Math.abs([...name.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % COLORS.length];

const seenKey = (email: string) => `vp_bell_seen_${email || "anon"}`;
const loadSeen = (email: string): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(email)) || "[]") as string[]);
  } catch {
    return new Set();
  }
};
const saveSeen = (email: string, ids: Set<string>) => {
  try {
    localStorage.setItem(seenKey(email), JSON.stringify([...ids].slice(-300)));
  } catch {
    // private window: the number just comes back next time
  }
};

export default function OrdersBell() {
  const { user, isAdmin, isManagerAccount } = useAuth();
  const me = (user?.email || "").toLowerCase();
  // While «Admin buyurtmalari hammaga» is off the team doesn't see the
  // owner's own sales here (lib/adminOrders.ts); the owner sees all.
  const adminPublic = useAdminOrdersPublic();
  const owner = isAdmin && !isManagerAccount;
  const hideAdmin = !owner && !adminPublic;
  const [teamBusy, setTeamBusy] = useState(false);
  const navigate = useNavigate();
  const [rows, setRows] = useState<BellRow[]>([]);
  const [state, setState] = useState<"closed" | "open" | "closing">("closed");
  const [who, setWho] = useState("");
  const [seen, setSeen] = useState<Set<string>>(() => loadSeen(me));
  const [ring, setRing] = useState(0);
  const [now, setNow] = useState(Date.now());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setSeen(loadSeen(me)), [me]);
  useEffect(() => {
    if (!me) return;
    return subscribeSince<BellRow>("celebrations", "created_at", bellSince(), (r) => {
      setRows(r);
      setNow(Date.now());
    });
  }, [me]);
  // A new day after midnight with the page still open.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  // A toast landed in the bell: ring it.
  useEffect(() => {
    const on = () => setRing((n) => n + 1);
    window.addEventListener(BELL_IN_EVENT, on);
    return () => window.removeEventListener(BELL_IN_EVENT, on);
  }, []);

  const today = useMemo(() => todayRows(hideAdmin ? rows.filter((r) => !hiddenFromTeam(r, false)) : rows, now), [rows, now, hideAdmin]);
  const shown = useMemo(() => (who ? today.filter((r) => String(r.manager_name || "").trim() === who) : today), [today, who]);
  const sum = useMemo(() => bellSummary(shown), [shown]);
  const managers = useMemo(() => bellManagers(today), [today]);
  const unseen = unseenCount(today, seen, me);

  const markSeen = () => {
    const next = new Set(seen);
    for (const r of today) next.add(r.id);
    setSeen(next);
    saveSeen(me, next);
  };
  const close = () => {
    if (state !== "open") return;
    setState("closing");
    window.setTimeout(() => setState("closed"), 380);
  };
  const toggle = () => {
    if (state === "open") return close();
    setState("open");
    markSeen();
  };
  // Esc or a click outside closes it.
  useEffect(() => {
    if (state !== "open") return;
    const down = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", esc);
    };
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // Seen while open.
  useEffect(() => {
    if (state === "open" && unseen) markSeen();
  }, [state, unseen]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        data-bell
        onClick={toggle}
        title="Bugungi buyurtmalar"
        aria-label="Bugungi buyurtmalar"
        aria-expanded={state === "open"}
        className={`relative rounded-xl p-2 text-ink-500 hover:bg-ink-100 ${state === "open" ? "bg-ink-100" : ""}`}
      >
        <Bell key={ring} className={`h-5 w-5 ${ring ? "bell-ring" : ""}`} />
        {unseen > 0 && (
          <span key={`b${ring}`} className={`absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-surface bg-red-500 px-1 text-[10px] font-bold leading-none text-white ${ring ? "badge-bump" : ""}`} data-no-count>
            {unseen > 99 ? "99+" : unseen}
          </span>
        )}
      </button>
      {state !== "closed" && (
        <div className={`bell-panel ${state === "open" ? "bell-open" : "bell-closing"} fixed right-3 top-[68px] z-50 flex max-h-[calc(100vh-84px)] w-[400px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-3xl bg-surface shadow-2xl ring-1 ring-ink-900/5 sm:absolute sm:right-0 sm:top-[calc(100%+8px)]`}>
          <div className="border-b border-ink-100 px-5 pb-3 pt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="font-display text-base font-bold text-ink-900">Bugungi buyurtmalar</div>
              {/* Owner 2026-12-21: «shu joyda admin zakazi ko'rinsin ko'rinmasin pitichka tursin» —
                  the same switch as Sozlamalar → Bildirishnomalar (crm_settings/main.admin_orders_public). */}
              {owner && (
                <label
                  className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-medium text-ink-500"
                  title={adminPublic ? "O'zingiz olgan buyurtmalar xodimlarga ham ko'rinadi" : "O'zingiz olgan buyurtmalar faqat sizga ko'rinadi"}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={adminPublic}
                    disabled={teamBusy}
                    onChange={(e) => {
                      setTeamBusy(true);
                      setAdminOrdersPublic(e.target.checked, me)
                        .catch(() => undefined)
                        .finally(() => setTeamBusy(false));
                    }}
                  />
                  Mening zakazlarim xodimlarga ko'rinsin
                </label>
              )}
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-ink-50 px-3 py-2 dark:bg-ink-800/40">
                <div className="text-[11px] text-ink-500">Buyurtma</div>
                <div className="text-lg font-bold text-ink-900" data-no-count>{sum.count}</div>
              </div>
              <div className="rounded-xl bg-ink-50 px-3 py-2 dark:bg-ink-800/40">
                <div className="text-[11px] text-ink-500">Jami summa</div>
                <div className="text-lg font-bold text-ink-900" data-no-count>{shortSum(sum.total)}</div>
              </div>
            </div>
            {managers.length > 1 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {["", ...managers].map((m) => (
                  <button key={m || "all"} type="button" onClick={() => setWho(m)} className={`rounded-full px-2.5 py-1 text-xs font-medium ${who === m ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900" : "bg-ink-100 text-ink-600 dark:bg-ink-800/60"}`}>
                    {m ? firstName(m) : "Hammasi"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="overflow-y-auto px-2.5 py-2">
            {shown.map((r, i) => {
              const name = String(r.manager_name || "").trim() || "—";
              const fresh = !seen.has(r.id) || i === 0;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    close();
                    if (r.order_id) navigate(`/orders/${r.order_id}`);
                  }}
                  className={`bell-item flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left hover:bg-ink-50 dark:hover:bg-ink-800/40 ${fresh && i === 0 ? "bg-emerald-50 dark:bg-emerald-900/20" : ""}`}
                  style={{ animationDelay: `${0.16 + Math.min(i, 10) * 0.06}s` }}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: colorOf(name) }}>
                    {name[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink-900">{firstName(name)}</span>
                    <span className="block truncate text-xs text-ink-500">{[r.customer, (r.order_numbers || []).join(", ")].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold text-ink-900">{shortSum(r.total)}</span>
                    <span className="text-xs text-ink-400">{bellTime(r.created_at)}</span>
                  </span>
                </button>
              );
            })}
            {!shown.length && <div className="px-3 py-8 text-center text-sm text-ink-400">Bugun hali buyurtma yo'q</div>}
          </div>
        </div>
      )}
    </div>
  );
}
