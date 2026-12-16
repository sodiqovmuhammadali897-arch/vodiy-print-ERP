import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  X,
  CheckCircle2,
  Loader2,
  Phone,
  Plus,
  RotateCcw,
  Save,
  XCircle,
} from "lucide-react";
import { subscribeOne, subscribeWhere } from "../../../lib/firestoreDb";
import { formatDateTime, formatMoney } from "../../../lib/format";
import { LeadInfoError, leadMissing, MISSING_LABEL, type MissingKey } from "../../../lib/leadReady";
import { takeFill } from "./fillRequest";
import {
  BUSINESS_TYPES,
  CRM_COLUMNS,
  CRM_SOURCES,
  CRM_TASK_TYPES,
  CUSTOMER_TYPES,
  MANUAL_COLUMNS,
  ORDER_VOLUMES,
  PAYMENT_TYPES_CRM,
  PRODUCT_TYPES,
  REGIONS,
  columnOf,
  needsTask,
  taskDueAt,
  taskState,
  type CrmColumn,
} from "../../../lib/crm";
import {
  addLeadNote,
  addLeadTask,
  claimLead,
  moveToColumn,
  reassignLeadTasks,
  reopenLead,
  updateCrmLead,
} from "../../../lib/crmService";
import type { Lead, LeadActivity } from "../../../lib/types";
import { useCrm, visibleToManager, type CrmData } from "./useCrm";
import LostModal from "./LostModal";
import { TaskRow } from "./TaskList";
import { useCrmOpen } from "./crmOpen";
import { useSalesFon } from "../SalesFon";
import { ImageAttachBar, ImageThumbs, useImageAttach } from "./ImageAttach";
import { useBaseOf } from "./useBase";
import { History } from "./BasePage";
import CustomerPanel from "./CustomerPanel";
import SmsModal from "./SmsModal";
import { historyFor } from "../../../lib/crmBase";

// One lead: its stage, fields (amoCRM's), timeline and tasks.
const tashToday = () =>
  new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const FIELDS: (keyof Lead)[] = [
  "full_name",
  "phone",
  "brand",
  "telegram",
  "assigned_to_email",
  "customer_type",
  "source",
  "region",
  "industry",
  "product_types",
  "order_volume",
  "quantity",
  "estimated_amount",
  "payment_type",
  "ready_date",
  "address",
  "tags",
  "note",
];

// /leads/:id — the lead on its own page (old links, Telegram).
export default function LeadPage() {
  const { id = "" } = useParams();
  useSalesFon(); // the same picture as Sotuv bo'limi
  return <LeadCard id={id} />;
}

