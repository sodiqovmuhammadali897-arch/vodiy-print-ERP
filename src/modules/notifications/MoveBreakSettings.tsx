import { useEffect, useMemo, useState } from "react";
import { listAll, subscribeOne, upsertOne } from "../../lib/firestoreDb";
import { breakSlots, hhmm, moveSettings, MOVE_DEFAULTS, type MoveBreakSettings } from "../../lib/moveBreak";
import type { Staff } from "../../lib/permissions";

// Sozlamalar → Bildirishnomalar → «🤸 Harakat vaqti» (owner only).
// crm_settings/main.move_break.
export default function MoveBreakSettingsCard({ me }: { me: string }) {
  const [s, setS] = useState<MoveBreakSettings>(MOVE_DEFAULTS);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [msg, setMsg] = useState("");
  const [draft, setDraft] = useState(String(MOVE_DEFAULTS.duration));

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
  const times = useMemo(
    () => breakSlots(s, { workStart: "09:00", workEnd: "19:00", breakStart: "12:00", breakEnd: "13:00", offDays: [0] }).map(hhmm),
    [s],
  );

  return (
    <div className="card divide-y divide-ink-100 px-5">
      <div className="py-3">
        <div className="text-sm font-semibold text-ink-900">🤸 Harakat vaqti</div>
        <div className="text-xs text-ink-500">
          Har ish soatida ERP ekrani {s.duration} daqiqaga yumshoq yopiladi: «Ism, harakatlanish vaqti!», taymer va ovoz (boshida, so'nggi 10 soniyada, oxirida). 1 daqiqa oldin ogohlantiradi.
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
      <div className="py-2 text-xs text-ink-500">
        Har soat <b>:{String(s.minute).padStart(2, "0")}</b> dan <b>:00</b> gacha — tanaffus doim soat boshida tugaydi (masalan, 3 daqiqa → 10:57–11:00).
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
      <div className="py-3 text-xs text-ink-500">
        Ish 09:00–19:00, tushlik 12–13 bo'lsa: {times.join(", ")} ({times.length} marta). Har kim o'z ish va tushlik vaqtiga qarab oladi
        (Davomat → ish tartibi); yakshanba, dam olish va bayram kunlari yo'q. Faqat ERP oynasi yopiladi — telefon va boshqa dasturlar ishlayveradi.
        {msg && <span className="mt-1 block text-red-600">{msg}</span>}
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
