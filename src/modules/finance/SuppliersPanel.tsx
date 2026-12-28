import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, FilePlus2, HandCoins, Trash2, Factory } from "lucide-react";
import { deleteOne, insertOne, listAll } from "../../lib/firestoreDb";
import { VENDOR_EXPENSE_CATEGORY } from "../../lib/orderConstants";
import type { Expense, ProductionCompany, SupplierInvoice } from "../../lib/types";
import type { MarginRow } from "../../lib/margin";
import { formatDate, formatMoney, formatMoneyShort } from "../../lib/format";
import { useAuth } from "../../lib/AuthContext";
import { exportCsv } from "../../lib/exportCsv";
import { LEDGER_FROM, ledgerEntries, ledgerMonths, monthLedger, monthName, similarVendors } from "../../lib/supplierLedger";
import { mergeVendors } from "../../lib/vendorMerge";
import Modal from "../../components/ui/Modal";
import AsyncState from "../../components/ui/AsyncState";
import NumInput from "../../components/ui/NumInput";

type Props = {
  // All-time expenses — the ledger picks the months itself.
  expenses: Expense[];
  // Every sale order line with its typed cost (Marja). Empty for people
  // who may not see costs: then only invoices count as what we owe.
  costRows: MarginRow[];
  loading: boolean;
  onChanged: () => void;
};

type EntryMode = "invoice" | "payment";

const todayISO = () => new Date().toISOString().slice(0, 10);
const tashkentToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