// The lead card. `panel`: inside Sotuv bo'limi's right-side panel
// (LeadDrawer.tsx, 2026-11-26 — like amoCRM): fields on the left, tasks and
// the history on the right, a close button instead of «← Lidlar».
export function LeadCard({ id, crm, panel = false, onClose }: { id: string; crm?: CrmData; panel?: boolean; onClose?: () => void }) {
  const navigate = useNavigate();
  const own = useCrm(!crm);
  const { tasks, orders, sellers, actor, isAdmin } = crm || own;
  const openToManagers = useCrmOpen();
  const [lead, setLead] = useState<Lead | null | undefined>(undefined);
  const [acts, setActs] = useState<LeadActivity[]>([]);
  const [form, setForm] = useState<Partial<Lead>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [handedTo, setHandedTo] = useState<string | null>(null);
  // «Dizayn / avans» refused — the customer's details are missing (leadReady.ts).
  const [missing, setMissing] = useState<MissingKey[] | null>(() => takeFill(id));
  const [note, setNote] = useState("");
  const noteImgs = useImageAttach();
  const taskImgs = useImageAttach();
  const [nt, setNt] = useState({
    type: "call",
    date: tashToday(),
    time: "",
    note: "",
  });
  const [addingTask, setAddingTask] = useState(false);

  // A lead the rules don't let this person read (another manager's) → «denied».
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    setDenied(false);
    return subscribeOne<Lead>("leads", id, (l) => setLead(l), () => setDenied(true));
  }, [id]);
  useEffect(
    () =>
      subscribeWhere<LeadActivity>("lead_activities", "lead_id", id, setActs),
    [id],
  );
  useEffect(() => {
    if (lead)
      setForm(
        Object.fromEntries(FIELDS.map((k) => [k, lead[k]])) as Partial<Lead>,
      );
  }, [lead]);

  const myTasks = useMemo(
    () => tasks.filter((t) => t.lead_id === id),
    [tasks, id],
  );
  const open = useMemo(
    () =>
      myTasks
        .filter((t) => t.status === "open")
        .sort((a, b) => taskDueAt(a) - taskDueAt(b)),
    [myTasks],
  );
  const done = useMemo(
    () =>
      myTasks
        .filter((t) => t.status === "done")
        .sort((a, b) =>
          String(b.completed_at).localeCompare(String(a.completed_at)),
        )
        .slice(0, 5),
    [myTasks],
  );
  const timeline = useMemo(
    () =>
      [...acts].sort((a, b) =>
        String(b.created_at).localeCompare(String(a.created_at)),
      ),
    [acts],
  );

  // Managers only once the owner opened the section (crmOpen.ts).
  if (!isAdmin && openToManagers === false) return <Navigate to="/leads" replace />;
  // A manager who just handed their lead to someone else (2026-12-12).
  if (!isAdmin && handedTo)
    return (
      <div className="card space-y-3 p-8 text-center text-sm text-ink-600">
        <div className="text-base font-semibold text-ink-900">✅ Lid {handedTo}ga o'tkazildi</div>
        <div>Uning ochiq zadachalari ham o'sha menejerga o'tdi. Endi bu lid sizda ko'rinmaydi.</div>
        {onClose && (
          <button type="button" className="btn-secondary" onClick={onClose}>
            Yopish
          </button>
        )}
      </div>
    );
  // A manager opens only their own lead or an untaken new one (2026-11-26);
  // since 2026-12-14 the database itself refuses another's lead (denied).
  if (!isAdmin && (denied || (lead && !visibleToManager(lead, (crm || own).email))))
    return <div className="card p-8 text-center text-sm text-ink-500">Bu lid boshqa menejerga biriktirilgan — uni faqat o'sha menejer va rahbar ko'radi.</div>;
  if (lead === undefined)
    return (
      <div className="flex justify-center py-16 text-ink-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  if (lead === null)
    return (
      <div className="card p-8 text-center text-sm text-ink-500">
        Lid topilmadi.
      </div>
    );

  const col = columnOf(lead, orders);
  const order = lead.converted_order_id
    ? orders[lead.converted_order_id]
    : null;
  const dirty = FIELDS.some(
    (k) => JSON.stringify(form[k] ?? "") !== JSON.stringify(lead[k] ?? ""),
  );
  const set = (patch: Partial<Lead>) => setForm((f) => ({ ...f, ...patch }));
  const title = lead.brand
    ? `«${lead.brand}»`
    : lead.full_name || lead.phone || lead.lead_number || "Lid";

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Bo'lmadi");
    } finally {
      setBusy(false);
    }
  };
  // Mas'ul: the owner on any lead; a manager on their own lead (2026-12-12,
  // the owner: «muhammadiyor gaplashgan lid nuridinga o'tib qolsa nuridin
  // masulni o'zgartira oladigan qilish kerak»). The rules already let a
  // manager update their own lead and their own tasks.
  const myEmail = (crm || own).email.toLowerCase();
  const canAssign = isAdmin || (!!lead.assigned_to_email && lead.assigned_to_email.toLowerCase() === myEmail);
  const save = () => {
    const o = sellers.find((s) => s.email === form.assigned_to_email);
    const handing = !isAdmin && !!o && o.email !== myEmail && o.email !== (lead.assigned_to_email || "").toLowerCase();
    if (handing && !window.confirm(`Lid ${o.name}ga o'tkazilsinmi? Ochiq zadachalari ham o'tadi va lid sizda ko'rinmay qoladi.`)) return;
    return run(async () => {
      await updateCrmLead(lead.id, {
        ...form,
        estimated_amount: Number(form.estimated_amount) || 0,
        ...(o ? { assigned_to_name: o.name } : {}),
      });
      // A new mas'ul takes the lead's open tasks with it (2026-12-08).
      if (o && (form.assigned_to_email || "").toLowerCase() !== (lead.assigned_to_email || "").toLowerCase())
        await reassignLeadTasks(lead, { email: o.email, name: o.name }, tasks, actor);
      if (handing && o) setHandedTo(o.name);
    }, "Saqlandi");
  };
  const move = (c: CrmColumn) => {
    if (!MANUAL_COLUMNS.includes(c) && !lead.converted_order_id) {
      const m = leadMissing(lead);
      if (m.length) {
        setMissing(m);
        setMsg(null);
        return;
      }
    }
    return run(async () => {
      if (
        !MANUAL_COLUMNS.includes(c) &&
        !lead.converted_order_id &&
        !window.confirm("Yutildimi? Mijoz va buyurtma qoralamasi ochiladi.")
      )
        return;
      try {
        const r = await moveToColumn(lead, c, actor);
        if (r.orderId && !lead.converted_order_id)
          navigate(`/orders/${r.orderId}/edit`);
      } catch (e) {
        if (e instanceof LeadInfoError) return setMissing(e.missing);
        throw e;
      }
    });
  };
  // Live: what the saved lead still lacks, and which fields to paint red.
  const savedMissing = missing ? leadMissing(lead) : [];
  const formMissing = missing ? leadMissing(form) : [];
  const bad = (k: MissingKey) => formMissing.includes(k);

  return (
    <div className="space-y-4">
      {missing && !lead.converted_order_id && (
        savedMissing.length ? (
          <div className="rounded-xl border border-rose-400 bg-rose-50 px-4 py-3 text-rose-900 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-100">
            <div className="font-bold">⚠️ Buyurtmaga o'tkazib bo'lmaydi — mijoz ma'lumotlari kiritilmagan</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {savedMissing.map((k) => (
                <span key={k} className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800 dark:bg-rose-900/60 dark:text-rose-100">
                  {MISSING_LABEL[k]}
                </span>
              ))}
            </div>
            <div className="mt-1.5 text-sm text-rose-700 dark:text-rose-200">
              Qizil maydonlarni to'ldirib, «Saqlash»ni bosing — keyin bosqichni «Dizayn / avans»ga qayta o'tkazing.
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-100">
            <span>✅ Mijoz ma'lumotlari to'ldirildi — endi bosqichni «Dizayn / avans»ga o'tkazishingiz mumkin.</span>
            <button type="button" className="text-emerald-700 underline dark:text-emerald-300" onClick={() => setMissing(null)}>
              Yopish
            </button>
          </div>
        )
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {panel ? (
            <div className="text-sm text-ink-500">{lead.lead_number}</div>
          ) : (
            <Link
              to="/leads?v=lidlar"
              className="inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-900"
            >
              <ArrowLeft className="h-4 w-4" /> Lidlar · {lead.lead_number}
            </Link>
          )}
          <h1 className="mt-0.5 truncate font-display text-2xl font-bold text-ink-900">
            {title}
            {lead.interested_product_name && (
              <span className="ml-2 text-lg font-semibold text-ink-500">
                — {lead.interested_product_name}
              </span>
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!lead.assigned_to_email && lead.status !== "lost" && (
            <button
              type="button"
              className="btn-primary bg-emerald-600 hover:bg-emerald-700"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    claimLead(
                      lead,
                      tasks.filter((t) => t.lead_id === lead.id && t.status === "open"),
                      actor,
                    ),
                  "Lid sizniki — «Qabul qilindi» bosqichida",
                )
              }
            >
              <CheckCircle2 className="h-4 w-4" /> Qabul qildim
            </button>
          )}
          {lead.phone && (
            <a
              className="btn-secondary"
              href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}
            >
              <Phone className="h-4 w-4" /> Qo'ng'iroq qilish
            </a>
          )}
          {lead.phone && lead.status !== "lost" && (
            <button type="button" className="btn-secondary" onClick={() => setSmsOpen(true)}>
              ✉️ SMS
            </button>
          )}
          {lead.status === "lost" ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void run(() => reopenLead(lead, actor))}
            >
              <RotateCcw className="h-4 w-4" /> Qayta ochish
            </button>
          ) : (
            !lead.converted_order_id && (
              <button
                type="button"
                className="btn-secondary text-rose-600"
                onClick={() => setLost(true)}
              >
                <XCircle className="h-4 w-4" /> Yo'qotildi
              </button>
            )
          )}
          {lead.converted_order_id ? (
            <Link
              to={`/orders/${lead.converted_order_id}`}
              className="btn-primary"
            >
              Buyurtma {order?.order_number || ""} →
            </Link>
          ) : (
            lead.status !== "lost" && (
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void move("advance")}
              >
                <CheckCircle2 className="h-4 w-4" /> Yutildi → buyurtma
              </button>
            )
          )}
          {panel && onClose && (
            <button type="button" onClick={onClose} aria-label="Yopish" title="Yopish (Esc)" className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 hover:text-ink-900">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {lead.status === "lost" ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-900/20 dark:text-rose-200">
          Yo'qotilgan — sabab: <b>{lead.lost_reason || "—"}</b>
          {lead.lost_comment ? ` (${lead.lost_comment})` : ""}
        </div>
      ) : (
        <div className="flex overflow-x-auto">
          {CRM_COLUMNS.map((c, i) => {
            const idx = CRM_COLUMNS.findIndex((x) => x.key === col);
            const state = i < idx ? "done" : i === idx ? "cur" : "next";
            return (
              <button
                key={c.key}
                type="button"
                disabled={busy || c.key === col}
                onClick={() => void move(c.key)}
                className={`min-w-[120px] flex-1 px-3 py-2 text-center text-xs font-semibold transition ${state === "cur" ? "bg-brand-600 text-white" : state === "done" ? "bg-brand-100 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200" : "bg-ink-100 text-ink-500 hover:bg-ink-200"}`}
                style={{
                  clipPath:
                    "polygon(0 0, 94% 0, 100% 50%, 94% 100%, 0 100%, 6% 50%)",
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-ink-200 bg-surface px-4 py-2.5 text-sm text-ink-700">
          {msg}
        </div>
      )}

      <div className={panel ? "grid grid-cols-1 gap-4 md:grid-cols-[330px_minmax(0,1fr)] md:grid-rows-[auto_1fr]" : "grid grid-cols-1 gap-4 xl:grid-cols-[340px_1fr_330px]"}>
        <section className={`card space-y-2.5 p-4 ${panel ? "md:col-start-1 md:row-span-2 md:row-start-1" : ""}`}>
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-ink-900">
              Mijoz va lid
            </h3>
            {dirty && (
              <button
                type="button"
                className="btn-primary py-1 text-xs"
                disabled={busy}
                onClick={() => void save()}
              >
                <Save className="h-3.5 w-3.5" /> Saqlash
              </button>
            )}
          </div>
          <BaseHistory phone={lead.phone} leadId={lead.id} names={Object.fromEntries(sellers.map((x) => [x.email, x.name]))} />
          {(lead.form_answers || []).length > 0 && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 dark:border-sky-800 dark:bg-sky-900/20">
              <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
                🧾 Formada to'ldirgani{lead.form_name ? ` · ${lead.form_name}` : ""}
              </div>
              <dl className="space-y-0.5 text-sm">
                {(lead.form_answers || []).map((a, i) => (
                  <div key={i} className="grid grid-cols-[110px_1fr] gap-2">
                    <dt className="truncate text-ink-500" title={a.label}>
                      {a.label}
                    </dt>
                    <dd className="min-w-0 break-words font-semibold text-ink-900">{a.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          <Txt
            label="Ism"
            v={form.full_name}
            on={(v) => set({ full_name: v })}
            bad={bad("full_name")}
            hint="Haqiqiy ismni yozing"
          />
          <Txt label="Telefon" v={form.phone} on={(v) => set({ phone: v })} bad={bad("phone")} hint="To'liq raqam kerak" />
          <Txt
            label="Brend nomi"
            v={form.brand}
            on={(v) => set({ brand: v })}
          />
          <Txt
            label="Telegram"
            v={form.telegram}
            on={(v) => set({ telegram: v })}
          />
          {canAssign ? (
            <Sel
              label="Mas'ul"
              v={form.assigned_to_email}
              on={(v) => set({ assigned_to_email: v })}
              options={sellers.map(
                (s) => [s.email, s.name] as [string, string],
              )}
            />
          ) : (
            <Row label="Mas'ul">{lead.assigned_to_name || "—"}</Row>
          )}
          <Sel
            label="Mijoz turi"
            v={form.customer_type}
            on={(v) => set({ customer_type: v })}
            options={CUSTOMER_TYPES}
          />
          <Sel
            label="Manba"
            v={form.source}
            on={(v) => set({ source: v })}
            options={CRM_SOURCES}
          />
          <Sel
            label="Viloyat"
            v={form.region}
            on={(v) => set({ region: v })}
            options={REGIONS}
            bad={bad("region")}
            hint="Viloyatni tanlang"
          />
          <Sel
            label="Biznes turi"
            v={form.industry}
            on={(v) => set({ industry: v })}
            options={BUSINESS_TYPES}
          />
          <Multi
            label="Mahsulot turi"
            v={form.product_types || []}
            on={(v) => set({ product_types: v })}
            options={PRODUCT_TYPES}
            bad={bad("product_types")}
            hint="Kamida bittasini tanlang"
          />
          <Sel
            label="Buyurtma hajmi"
            v={form.order_volume}
            on={(v) => set({ order_volume: v })}
            options={ORDER_VOLUMES}
          />
          <Txt
            label="Nechta"
            v={form.quantity}
            on={(v) => set({ quantity: v })}
          />
          <Txt
            label="Taxminiy summa"
            v={form.estimated_amount ? String(form.estimated_amount) : ""}
            on={(v) =>
              set({ estimated_amount: Number(v.replace(/\D/g, "")) || 0 })
            }
          />
          <Sel
            label="To'lov turi"
            v={form.payment_type}
            on={(v) => set({ payment_type: v })}
            options={PAYMENT_TYPES_CRM}
          />
          <Row label="Tayyor bo'lish">
            <input
              type="date"
              className="input py-1"
              value={form.ready_date || ""}
              onChange={(e) => set({ ready_date: e.target.value || null })}
            />
          </Row>
          <Txt
            label="Manzil"
            v={form.address}
            on={(v) => set({ address: v })}
          />
          <Row label="Teglar">
            <input
              className="input py-1"
              placeholder="vergul bilan: korporativ, Namangan"
              value={(form.tags || []).join(", ")}
              onChange={(e) =>
                set({
                  tags: e.target.value
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean),
                })
              }
            />
          </Row>
          <Row label="Izoh">
            <textarea
              className="input min-h-[60px] py-1"
              value={form.note || ""}
              onChange={(e) => set({ note: e.target.value })}
            />
          </Row>
          {order && (
            <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200">
              Buyurtma: <b>{order.order_number}</b> ·{" "}
              {formatMoney(order.total_amount || 0)}
            </div>
          )}
        </section>

        <section className={`card p-4 ${panel ? "md:col-start-2 md:row-start-2" : ""}`}>
          <h3 className="mb-2 font-display text-sm font-bold text-ink-900">
            Tarix
          </h3>
          <div className="flex gap-2">
            <textarea
              className="input min-h-[52px] flex-1"
              placeholder="Izoh yozing… (rasmni Ctrl+V bilan qo'shsa bo'ladi)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onPaste={noteImgs.onPaste}
            />
            <button
              type="button"
              className="btn-primary self-end"
              disabled={busy || noteImgs.busy || (!note.trim() && !noteImgs.images.length)}
              onClick={() =>
                void run(async () => {
                  await addLeadNote(lead.id, note, actor, noteImgs.images);
                  setNote("");
                  noteImgs.reset();
                })
              }
            >
              Qo'shish
            </button>
          </div>
          <div className="mt-1.5">
            <ImageAttachBar s={noteImgs} />
          </div>
          <div className="mt-3 divide-y divide-ink-100">
            {timeline.map((a) => (
              <div key={a.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-ink-900">
                    {a.kind === "call"
                      ? `📞 ${a.call_direction === "in" ? "Kiruvchi" : "Chiquvchi"} qo'ng'iroq${a.call_answered === false ? " — javobsiz" : a.call_duration_seconds ? ` · ${Math.floor(a.call_duration_seconds / 60)} daq ${a.call_duration_seconds % 60} s` : ""}`
                      : a.text}
                  </span>
                  <span className="text-xs text-ink-400">
                    {formatDateTime(a.created_at)} · {a.actor_name}
                  </span>
                </div>
                <ImageThumbs images={a.images} />
                {a.kind === "sms" && a.sms_text && (
                  <div className={`mt-1.5 whitespace-pre-wrap rounded-lg px-2.5 py-2 text-xs ${a.sms_ok === false ? "bg-rose-50 text-rose-800 line-through decoration-rose-300 dark:bg-rose-950/40 dark:text-rose-200" : a.sms_dir === "in" ? "bg-brand-50 text-brand-900 dark:bg-brand-900/30 dark:text-brand-100" : "bg-ink-50 text-ink-700"}`}>
                    {a.sms_text}
                  </div>
                )}
                {a.kind === "sms" && a.sms_ok !== false && a.sms_dir !== "in" && (
                  <div className={`mt-1 text-[11px] ${a.sms_phone === "sent" ? "text-emerald-600" : a.sms_phone === "late" ? "text-amber-600" : "text-ink-400"}`}>
                    {a.sms_phone === "sent"
                      ? "✓ Telefon yubordi"
                      : a.sms_phone === "late"
                        ? "⚠ Telefondan ketmadi — telefonda Mois Zvonki ochiqmi, internet bormi?"
                        : "⏳ Mois Zvonki qabul qildi, telefon tasdig'i kutilmoqda"}
                  </div>
                )}
                {a.kind === "call" && a.call_recording_url && (
                  <audio
                    controls
                    preload="none"
                    src={a.call_recording_url}
                    className="mt-1.5 h-8 w-full"
                  />
                )}
              </div>
            ))}
            {!timeline.length && (
              <div className="py-6 text-center text-sm text-ink-400">
                Hali yozuv yo'q.
              </div>
            )}
          </div>
        </section>

        <section className={`order-first space-y-3 ${panel ? "md:order-none md:col-start-2 md:row-start-1" : "xl:order-none"}`}>
          {needsTask(col) && !open.length && (
            <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs text-orange-900 dark:border-orange-900/50 dark:bg-orange-900/20 dark:text-orange-200">
              ⚠ Bu lidda zadacha yo'q. Har bir ochiq lidda keyingi qadam
              (zadacha) bo'lishi shart.
            </div>
          )}
          <div className="card space-y-2 p-4">
            <h3 className="font-display text-sm font-bold text-ink-900">
              Zadachalar
            </h3>
            {open.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                actor={actor}
                late={taskState(t) === "late"}
                compact
              />
            ))}
            {addingTask ? (
              <div className="space-y-2 rounded-xl border border-brand-200 p-3">
                <select
                  className="input py-1.5"
                  value={nt.type}
                  onChange={(e) => setNt({ ...nt, type: e.target.value })}
                >
                  {CRM_TASK_TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.icon} {t.label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    className="input py-1.5"
                    value={nt.date}
                    onChange={(e) => setNt({ ...nt, date: e.target.value })}
                  />
                  <input
                    type="time"
                    className="input py-1.5"
                    value={nt.time}
                    onChange={(e) => setNt({ ...nt, time: e.target.value })}
                  />
                </div>
                <input
                  className="input py-1.5"
                  placeholder="Nima qilish kerak (ixtiyoriy) — rasm uchun Ctrl+V"
                  value={nt.note}
                  onChange={(e) => setNt({ ...nt, note: e.target.value })}
                  onPaste={taskImgs.onPaste}
                />
                <ImageAttachBar s={taskImgs} />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-primary flex-1 py-1.5"
                    disabled={busy || taskImgs.busy || !nt.date}
                    onClick={() =>
                      void run(async () => {
                        await addLeadTask(
                          lead,
                          nt.type,
                          nt.date,
                          nt.time,
                          nt.note.trim(),
                          actor,
                          taskImgs.images,
                        );
                        taskImgs.reset();
                        setAddingTask(false);
                        setNt({
                          type: "call",
                          date: tashToday(),
                          time: "",
                          note: "",
                        });
                      })
                    }
                  >
                    Qo'yish
                  </button>
                  <button
                    type="button"
                    className="btn-secondary py-1.5"
                    onClick={() => setAddingTask(false)}
                  >
                    Bekor
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn-secondary w-full justify-center"
                onClick={() => setAddingTask(true)}
              >
                <Plus className="h-4 w-4" /> Zadacha qo'shish
              </button>
            )}
            {done.length > 0 && (
              <div className="pt-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                  Bajarilganlar
                </div>
                {done.map((t) => (
                  <div
                    key={t.id}
                    className="border-t border-ink-100 py-1.5 text-xs text-ink-600"
                  >
                    ✓ {t.result || "—"}{" "}
                    <span className="text-ink-400">
                      · {formatDateTime(t.completed_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
      {smsOpen && <SmsModal lead={lead} onClose={() => setSmsOpen(false)} onSent={(m) => setMsg(m)} />}
      {lost && (
        <LostModal
          lead={lead}
          tasks={open}
          actor={actor}
          onClose={() => setLost(false)}
        />
      )}
    </div>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-2 text-sm">
      <span className="text-ink-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
// A required field still empty when «Dizayn / avans» was refused (leadReady.ts).
const BAD = "border-rose-500 ring-2 ring-rose-500/20";
function Hint({ bad, hint }: { bad?: boolean; hint?: string }) {
  return bad && hint ? <div className="mt-0.5 text-xs text-rose-600 dark:text-rose-300">{hint}</div> : null;
}
function Txt({
  label,
  v,
  on,
  bad,
  hint,
}: {
  label: string;
  v?: string;
  on: (v: string) => void;
  bad?: boolean;
  hint?: string;
}) {
  return (
    <Row label={bad ? `${label} *` : label}>
      <input
        className={`input py-1 ${bad ? BAD : ""}`}
        value={v || ""}
        onChange={(e) => on(e.target.value)}
      />
      <Hint bad={bad} hint={hint} />
    </Row>
  );
}
function Sel({
  label,
  v,
  on,
  options,
  bad,
  hint,
}: {
  label: string;
  v?: string;
  on: (v: string) => void;
  options: (string | [string, string])[];
  bad?: boolean;
  hint?: string;
}) {
  const opts = options.map((o) =>
    Array.isArray(o) ? o : ([o, o] as [string, string]),
  );
  return (
    <Row label={bad ? `${label} *` : label}>
      <select
        className={`input py-1 ${bad ? BAD : ""}`}
        value={v || ""}
        onChange={(e) => on(e.target.value)}
      >
        <option value="">—</option>
        {v && !opts.some(([k]) => k === v) && <option value={v}>{v}</option>}
        {opts.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <Hint bad={bad} hint={hint} />
    </Row>
  );
}
function Multi({
  label,
  v,
  on,
  options,
  bad,
  hint,
}: {
  label: string;
  v: string[];
  on: (v: string[]) => void;
  options: string[];
  bad?: boolean;
  hint?: string;
}) {
  return (
    <Row label={bad ? `${label} *` : label}>
      <div className={`flex flex-wrap gap-1 ${bad ? "rounded-lg p-1 " + BAD + " border" : ""}`}>
        {v.map((x) => (
          <button
            key={x}
            type="button"
            className="rounded-md bg-brand-50 px-1.5 py-0.5 text-xs text-brand-800 dark:bg-brand-900/30 dark:text-brand-200"
            onClick={() => on(v.filter((y) => y !== x))}
            title="Olib tashlash"
          >
            {x} ✕
          </button>
        ))}
        <select
          className="input w-auto py-0.5 text-xs"
          value=""
          onChange={(e) => e.target.value && on([...v, e.target.value])}
        >
          <option value="">+ qo'shish</option>
          {options
            .filter((o) => !v.includes(o))
            .map((o) => (
              <option key={o}>{o}</option>
            ))}
        </select>
      </div>
      <Hint bad={bad} hint={hint} />
    </Row>
  );
}

// The same phone's earlier closed deals (Mijozlar bazasi): who talked, why
// it was lost, what they asked — so another manager sees it (2026-11-26).
function BaseHistory({ phone, leadId, names }: { phone: string; leadId: string; names: Record<string, string> }) {
  const doc = useBaseOf(phone);
  const deals = historyFor(doc, leadId);
  const [open, setOpen] = useState(true);
  const [full, setFull] = useState(false);
  if (!doc || (!deals.length && !doc.calls_count)) return null;
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 dark:border-amber-800 dark:bg-amber-900/20">
      <button type="button" className="flex w-full items-center justify-between text-left text-[10.5px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200" onClick={() => setOpen((o) => !o)}>
        <span>📚 Oldin {deals.length} marta murojaat qilgan</span>
        <span>{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="mt-1.5 space-y-2">
          <History deals={deals} />
          <button type="button" className="w-full rounded-lg border border-amber-300 bg-surface px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-100" onClick={() => setFull(true)}>
            To'liq tarix{doc.calls_count ? ` · 📞 ${doc.calls_count} qo'ng'iroq` : ""}{doc.notes?.length ? ` · ${doc.notes.length} izoh` : ""}
          </button>
        </div>
      )}
      {full && <CustomerPanel c={doc} names={names} onClose={() => setFull(false)} />}
    </div>
  );
}
