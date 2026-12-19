import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../lib/AuthContext";
import { listAll, subscribeOne } from "../lib/firestoreDb";
import { getWorkSchedule } from "../services/attendanceService";
import { clockText, firstName, moveSettings, moveState, MOVE_TIPS, type DaySchedule, type MoveBreakSettings } from "../lib/moveBreak";
import type { Holiday } from "../lib/types";

// «Harakat vaqti»: at :55 of every working hour the ERP is covered for a few
// minutes for the people ticked in Sozlamalar → Bildirishnomalar. Times come
// from the server's clock (the Date header), so a computer with a wrong
// clock or time zone — or one moved by hand — still gets it on time.
let offsetPromise: Promise<number> | null = null;
function serverOffset(): Promise<number> {
  if (!offsetPromise)
    offsetPromise = fetch(`/?t=${Date.now()}`, { method: "HEAD", cache: "no-store" })
      .then((r) => {
        const d = Date.parse(r.headers.get("date") || "");
        return Number.isFinite(d) ? d - Date.now() : 0;
      })
      .catch(() => 0);
  return offsetPromise;
}

// Our own sounds (public/harakat-*.mp3): start chime, a tick each of the last
// 10 seconds (higher for the last 3), and an end chime. A browser plays sound
// only after the person has clicked on the page once — they work all day in
// the ERP, so this holds; a refused play is ignored.
const play = (name: "start" | "tik" | "tik2" | "end") => {
  try {
    const a = new Audio(`/harakat-${name}.mp3`);
    a.volume = name === "tik" ? 0.6 : 0.9;
    void a.play().catch(() => undefined);
  } catch {
    /* no audio */
  }
};