// Moliya → «Ta'minotchilar hisobi», month by month (owner 2026-12-20; logic in
// lib/supplierLedger.ts).
export default function SuppliersPanel({ expenses, costRows, loading, onChanged }: Props) {
  const { can, isAdmin, isManagerAccount } = useAuth();
  const canEdit = can("finance", "edit");
  const canDelete = can("finance", "delete");
  const owner = isAdmin && !isManagerAccount;
  const [vendors, setVendors] = useState<ProductionCompany[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ mode: EntryMode; vendorId: string } | null>(null);
  const months = useMemo(() => ledgerMonths(tashkentToday()), []);
  const [month, setMonth] = useState(months[months.length - 1]);
  const [showAll, setShowAll] = useState(false);
  const [merge, setMerge] = useState<[string, string] | null>(null);

  const loadOwn = async () => {
    const [v, inv] = await Promise.all([
      listAll<ProductionCompany>("production_companies", { orderBy: ["name", "asc"] }),
      listAll<SupplierInvoice>("supplier_invoices", { orderBy: ["date", "desc"] }),
    ]);
    setVendors(v);
    setInvoices(inv);
  };

  useEffect(() => {
    void loadOwn();
  }, []);

  const entries = useMemo(() => ledgerEntries(costRows, invoices, expenses), [costRows, invoices, expenses]);
  const book = useMemo(() => monthLedger(entries, vendors, month), [entries, vendors, month]);
  const pairs = useMemo(() => similarVendors(vendors), [vendors]);
  const nameOf = (id: string) => vendors.find((v) => v.id === id)?.name || id;
  const idx = months.indexOf(month);
  const withCosts = costRows.length > 0;

  const removeInvoice = async (id: string) => {
    if (!confirm("Ushbu hisob-fakturani o'chirishni tasdiqlaysizmi?")) return;
    await deleteOne("supplier_invoices", id);
    await loadOwn();
  };

  const exportRows = () =>
    exportCsv(
      `taminotchilar-${month}`,
      ["Ta'minotchi", "Oy boshiga", "Tannarx (shu oy)", "To'landi", "Qarzimiz"],
      book.rows.map((r) => [r.name, Math.round(r.opening), Math.round(r.cost), Math.round(r.paid), Math.round(r.closing)]),
    );

  return (
    <div className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-ink-900">Ta'minotchilar hisobi</h2>
          <p className="text-xs text-ink-500">
            {withCosts ? "Tannarx — Marjadagi «Kimga»dan" : "Qarz — hisob-fakturalardan"} · To'lov — «{VENDOR_EXPENSE_CATEGORY}» xarajatlari
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-ink-100 p-1">
            <button className="rounded-lg p-1.5 text-ink-500 disabled:opacity-30" disabled={idx <= 0} onClick={() => setMonth(months[idx - 1])} aria-label="Oldingi oy">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="rounded-lg bg-surface px-3 py-1 text-sm font-semibold text-brand-700 dark:bg-ink-200 shadow-sm">{monthName(month)}</span>
            <button className="rounded-lg p-1.5 text-ink-500 disabled:opacity-30" disabled={idx >= months.length - 1} onClick={() => setMonth(months[idx + 1])} aria-label="Keyingi oy">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {canEdit && vendors.length > 0 && (
            <>
              <button className="btn-secondary" onClick={() => setEntry({ mode: "payment", vendorId: "" })}>
                <HandCoins className="h-4 w-4" /> To'lov
              </button>
              <button className="btn-primary" onClick={() => setEntry({ mode: "invoice", vendorId: "" })}>
                <FilePlus2 className="h-4 w-4" /> Hisob-faktura
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile value={formatMoneyShort(book.cost)} label={`Shu oy tannarx · ${book.rows.filter((r) => r.cost > 0).length} ta ta'minotchi`} />
        <Tile value={formatMoneyShort(book.paid)} label="Shu oy to'landi" tone="emerald" />
        <Tile value={formatMoneyShort(book.closing)} label="Qarzimiz (oy oxiriga)" tone={book.closing > 0 ? "rose" : undefined} />
        <Tile value={formatMoneyShort(book.opening)} label={book.ahead > 0 ? `Oy boshiga qoldiq · oldindan ${formatMoneyShort(book.ahead)}` : "Oy boshiga qoldiq"} />
      </div>

      <AsyncState
        loading={loading}
        empty={book.rows.length === 0 && !showAll}
        emptyLabel={`${monthName(month)} oyida ta'minotchilarga tannarx ham, to'lov ham yozilmagan`}
        emptyIcon={<Factory className="h-5 w-5" />}
      >
        <div className="overflow-x-auto rounded-xl border border-ink-100">
          <table className="w-full text-sm tabular-nums">
            <thead className="bg-ink-50/60">
              <tr>
                <th className="table-th">Ta'minotchi</th>
                <th className="table-th text-right">Oy boshiga</th>
                <th className="table-th text-right">{withCosts ? "Tannarx (shu oy)" : "Hisob-faktura"}</th>
                <th className="table-th text-right">To'landi</th>
                <th className="table-th text-right">Qarzimiz</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {[...book.rows, ...(showAll ? vendors.filter((v) => !v.is_internal && book.hidden.includes(v.name)).map((v) => ({ vendorId: v.id, name: v.name, opening: 0, cost: 0, costLines: 0, paid: 0, closing: 0, entries: [] })) : [])].map((r) => {
                const open = expanded === r.vendorId;
                return (
                  <Fragment key={r.vendorId}>
                    <tr className={`cursor-pointer ${open ? "bg-brand-50/40" : "hover:bg-ink-50/50"}`} onClick={() => setExpanded(open ? null : r.vendorId)}>
                      <td className="table-td font-medium text-ink-900">
                        <span className="inline-flex items-center gap-1.5">
                          {open ? <ChevronDown className="h-4 w-4 text-ink-400" /> : <ChevronRight className="h-4 w-4 text-ink-400" />}
                          {r.name}
                        </span>
                      </td>
                      <td className="table-td whitespace-nowrap text-right text-ink-500">{r.opening ? formatMoneyShort(r.opening) : "0"}</td>
                      <td className="table-td whitespace-nowrap text-right text-ink-800">
                        {r.cost ? formatMoneyShort(r.cost) : "—"}
                        {r.costLines > 0 && <div className="text-[11px] text-ink-400">{r.costLines} qator</div>}
                      </td>
                      <td className="table-td whitespace-nowrap text-right text-emerald-700">{r.paid ? formatMoneyShort(r.paid) : "—"}</td>
                      <td
                        className={`table-td whitespace-nowrap text-right font-semibold ${
                          r.closing > 0.5 ? "text-rose-600" : r.closing < -0.5 ? "text-emerald-700" : "text-ink-500"
                        }`}
                      >
                        {r.closing < -0.5 ? `Avans ${formatMoneyShort(-r.closing)}` : r.closing > 0.5 ? formatMoneyShort(r.closing) : "0"}
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={5} className="bg-ink-50/40 px-4 py-3">
                          {canEdit && (
                            <div className="mb-3 flex flex-wrap gap-2">
                              <button className="btn-secondary !py-1.5 text-xs" onClick={() => setEntry({ mode: "invoice", vendorId: r.vendorId })}>
                                <FilePlus2 className="h-3.5 w-3.5" /> Hisob-faktura
                              </button>
                              <button className="btn-secondary !py-1.5 text-xs" onClick={() => setEntry({ mode: "payment", vendorId: r.vendorId })}>
                                <HandCoins className="h-3.5 w-3.5" /> To'lov
                              </button>
                            </div>
                          )}
                          {r.entries.length === 0 ? (
                            <p className="text-xs text-ink-500">{monthName(month)} oyida yozuv yo'q</p>
                          ) : (
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-ink-500">
                                  <th className="py-1 pr-3 font-semibold">Sana</th>
                                  <th className="py-1 pr-3 font-semibold">Nima</th>
                                  <th className="py-1 pr-3 text-right font-semibold">Tannarx / faktura</th>
                                  <th className="py-1 pr-3 text-right font-semibold">To'lov</th>
                                  <th className="w-8" />
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-ink-100">
                                {r.entries.map((l) => (
                                  <tr key={`${l.kind}-${l.id}`}>
                                    <td className="py-1.5 pr-3 whitespace-nowrap text-ink-500">{formatDate(l.date)}</td>
                                    <td className="py-1.5 pr-3 text-ink-700">
                                      {l.kind === "cost" && l.orderId ? (
                                        <>
                                          <Link to={`/orders/${l.orderId}`} className="font-semibold text-brand-700 hover:underline">
                                            {l.orderNumber || "Buyurtma"}
                                          </Link>{" "}
                                          {l.label}
                                        </>
                                      ) : l.kind === "invoice" ? (
                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{l.label}</span>
                                      ) : (
                                        <span>💸 {l.label}</span>
                                      )}
                                    </td>
                                    <td className="py-1.5 pr-3 whitespace-nowrap text-right">{l.kind !== "payment" ? formatMoney(Math.round(l.amount)) : "—"}</td>
                                    <td className="py-1.5 pr-3 whitespace-nowrap text-right font-semibold text-emerald-700">{l.kind === "payment" ? formatMoney(Math.round(l.amount)) : "—"}</td>
                                    <td className="py-1.5 text-right">
                                      {l.kind === "invoice" && canDelete && (
                                        <button className="btn-ghost !p-1 text-rose-600 hover:bg-rose-50" onClick={() => removeInvoice(l.id)} aria-label="Hisob-fakturani o'chirish">
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <p className="mt-2 text-[11px] text-ink-400">
                            To'lovlar «Xarajatlar» bo'limidagi «{VENDOR_EXPENSE_CATEGORY}» yozuvlaridan olinadi — ularni o'sha yerda tahrirlang. Tannarxni Marja sahifasida «Kimga» ustunida o'zgartirasiz.
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </AsyncState>

      {owner && pairs.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> O'xshash nomlar — bitta odam bo'lsa, puli ikkiga bo'linadi:
            {pairs.map(([a, b]) => (
              <button key={a + b} className="rounded-md border border-amber-300 bg-surface px-2 py-0.5 font-semibold hover:bg-amber-100" onClick={() => setMerge([a, b])}>
                «{nameOf(a)}» + «{nameOf(b)}» → Birlashtirish
              </button>
            ))}
          </span>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-500">
        <span>
          {book.hidden.length > 0 && !showAll && (
            <>
              Bu oyda puli bo'lmagan {book.hidden.length} ta ta'minotchi yashirildi ·{" "}
              <button className="font-semibold text-brand-700 hover:underline" onClick={() => setShowAll(true)}>
                Hammasini ko'rsatish
              </button>
              {" · "}
            </>
          )}
          Hisob {monthName(LEDGER_FROM)}dan boshlanadi (undan oldingi tannarxlarda «Kimga» yozilmagan). Qarzimiz = oy boshiga + tannarx − to'lov.
        </span>
        {book.rows.length > 0 && (
          <button className="font-semibold text-brand-700 hover:underline" onClick={exportRows}>
            Excel (CSV)
          </button>
        )}
      </div>

      <SupplierEntryModal
        entry={entry}
        vendors={vendors.filter((v) => !v.is_internal)}
        onClose={() => setEntry(null)}
        onSaved={async (mode) => {
          setEntry(null);
          if (mode === "invoice") await loadOwn();
          else onChanged();
        }}
      />
      {merge && (
        <MergeModal
          pair={merge}
          nameOf={nameOf}
          onClose={() => setMerge(null)}
          onDone={async () => {
            setMerge(null);
            await loadOwn();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function Tile({ value, label, tone }: { value: string; label: string; tone?: "emerald" | "rose" }) {
  const color = tone === "emerald" ? "text-emerald-600" : tone === "rose" ? "text-rose-600" : "text-ink-900";
  return (
    <div className="rounded-xl border border-ink-100 px-4 py-3">
      <div className={`font-display text-xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-ink-500">{label}</div>
    </div>
  );
}

function MergeModal({ pair, nameOf, onClose, onDone }: { pair: [string, string]; nameOf: (id: string) => string; onClose: () => void; onDone: () => void }) {
  const [keep, setKeep] = useState(pair[0]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const drop = keep === pair[0] ? pair[1] : pair[0];
  const run = async () => {
    setBusy(true);
    setMsg("");
    try {
      const n = await mergeVendors(keep, nameOf(keep), drop);
      setMsg(`Ko'chirildi: ${n.costs} tannarx, ${n.payments} to'lov, ${n.invoices} faktura.`);
      window.setTimeout(onDone, 900);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Ta'minotchilarni birlashtirish"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Bekor qilish
          </button>
          <button className="btn-primary" onClick={run} disabled={busy}>
            {busy ? "Birlashtirilmoqda…" : "Birlashtirish"}
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-600">Qaysi nom qolsin? Ikkinchisining hamma tannarxi, to'lovi va fakturasi unga o'tadi, ikkinchi nom o'chiriladi.</p>
      <div className="grid gap-2">
        {pair.map((id) => (
          <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${keep === id ? "border-brand-500 bg-brand-50" : "border-ink-200"}`}>
            <input type="radio" checked={keep === id} onChange={() => setKeep(id)} /> {nameOf(id)}
          </label>
        ))}
      </div>
      {msg && <p className="mt-3 text-sm text-ink-700">{msg}</p>}
    </Modal>
  );
}

type ModalProps = {
  entry: { mode: EntryMode; vendorId: string } | null;
  vendors: ProductionCompany[];
  onClose: () => void;
  onSaved: (mode: EntryMode) => void;
};

function SupplierEntryModal({ entry, vendors, onClose, onSaved }: ModalProps) {
  const { user } = useAuth();
  const [vendorId, setVendorId] = useState("");
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [orderNumber, setOrderNumber] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setVendorId(entry?.vendorId || "");
    setAmount(0);
    setDate(todayISO());
    setOrderNumber("");
    setNote("");
    setError(null);
  }, [entry]);

  const isInvoice = entry?.mode === "invoice";

  const submit = async () => {
    if (!entry) return;
    const vendor = vendors.find((v) => v.id === vendorId);
    if (!vendor) return setError("Ta'minotchini tanlang");
    if (!amount || amount <= 0) return setError("Summa 0 dan katta bo'lishi kerak");
    setSaving(true);
    setError(null);
    try {
      if (isInvoice) {
        await insertOne<Omit<SupplierInvoice, "id" | "created_at">>("supplier_invoices", {
          vendor_id: vendor.id,
          vendor_name: vendor.name,
          amount,
          date,
          order_number: orderNumber.trim(),
          note: note.trim(),
          created_by: user?.email || "",
        });
      } else {
        // A payment is an ordinary vendor expense, so it also shows up in
        // Xarajatlar and in the period's Chiqim.
        await insertOne("expenses", {
          category: VENDOR_EXPENSE_CATEGORY,
          amount,
          date,
          note: note.trim(),
          vendor_id: vendor.id,
          vendor_name: vendor.name,
          created_by: user?.email || "",
        });
      }
      setSaving(false);
      onSaved(entry.mode);
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : "Xatolik");
    }
  };

  return (
    <Modal
      open={entry !== null}
      onClose={onClose}
      title={isInvoice ? "Ta'minotchi hisob-fakturasi" : "Ta'minotchiga to'lov"}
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
      {error && <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      <div className="grid grid-cols-1 gap-4">
        <p className="text-xs text-ink-500">
          {isInvoice
            ? "Ta'minotchi bajargan ish uchun bergan hisobi — shu summaga qarzimiz oshadi."
            : "Ta'minotchiga to'langan pul — qarzimiz shu summaga kamayadi va Xarajatlarga ham yoziladi."}
        </p>
        <div>
          <label className="label">Ta'minotchi *</label>
          <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">-- tanlang --</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Summa *</label>
          <NumInput hint
            className="input"
            value={amount}
            onValue={(n) => setAmount(n)}
          />
        </div>
        <div>
          <label className="label">Sana</label>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {isInvoice && (
          <div>
            <label className="label">Buyurtma raqami</label>
            <input
              className="input"
              placeholder="Masalan: VP-098"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
            />
          </div>
        )}
        <div>
          <label className="label">Izoh</label>
          <textarea className="input min-h-[70px]" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}
