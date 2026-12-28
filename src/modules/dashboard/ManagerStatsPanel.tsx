import { useEffect, useState } from "react";
import { UserRound, Users } from "lucide-react";
import { listAll, subscribeOne, upsertOne } from "../../lib/firestoreDb";
import { formatMoney, formatMoneyShort, initialsOf } from "../../lib/format";
import { currentMonth, isSale, saleDay } from "../../lib/salesPeriod";
import type { Manager, Order } from "../../lib/types";
import { shownRows, teamRows, type TeamRow } from "../../lib/teamStats";
import AsyncState from "../../components/ui/AsyncState";

// Owner's switch «Umumiy | Faqat o'zini» (2026-12-11): what sellers see —
// crm_settings/main.team_stats_public (lib/teamStats.ts).
type Props = { owner: boolean; myId: string | null; actorEmail?: string };

export default function ManagerStatsPanel({ owner, myId, actorEmail = "" }: Props) {
  const [all, setAll] = useState<TeamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPublic, setIsPublic] = useState(false);

  useEffect(() => subscribeOne<{ team_stats_public?: boolean }>("crm_settings", "main", (d) => setIsPublic(Boolean(d && d.team_stats_public))), []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const month = currentMonth();
      const [managers, allOrders] = await Promise.all([
        listAll<Manager>("managers", { orderBy: ["created_at", "asc"] }),
        listAll<Order>("orders"),
      ]);
      if (cancelled) return;
      setAll(teamRows(managers, allOrders.filter((o) => isSale(o) && saleDay(o).startsWith(month))));
      setLoading(false);
    };
    void load().catch(() => setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = shownRows(all, { owner, isPublic, myId });
  const setPublic = (v: boolean) => {
    setIsPublic(v);
    void upsertOne("crm_settings", "main", { team_stats_public: v, team_stats_by: actorEmail, team_stats_at: new Date().toISOString() });
  };

  // A seller's own result is already in the cards above; this list is for
  // them only while the owner keeps it «Umumiy».
  if (!owner && !isPublic) return null;

  return (
    <div className="card p-5 h-full">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-ink-900">
              Managerlar statistikasi
            </h2>
            <p className="text-xs text-ink-500">Oy bo'yicha reja bajarilishi</p>
          </div>
        </div>
        {owner && (
          <div className="text-right">
            <div className="inline-flex rounded-full bg-ink-100 p-0.5 text-xs font-bold" role="group" aria-label="Managerlarga ko'rinishi">
              <button type="button" onClick={() => setPublic(true)} className={`rounded-full px-3 py-1.5 transition ${isPublic ? "bg-brand-600 text-white" : "text-ink-500 hover:text-ink-800"}`}>
                Umumiy
              </button>
              <button type="button" onClick={() => setPublic(false)} className={`rounded-full px-3 py-1.5 transition ${!isPublic ? "bg-brand-600 text-white" : "text-ink-500 hover:text-ink-800"}`}>
                Faqat o'zini
              </button>
            </div>
            <div className="mt-1 text-[11px] text-ink-500">Managerlarga ko'rinishi · siz hammasini ko'rasiz</div>
          </div>
        )}
      </div>
      <AsyncState
        loading={loading}
        empty={rows.length === 0}
        emptyLabel="Managerlar mavjud emas"
        emptyDescription="Sozlamalar bo'limida managerlarni qo'shing"
        emptyIcon={<UserRound className="h-5 w-5" />}
      >
        <div className="space-y-3">
          {rows.map(({ manager, revenue, progress }) => (
            <div
              key={manager.id}
              className={`flex items-center gap-3 rounded-xl border p-3 ${!owner && manager.id === myId ? "border-brand-200 bg-brand-50/50" : "border-ink-100"}`}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 font-bold text-white">
                {initialsOf(manager.name)}
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-ink-800">
                    {manager.name}
                    {!owner && manager.id === myId && <span className="ml-1.5 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">Siz</span>}
                  </div>
                  <div className="text-sm font-semibold text-ink-700">
                    {formatMoneyShort(revenue)}
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="progress-track flex-1">
                    <div
                      className={`progress-bar ${
                        progress >= 100
                          ? "bg-emerald-500"
                          : progress >= 60
                          ? "bg-brand-600"
                          : progress >= 30
                          ? "bg-amber-500"
                          : "bg-rose-500"
                      }`}
                      style={{ width: `${Math.min(150, progress)}%` }}
                    />
                  </div>
                  <div
                    className={`w-14 text-right text-xs font-bold ${
                      progress >= 100 ? "text-emerald-600" : "text-ink-700"
                    }`}
                  >
                    {progress.toFixed(0)}%
                  </div>
                </div>
                <div className="mt-1 text-[11px] text-ink-500">
                  Reja: {formatMoney(manager.monthly_plan)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
