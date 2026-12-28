import { STAFF_POSITIONS, positionLabel, type StaffPosition } from "../../lib/staffPosition";
import { BOT_TASK_ROWS, botTasksOf, type BotTasks } from "../../lib/botTasks";
import { useEffect, useState } from "react";
import { Users, Plus, Pencil, Trash2, ShieldCheck } from "lucide-react";
import { getOne, listAll, upsertOne, deleteOne } from "../../lib/firestoreDb";
import {
  MODULES,
  emptyPermissions,
  fullPermissions,
  type ModuleKey,
  type PermissionAction,
  type Staff,
  type StaffRole,
} from "../../lib/permissions";
import type { Manager } from "../../lib/types";
import { useAuth } from "../../lib/AuthContext";
import Modal from "../../components/ui/Modal";
import AsyncState from "../../components/ui/AsyncState";

const ACTIONS: { key: PermissionAction; label: string }[] = [
  { key: "view", label: "Ko'rish" },
  { key: "edit", label: "Tahrirlash" },
  { key: "delete", label: "O'chirish" },
];

export default function StaffPermissionsPanel() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Staff[]>([]);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);

  const load = async () => {
    setLoading(true);
    const [data, managersData] = await Promise.all([
      listAll<Staff>("staff", { orderBy: ["email", "asc"] }),
      listAll<Manager>("managers", { orderBy: ["created_at", "asc"] }),
    ]);
    setRows(data);
    setManagers(managersData);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (s: Staff) => {
    setEditing(s);
    setModalOpen(true);
  };

  const remove = async (email: string) => {
    if (email === user?.email) {
      alert("O'zingizning hisobingizni o'chira olmaysiz");
      return;
    }
    if (!confirm(`${email} uchun ruxsatlarni o'chirishni tasdiqlaysizmi?`)) return;
    await deleteOne("staff", email);
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-ink-900">
            Xodimlar va ruxsatlar
          </h2>
          <p className="max-w-2xl text-sm text-ink-500">
            Har bir xodim uchun qaysi bo'limlar ko'rinishi, tahrirlash va
            o'chirish mumkinligini belgilang. Xodim avval{" "}
            <strong>Firebase Console'da</strong> login/parol bilan yaratilgan
            bo'lishi kerak — bu yerda faqat ruxsatlar boshqariladi.
          </p>
        </div>
        <button className="btn-primary" onClick={openNew}>
          <Plus className="h-4 w-4" /> Xodim qo'shish
        </button>
      </div>

      <div className="card overflow-hidden">
        <AsyncState
          loading={loading}
          empty={rows.length === 0}
          emptyLabel="Xodimlar qo'shilmagan"
          emptyIcon={<Users className="h-5 w-5" />}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-ink-50/60">
                <tr>
                  <th className="table-th">Email</th>
                  <th className="table-th">Ism</th>
                  <th className="table-th">Rol</th>
                  <th className="table-th">Buyurtmalar</th>
                  <th className="table-th">Davomat xabari</th>
                  <th className="table-th">Botdan oladi</th>
                  <th className="table-th text-right">Amallar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((s) => (
                  <tr key={s.email} className="hover:bg-ink-50/50">
                    <td className="table-td font-medium text-ink-800">
                      {s.email}
                    </td>
                    <td className="table-td">
                      {s.full_name || "-"}
                      {s.position ? (
                        <span className={`chip ml-1.5 ${s.position === "sales" ? "bg-emerald-100 text-emerald-700" : "bg-ink-100 text-ink-600"}`}>{positionLabel(s.position)}</span>
                      ) : (
                        <span className="chip ml-1.5 bg-amber-50 text-amber-700" title="Lavozim tanlanmagan">lavozim?</span>
                      )}
                    </td>
                    <td className="table-td">
                      {s.role === "admin" ? (
                        <span className="chip inline-flex items-center gap-1 bg-amber-100 text-amber-800">
                          <ShieldCheck className="h-3.5 w-3.5" /> Admin
                        </span>
                      ) : (
                        <span className="chip bg-ink-100 text-ink-700">
                          Xodim
                        </span>
                      )}
                    </td>
                    <td className="table-td">
                      {s.report_manager_id ? (
                        <span className="chip bg-brand-50 text-brand-700">
                          {managers.find((m) => m.id === s.report_manager_id)?.name || "Manager"}
                          {s.orders_scope === "all" ? " · hammasi" : " · faqat o'ziniki"}
                        </span>
                      ) : (
                        <span className="text-ink-400">Hammasi</span>
                      )}
                    </td>
                    <td className="table-td whitespace-nowrap text-xs">
                      {s.attendance_notify === false ? (
                        <span className="text-ink-400">O'chirilgan</span>
                      ) : s.telegram_chat_id ? (
                        <span className="chip bg-sky-100 text-sky-700">Telegram{s.role === "admin" || s.bot_ask ? " · savol ✓" : ""}</span>
                      ) : s.phone ? (
                        <span className="chip bg-amber-100 text-amber-800">SMS · {s.phone}</span>
                      ) : (
                        <span className="text-rose-600">Telefon yo'q</span>
                      )}
                    </td>
                    <td className="table-td">
                      <BotChips s={s} />
                    </td>
                    <td className="table-td">
                      <div className="flex items-center justify-end gap-1">
                        <button className="btn-ghost" onClick={() => openEdit(s)}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          className="btn-ghost text-rose-600 hover:bg-rose-50"
                          onClick={() => remove(s.email)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AsyncState>
      </div>

      <StaffFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        staff={editing}
        managers={managers}
        onSaved={() => {
          setModalOpen(false);
          void load();
        }}
      />
    </div>
  );
}

type FormProps = {
  open: boolean;
  onClose: () => void;
  staff: Staff | null;
  managers: Manager[];
  onSaved: () => void;
};

function StaffFormModal({ open, onClose, staff, managers, onSaved }: FormProps) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<StaffRole>("staff");
  const [permissions, setPermissions] = useState(emptyPermissions());
  const [reportManagerId, setReportManagerId] = useState("");
  const [ordersScope, setOrdersScope] = useState<"own" | "all">("own");
  const [phone, setPhone] = useState("");
  const [notify, setNotify] = useState(true);
  const [botAsk, setBotAsk] = useState(false);
  const [botTasks, setBotTasks] = useState<BotTasks>(botTasksOf(null));
  const [amoUserId, setAmoUserId] = useState("");
  const [mzEmail, setMzEmail] = useState("");
  const [position, setPosition] = useState<StaffPosition | "">("");
  const [amoUsers, setAmoUsers] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    void getOne<{ users?: { id: number; name: string }[] }>("amo_meta", "status")
      .then((s) => setAmoUsers(s?.users || []))
      .catch(() => setAmoUsers([]));
  }, [open]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (staff) {
      setEmail(staff.email);
      setFullName(staff.full_name);
      setRole(staff.role);
      // Merge over emptyPermissions() so modules added after this staff
      // record was created (e.g. a brand-new panel) don't crash the grid —
      // they simply default to "no access" until explicitly granted.
      setPermissions({ ...emptyPermissions(), ...(staff.permissions || {}) });
      setReportManagerId(staff.report_manager_id || "");
      setOrdersScope(staff.orders_scope === "all" ? "all" : "own");
      setPhone(staff.phone || "");
      setNotify(staff.attendance_notify !== false);
      setBotAsk(staff.bot_ask === true);
      setBotTasks(botTasksOf(staff));
      setAmoUserId(staff.amo_user_id ? String(staff.amo_user_id) : "");
      setMzEmail(staff.moizvonki_email || "");
      setPosition(staff.position || "");
    } else {
      setEmail("");
      setFullName("");
      setRole("staff");
      setPermissions(emptyPermissions());
      setReportManagerId("");
      setOrdersScope("own");
      setPhone("");
      setNotify(true);
      setBotAsk(false);
      setBotTasks(botTasksOf(null));
      setAmoUserId("");
      setMzEmail("");
      setPosition("");
    }
    setError(null);
  }, [staff, open]);

  const toggle = (moduleKey: ModuleKey, action: PermissionAction) => {
    setPermissions((p) => {
      const current = p[moduleKey][action];
      const modulePerm = { ...p[moduleKey], [action]: !current };
      if (action !== "view" && modulePerm[action]) {
        modulePerm.view = true;
      }
      if (action === "view" && !modulePerm.view) {
        modulePerm.edit = false;
        modulePerm.delete = false;
      }
      return { ...p, [moduleKey]: modulePerm };
    });
  };

  const submit = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) return setError("Email kiritilishi shart");
    if (!fullName.trim()) return setError("Ism kiritilishi shart");
    setSaving(true);
    setError(null);
    try {
      await upsertOne<Staff>("staff", trimmedEmail, {
        email: trimmedEmail,
        full_name: fullName.trim(),
        role,
        permissions: role === "admin" ? fullPermissions() : permissions,
        report_manager_id: reportManagerId || null,
        orders_scope: ordersScope,
        phone: phone.trim(),
        attendance_notify: notify,
        bot_ask: botAsk,
        bot_tasks: botTasks,
        amo_user_id: amoUserId ? Number(amoUserId) : null,
        moizvonki_email: mzEmail.trim().toLowerCase(),
        position: position || null,
      });
      setSaving(false);
      onSaved();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : "Xatolik");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={staff ? "Xodim ruxsatlarini tahrirlash" : "Yangi xodim qo'shish"}
      size="lg"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Bekor qilish
          </button>
          <button className="btn-primary" onClick={submit} disabled={saving}>
            {saving ? "Saqlanmoqda..." : "Saqlash"}
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="label">Email *</label>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={!!staff}
            placeholder="xodim@example.com"
          />
          <p className="mt-1 text-xs text-ink-500">
            Firebase Authentication'da shu email bilan hisob avval yaratilgan
            bo'lishi kerak.
          </p>
        </div>
        <div>
          <label className="label">To'liq ism *</label>
          <input
            className="input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div className="md:col-span-2">
          <label className="label">Lavozim</label>
          <div className="flex flex-wrap gap-1.5">
            {STAFF_POSITIONS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPosition(p.key)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium ${position === p.key ? "bg-ink-900 text-white dark:bg-ink-900 dark:text-ink-50" : "bg-ink-100 text-ink-700"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-500">
            Sotuv bo'limidagi menejerlar ro'yxatlarida faqat «Sotuv menejeri» ko'rinadi.{!position ? " Tanlanmagan — hozircha eski qoida bo'yicha (Manager profili yoki Sotuv bo'limini tahrirlash ruxsati)." : ""}
          </p>
        </div>
        <div>
          <label className="label">Telefon (davomat SMS uchun)</label>
          <input
            id="staff-phone"
            className="input"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+998 90 123 45 67"
          />
        </div>
        <div>
          <label className="label">Davomat xabarlari</label>
          <label className="flex h-[42px] items-center gap-2 text-sm text-ink-700">
            <input id="staff-notify" type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Kech qolsa yoki kelmasa xabar yuborilsin
          </label>
          <p className="mt-1 text-xs text-ink-500">
            {staff?.telegram_chat_id ? "Telegram ulangan: xabar Telegram'ga boradi (bepul)." : "Telegram ulanmagan: xabar SMS bo'lib boradi."}
          </p>
        </div>
        <div>
          <label className="label">Botdan savol so'rash</label>
          <label className="flex h-[42px] items-center gap-2 text-sm text-ink-700">
            <input id="staff-bot-ask" type="checkbox" checked={role === "admin" || botAsk} disabled={role === "admin"} onChange={(e) => setBotAsk(e.target.checked)} />
            Botdan savol so'ray oladi
          </label>
          <p className="mt-1 text-xs text-ink-500">
            {role === "admin"
              ? "Admin botning shaxsiy chatida to'liq Hisobchi bilan ishlaydi: moliya, qarzlar, buyurtmalar, lidlar, ombor va tasdiqlash tugmali o'zgartirishlar."
              : "Telegram botda mahsulot narxlari (Mahsulotlar ruxsati bo'lsa), o'z vazifalari, davomati, KPI'si va — manager bo'lsa — o'z savdosi haqida so'ray oladi. Kompaniya foydasi, xarajat, tannarx va boshqalarning ma'lumoti aytilmaydi."}
          </p>
        </div>
        {amoUsers.length > 0 && (
          <div>
            <label className="label">amoCRM foydalanuvchisi</label>
            <select className="input" value={amoUserId} onChange={(e) => setAmoUserId(e.target.value)}>
              <option value="">Email bo'yicha avtomatik</option>
              {amoUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink-500">Sotuv bo'limi → amoCRM tahlil oynasida shu xodimga faqat o'z raqamlari ko'rinadi.</p>
          </div>
        )}
        <div>
          <label className="label">Mois Zvonki akkaunti</label>
          <input className="input" placeholder="Mois Zvonki'dagi ismi, e-pochtasi yoki raqami" value={mzEmail} onChange={(e) => setMzEmail(e.target.value)} />
          <p className="mt-1 text-xs text-ink-500">Shu xodimning raqamiga kelgan qo'ng'iroqdan ochilgan lid unga biriktiriladi. Bo'sh bo'lsa — xodim telefoni va ismi bo'yicha topiladi.</p>
        </div>
        <div className="rounded-2xl border-2 border-brand-200 bg-brand-50/40 p-4 md:col-span-2">
          <div className="font-display text-sm font-bold text-ink-900">🤖 Bot unga nima bersin</div>
          <p className="mt-0.5 text-xs text-ink-500">Belgilasangiz — bot shu ishlarni shu xodimga beradi. Belgini olsangiz — darhol to'xtaydi.</p>
          <div className="mt-2 divide-y divide-ink-100">
            {BOT_TASK_ROWS.map((r) => (
              <label key={r.key} className="flex cursor-pointer items-start gap-3 py-2.5">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={botTasks[r.key]} onChange={(e) => setBotTasks((b) => ({ ...b, [r.key]: e.target.checked }))} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink-900">{r.label}</span>
                  <span className="block text-xs text-ink-500">{r.hint}</span>
                  {r.key === "recall" && botTasks.recall && (
                    <span className="mt-1.5 inline-flex items-center gap-2 text-xs text-ink-700" onClick={(e) => e.preventDefault()}>
                      Kuniga
                      <input
                        type="number"
                        min={1}
                        max={200}
                        className="input w-20 py-1 text-sm"
                        value={botTasks.recall_per_day}
                        onChange={(e) => setBotTasks((b) => ({ ...b, recall_per_day: Math.max(1, Math.min(200, Number(e.target.value) || 1)) }))}
                      />
                      ta
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
          {(botTasks.recall || botTasks.debts) && (!reportManagerId || !staff?.telegram_chat_id) && (
            <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Eski mijoz va qarzdorlar borishi uchun{!reportManagerId ? " «Manager profili» tanlangan" : ""}{!reportManagerId && !staff?.telegram_chat_id ? " va" : ""}{!staff?.telegram_chat_id ? " Telegram ulangan" : ""} bo'lishi kerak.
            </div>
          )}
        </div>
        <div>
          <label className="label">Rol</label>
          <select
            className="input"
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
          >
            <option value="staff">Xodim (belgilangan ruxsatlar bilan)</option>
            <option value="admin">Admin (to'liq huquq)</option>
          </select>
        </div>
        <div>
          <label className="label">Manager profili</label>
          <select
            className="input"
            value={reportManagerId}
            onChange={(e) => setReportManagerId(e.target.value)}
          >
            <option value="">Manager emas</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-ink-500">
            Bu xodim qaysi managerning buyurtmalariga javobgar ekanini bildiradi.
          </p>
          {reportManagerId && (
            <div className="mt-2 space-y-1.5 rounded-xl bg-ink-50 p-3">
              <div className="text-xs font-semibold text-ink-700">Buyurtmalar va Hisobotda ko'rsin:</div>
              <div className="text-[11px] text-ink-500">Bosh sahifada sotuv menejeri doim faqat o'zinikini ko'radi.</div>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" className="mt-1" checked={ordersScope === "own"} onChange={() => setOrdersScope("own")} />
                <span>
                  <b>Faqat o'ziniki</b> — o'z buyurtmalari, rejasi va qarzdorligi
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" className="mt-1" checked={ordersScope === "all"} onChange={() => setOrdersScope("all")} />
                <span>
                  <b>Hammasini</b> — kompaniyaning barcha buyurtmalari
                </span>
              </label>
            </div>
          )}
        </div>
      </div>

      {role === "staff" && (
        <div className="mt-4">
          <label className="label">Bo'limlar bo'yicha ruxsatlar</label>
          <div className="overflow-x-auto rounded-xl border border-ink-100">
            <table className="w-full text-sm">
              <thead className="bg-ink-50/60">
                <tr>
                  <th className="table-th">Bo'lim</th>
                  {ACTIONS.map((a) => (
                    <th key={a.key} className="table-th text-center">
                      {a.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {MODULES.map((m) => (
                  <tr key={m.key}>
                    <td className="table-td">{m.label}</td>
                    {ACTIONS.map((a) => (
                      <td key={a.key} className="table-td text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={permissions[m.key][a.key]}
                          onChange={() => toggle(m.key, a.key)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}

// What the bot gives this person, as chips in the staff list.
function BotChips({ s }: { s: Staff }) {
  const bt = botTasksOf(s);
  const on = BOT_TASK_ROWS.filter((r) => bt[r.key]);
  if (!on.length) return <span className="text-ink-400">—</span>;
  return (
    <div className="flex max-w-[260px] flex-wrap gap-1">
      {on.map((r) => (
        <span key={r.key} className={`chip whitespace-nowrap ${r.cls}`}>
          {r.chip}
          {r.key === "recall" ? ` · ${bt.recall_per_day}/kun` : ""}
        </span>
      ))}
    </div>
  );
}