export default function MoveBreak() {
  const { user, staff } = useAuth();
  const email = (user?.email || "").toLowerCase();
  const [settings, setSettings] = useState<MoveBreakSettings | null>(null);
  const [sch, setSch] = useState<DaySchedule | null>(null);
  const [holidays, setHolidays] = useState<Set<string>>(new Set());
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => subscribeOne<{ move_break?: Partial<MoveBreakSettings> }>("crm_settings", "main", (d) => setSettings(moveSettings(d?.move_break))), []);
  const mine = !!settings?.enabled && settings.emails.includes(email);
  const day = new Date(now + offset + 5 * 3600 * 1000).toISOString().slice(0, 10);

  useEffect(() => {
    if (!mine) return;
    let alive = true;
    void serverOffset().then((o) => alive && setOffset(o));
    void getWorkSchedule(email)
      .then((w) =>
        alive &&
        setSch({
          workStart: w.workStart,
          workEnd: w.workEnd,
          breakStart: w.breakStart,
          breakEnd: w.breakEnd,
          offDays: w.offDays && w.offDays.length ? w.offDays : [w.weeklyOffDay ?? 0],
        }),
      )
      .catch(() => alive && setSch({ workStart: "09:00", workEnd: "19:00", breakStart: "12:00", breakEnd: "13:00", offDays: [0] }));
    void listAll<Holiday>("holidays")
      .then((h) => alive && setHolidays(new Set(h.map((x) => String(x.date || "").slice(0, 10)))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mine, email, day]);

  useEffect(() => {
    if (!mine) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [mine]);

  const state = useMemo(
    () => (settings && mine ? moveState(now + offset, settings, sch, holidays, email) : null),
    [now, offset, settings, mine, sch, holidays, email],
  );
  const breaking = state?.phase === "break";
  const [closing, setClosing] = useState(false);
  const prev = useRef<{ phase: string; sec: number; tick: number }>({ phase: "off", sec: 0, tick: -1 });

  // Sounds + the soft exit.
  useEffect(() => {
    if (!state || !settings) return;
    const p = prev.current;
    const total = settings.duration * 60;
    if (state.phase === "break") {
      if (p.phase !== "break" && state.secondsLeft >= total - 3) play("start");
      if (state.secondsLeft <= 10 && state.secondsLeft >= 1 && p.tick !== state.secondsLeft) {
        play(state.secondsLeft <= 3 ? "tik2" : "tik");
        p.tick = state.secondsLeft;
      }
    } else if (p.phase === "break") {
      if (p.sec <= 3) play("end");
      setClosing(true);
      window.setTimeout(() => setClosing(false), 750);
      p.tick = -1;
    }
    p.phase = state.phase;
    p.sec = state.secondsLeft;
  }, [state, settings]);

  // While covered: nothing typed reaches the page underneath.
  useEffect(() => {
    if (!breaking) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const stop = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", stop, true);
    return () => window.removeEventListener("keydown", stop, true);
  }, [breaking]);

  if (!state || (state.phase === "off" && !closing)) return null;
  const name = firstName((staff as { full_name?: string } | null)?.full_name, email);

  if (state.phase === "warn" && !closing)
    return createPortal(
      <div className="fixed bottom-5 left-1/2 z-[2147483000] w-[min(92vw,460px)] -translate-x-1/2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-xl">
        <div className="flex items-center gap-3">
          <span className="text-2xl">⏳</span>
          <div>
            <div className="text-sm font-bold text-amber-900">{state.secondsLeft} soniyadan keyin harakat vaqti</div>
            <div className="text-xs text-amber-800">Yozayotganingizni saqlang — {state.next} da ERP {settings!.duration} daqiqaga yopiladi.</div>
          </div>
        </div>
      </div>,
      document.body,
    );

  const total = settings!.duration * 60;
  const left = breaking ? state.secondsLeft : 0;
  const last10 = left <= 10;
  const r = 84;
  const len = 2 * Math.PI * r;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Harakatlanish vaqti"
      className={`fixed inset-0 z-[2147483000] flex select-none flex-col items-center justify-center overflow-y-auto px-4 text-center text-emerald-50 backdrop-blur-md ${closing && !breaking ? "move-out" : "move-in"}`}
      style={{ background: "radial-gradient(ellipse at 50% 40%, rgba(6,78,59,.94), rgba(4,30,24,.98))" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="absolute right-5 top-5 rounded-full bg-white/10 px-3 py-1.5 text-xs text-emerald-200">🔒 ERP {settings!.duration} daqiqaga yopildi</div>
      <div className="move-card flex flex-col items-center">
      <MoveIcon />
      <div className="mt-4 text-lg font-medium text-emerald-200">{name},</div>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-5xl">Harakatlanish vaqti! 🤸</h1>
      <div className="relative mt-6 h-[190px] w-[190px]">
        <svg viewBox="0 0 190 190" className="absolute inset-0">
          <circle cx="95" cy="95" r={r} stroke="rgba(255,255,255,.12)" strokeWidth="10" fill="none" />
          <circle
            cx="95"
            cy="95"
            r={r}
            stroke={last10 ? "#fbbf24" : "#34d399"}
            strokeWidth="10"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={len}
            strokeDashoffset={len * (1 - left / total)}
            transform="rotate(-90 95 95)"
            style={{ transition: "stroke-dashoffset 1s linear" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <b className={`text-5xl font-extrabold tabular-nums ${last10 ? "text-amber-200" : ""}`} data-no-count>
            {clockText(left)}
          </b>
          <span className="text-sm text-emerald-200">qoldi</span>
        </div>
      </div>
      <div className="mt-7 flex max-w-3xl flex-wrap justify-center gap-3">
        {MOVE_TIPS.map((t) => (
          <div key={t} className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm text-emerald-100">
            {t}
          </div>
        ))}
      </div>
      </div>
      <div className="absolute bottom-5 left-0 right-0 px-4 text-xs text-emerald-300/90 sm:text-sm">
        Uzoq o'tirish chekishdan ham zararli. {settings!.duration} daqiqa harakat — kun bo'yi tetiklik.
        {state.next ? ` · Keyingi harakat vaqti: ${state.next}` : " · Bugungi oxirgi harakat vaqti"}
      </div>
    </div>,
    document.body,
  );
}

function MoveIcon() {
  return (
    <svg width="112" height="112" viewBox="0 0 120 120" fill="none" aria-hidden className="move-wave">
      <circle cx="60" cy="60" r="58" fill="rgba(16,185,129,.18)" stroke="rgba(110,231,183,.5)" strokeWidth="2" />
      <circle cx="60" cy="27" r="9" fill="#ecfdf5" />
      <path d="M60 38 L60 72" stroke="#ecfdf5" strokeWidth="8" strokeLinecap="round" />
      <path d="M60 44 L34 22" stroke="#ecfdf5" strokeWidth="7" strokeLinecap="round" />
      <path d="M60 44 L86 22" stroke="#ecfdf5" strokeWidth="7" strokeLinecap="round" />
      <path d="M60 72 L44 98" stroke="#ecfdf5" strokeWidth="7" strokeLinecap="round" />
      <path d="M60 72 L76 98" stroke="#ecfdf5" strokeWidth="7" strokeLinecap="round" />
      <path d="M22 50 q-6 8 0 16" stroke="#6ee7b7" strokeWidth="3" strokeLinecap="round" />
      <path d="M98 50 q6 8 0 16" stroke="#6ee7b7" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
