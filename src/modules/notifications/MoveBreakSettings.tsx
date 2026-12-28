import { useEffect, useMemo, useState } from "react";
import { listAll, subscribeOne, upsertOne } from "../../lib/firestoreDb";
import {
  breakSlots,
  daySchedule,
  hhmm,
  moveSettings,
  MOVE_DEFAULTS,
  MOVE_HOURS,
  onLunch,
  type DaySchedule,
  type MoveBreakSettings,
} from "../../lib/moveBreak";
import type { Staff } from "../../lib/permissions";
import { getWorkSchedule } from "../../services/attendanceService";

// Sozlamalar → Bildirishnomalar → «🤸 Harakat vaqti» (owner only).
// crm_settings/main.move_break.
export default function MoveBreakSettingsCard({ me }: { me: string }) {
  const [s, setS] = useState<MoveBreakSettings>(MOVE_DEFAULTS);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [msg, setMsg] = useState("");
  const [draft, setDraft] = useState(String(MOVE_DEFAULTS.duration));
  const [general, setGeneral] = useState<DaySchedule | null>(null);
  const [own, setOwn] = useState<Record<string, DaySchedule>>({});

  useEffect(
    () =>
      subscribeOne<{ move_break?: Partial<MoveBreakSettings> }>("crm_settings", "main", (d) => {
        const v = moveSettings(d?.move_break);
        setS(v);
        setDraft(String(v.duration));
      }),
    [],
  );
  useEffect(() => {
    void listAll<Staff>("staff").then((rows) => setStaff(rows.sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email))));
  }, []);

  const save = (patch: Partial<MoveBreakSettings>) => {
    const next = { ...s, ...patch };
    setS(next);
    setMsg("");
    upsertOne("crm_settings", "main", { move_break: { ...next, updated_by: me, updated_at: new Date().toISOString() } }).catch((e) =>
      setMsg(e instanceof Error ? e.message : String(e)),
    );
  };
  const commit = () => {
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n) || n < 1 || n > 30) {
      setDraft(String(s.duration));
      return setMsg("Davomiylik 1 dan 30 daqiqagacha bo'lsin");
    }
    if (n !== s.duration) save({ duration: n, minute: 60 - n });
  };
  const toggleEmail = (email: string) => {
    const e = email.toLowerCase();
    save({ emails: s.emails.includes(e) ? s.emails.filter((x) => x !== e) : [...s.emails, e] });
  };
  const toggleHour = (h: number) => save({ hours: s.hours.includes(h) ? s.hours.filter((x) => x !== h) : [...s.hours, h].sort((a, b) => a - b) });

  // The general schedule (for the lunch chip) and each chosen person's own.
  useEffect(() => {
    void getWorkSchedule()
      .then((w) => setGeneral(daySchedule(w)))
      .catch(() => undefined);
  }, []);
  const emailsKey = s.emails.join(",");
  useEffect(() => {
    let alive = true;
    void Promise.all(
      s.emails.map((e) =>
        getWorkSchedule(e)
          .then((w) => [e, daySchedule(w)] as const)
          .catch(() => null),
      ),
    ).then((rows) => alive && setOwn(Object.fromEntries(rows.filter((r): r is readonly [string, DaySchedule] => !!r))));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailsKey]);

  const generalSch = general || { workStart: "09:00", workEnd: "18:00", breakStart: "13:00", breakEnd: "14:00", offDays: [0] };
  const picked = s.hours.length > 0;
  const shown = s.hours.filter((h) => !onLunch(h * 60 - s.duration, h * 60, generalSch));
  const people = useMemo(
    () =>
      s.emails.map((e) => {
        const p = staff.find((x) => x.email.toLowerCase() === e);
        const sch = own[e] || generalSch;
        return { email: e, name: p?.full_name || e, sch, times: breakSlots(s, sch).map(hhmm) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, staff, own, general],
  );

  return (
    <div className="card divide-y divide-ink-100 px-5">
      <div className="py-3">
        <div className="text-sm font-semibold text-ink-900">🤸 Harakat vaqti</div>
        <div className="text-xs text-ink-500">
          ERP ekrani tanlangan vaqtlarda {s.duration} daqiqaga yumshoq yopiladi: «Ism, harakatlanish vaqti!», taymer va ovoz (boshida, so'nggi 10 soniyada, oxirida). 1 daqiqa oldin ogohlantiradi.
        </div>
      </div>
      <Row label="Yoqilgan">
        <Toggle on={s.enabled} onChange={(v) => save({ enabled: v })} />
      </Row>
      <Row label="Davomiyligi">
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={30}
            className="input !w-20 text-right"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <span className="text-sm text-ink-600">daqiqa</span>
        </div>
      </Row>
      <div className="py-3">
        <div className="text-sm font-semibold text-ink-800">Qaysi vaqtlarda</div>
        <div className="text-xs text-ink-500">Bosib belgilang — faqat belgilangan vaqtlarda bloklanadi. Har biri soat boshida tugaydi.</div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MOVE_HOURS.map((h) => {
            const a = h * 60 - s.duration;
            const lunch = onLunch(a, h * 60, generalSch);
            const on = s.hours.includes(h);
            return (
              <button
                key={h}
                type="button"
                disabled={lunch && !on}
                onClick={() => toggleHour(h)}
                className={`flex items-center justify-between gap-1 rounded-xl border-[1.5px] px-3 py-2 text-sm font-semibold tabular-nums ${
                  on
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                    : lunch
                      ? "cursor-not-allowed border-ink-100 bg-ink-50 text-ink-300"
                      : "border-ink-200 bg-surface text-ink-600 hover:border-emerald-300"
                }`}
              >
                <span>
                  {on ? "✓ " : ""}
                  {hhmm(a)}–{hhmm(h * 60)}
                </span>
                {lunch && <span className="text-[11px] font-normal">tushlik</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {picked
            ? `Kuniga ${shown.length} marta: ${shown.map((h) => hhmm(h * 60 - s.duration)).join(", ")}.`
            : "Hech narsa belgilanmagan — har ish soatida avtomatik (ish boshlanib 1 soat o'tgach, tugashiga 1 soat qolguncha)."}
        </div>
      </div>
      <div className="py-3">
        <div className="mb-2 text-sm text-ink-800">Kimlarga</div>
        <div className="flex flex-wrap gap-1.5">
          {staff.map((p) => {
            const on = s.emails.includes(p.email.toLowerCase());
            return (
              <button
                key={p.email}
                type="button"
                onClick={() => toggleEmail(p.email)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${on ? "bg-emerald-100 text-emerald-800" : "bg-ink-100 text-ink-500"}`}
              >
                {on ? "✓ " : ""}
                {p.full_name || p.email}
                {p.email.toLowerCase() === me ? " (siz)" : ""}
              </button>
            );
          })}
        </div>
      </div>
      <div className="py-3">
        <div className="text-sm font-semibold text-ink-800">Bugun kimda qachon</div>
        <div className="text-xs text-ink-500">
          Odamning ish vaqtidan tashqaridagi va tushlikka to'g'ri kelgan vaqtlar unga chiqmaydi (Davomat → ish tartibi). Yakshanba, dam olish va
          bayram kunlari yo'q. Faqat ERP oynasi yopiladi — telefon va boshqa dasturlar ishlayveradi.
        </div>
        <div className="mt-2 divide-y divide-ink-50">
          {people.length === 0 && <div className="py-2 text-xs text-ink-400">Hech kim tanlanmagan.</div>}
          {people.map((p) => (
            <div key={p.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="text-sm">
                <b className="text-ink-900">{p.name}</b>
                <span className="ml-2 text-xs text-ink-500">
                  ish {p.sch.workStart}–{p.sch.workEnd}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {p.times.length === 0 && <span className="text-xs text-ink-400">bugun yo'q</span>}
                {p.times.map((t) => (
                  <span key={t} className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-emerald-800">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        {msg && <span className="mt-1 block text-xs text-red-600">{msg}</span>}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="text-sm text-ink-800">{label}</div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-ink-200"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}
