import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromCache,
  getDocsFromCache,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  onSnapshot,
  QueryConstraint,
  DocumentData,
  QueryDocumentSnapshot,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from "firebase/firestore";
import { db } from "./firebase";

type WithId<T> = T & { id: string };

// ── Without internet ─────────────────────────────────────────────────
// Data read once stays on the device (see firebase.ts). Reads below ask
// the server first; with no connection — or a server that hasn't answered
// in SERVER_WAIT_MS — they answer from the device's copy instead of
// waiting. A refused read (no access) is never covered up by the copy.
const SERVER_WAIT_MS = 5000;
const isOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;
const unreachable = (err: unknown): boolean => {
  const code = (err as { code?: string } | null)?.code;
  return code === "unavailable" || code === "deadline-exceeded";
};

const serverOrDevice = async <S>(server: () => Promise<S>, device: () => Promise<S>): Promise<S> => {
  if (isOffline()) return device().catch(() => server());
  const asked = server();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((res) => {
    timer = setTimeout(() => res(null), SERVER_WAIT_MS);
  });
  try {
    const first = await Promise.race([asked, slow]);
    if (first !== null) return first;
  } catch (err) {
    if (!unreachable(err)) throw err;
  } finally {
    clearTimeout(timer);
  }
  return device().catch(() => asked);
};

const readDocs = <T>(q: Query<T>): Promise<QuerySnapshot<T>> => serverOrDevice(() => getDocs(q), () => getDocsFromCache(q));
const readDoc = <T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> => serverOrDevice(() => getDoc(ref), () => getDocFromCache(ref));

const mapDoc = <T>(snap: QueryDocumentSnapshot<DocumentData>): WithId<T> =>
  ({ id: snap.id, ...(snap.data() as T) }) as WithId<T>;

export type OrderSpec = [string, "asc" | "desc"];

export type ListOptions = {
  orderBy?: OrderSpec | OrderSpec[];
};

const buildOrder = (spec?: OrderSpec | OrderSpec[]): QueryConstraint[] => {
  if (!spec) return [];
  const arr = Array.isArray(spec[0]) ? (spec as OrderSpec[]) : [spec as OrderSpec];
  return arr.map(([f, d]) => orderBy(f, d));
};

// The big shared collections are read whole by nearly every page. Instead
// of downloading all of them again on each page, one live listener per
// collection is kept for the session: the first page pays for the download,
// later pages get the rows at once, and only changed documents come over
// the wire after that. Own writes show up immediately (latency compensation).
const SHARED = new Set([
  "orders",
  "order_products",
  "order_payments",
  "order_costs",
  "customers",
  "products",
  "product_costs",
  "expenses",
  "order_files",
]);

// How long a page waits for the server before using the rows kept on the
// device (weak mobile internet).
const FRESH_WAIT_MS = 4000;

type Hub = {
  rows: WithId<DocumentData>[] | null;
  // rows came from the server (not only from the device's copy)
  fresh: boolean;
  ready: Promise<WithId<DocumentData>[]>;
  // the first rows of any kind (the device's copy when there's no internet)
  first: Promise<WithId<DocumentData>[]>;
  subscribers: Set<(rows: WithId<DocumentData>[]) => void>;
  stop: () => void;
};
const hubs = new Map<string, Hub>();

const openHub = (name: string): Hub => {
  const existing = hubs.get(name);
  if (existing) return existing;
  let resolve!: (rows: WithId<DocumentData>[]) => void;
  let reject!: (err: unknown) => void;
  const ready = new Promise<WithId<DocumentData>[]>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  ready.catch(() => undefined);
  let gotFirst!: (rows: WithId<DocumentData>[]) => void;
  const first = new Promise<WithId<DocumentData>[]>((res) => {
    gotFirst = res;
  });
  const hub: Hub = { rows: null, fresh: false, ready, first, subscribers: new Set(), stop: () => undefined };
  hubs.set(name, hub);
  // The device's copy arrives first and is shown at once; the server's
  // answer follows. Metadata-only events (cache → server with nothing
  // changed, own writes confirmed) just mark the rows fresh.
  hub.stop = onSnapshot(
    collection(db, name),
    { includeMetadataChanges: true },
    (snap) => {
      const changed = hub.rows === null || snap.docChanges().length > 0;
      if (changed) hub.rows = snap.docs.map((d) => mapDoc<DocumentData>(d));
      gotFirst(hub.rows!);
      if (!snap.metadata.fromCache && !hub.fresh) {
        hub.fresh = true;
        resolve(hub.rows!);
      }
      if (changed) hub.subscribers.forEach((fn) => fn(hub.rows!));
    },
    (err) => {
      // No access (or signed out): forget the listener so the next call
      // asks again instead of serving nothing forever.
      console.error(`Firestore ${name}:`, err);
      if (hubs.get(name) === hub) hubs.delete(name);
      reject(err);
    },
  );
  return hub;
};

// Opens the listeners ahead of time (right after sign-in), so the first
// page that needs the data finds it already loaded.
export const warmCollections = (names: string[]): void => {
  for (const n of names) if (SHARED.has(n)) openHub(n);
};

// Rows of a shared collection already loaded from the server, or null.
const loadedRows = (name: string): WithId<DocumentData>[] | null => {
  const hub = SHARED.has(name) ? hubs.get(name) : undefined;
  return hub && hub.fresh ? hub.rows : null;
};

// The server's rows; on a slow connection, after FRESH_WAIT_MS, the
// device's copy (and live updates replace it as they come).
const hubRows = async (hub: Hub): Promise<WithId<DocumentData>[]> => {
  if (hub.fresh && hub.rows) return hub.rows;
  if (isOffline()) return hub.rows ?? Promise.race([hub.first, hub.ready]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<WithId<DocumentData>[] | null>((res) => {
    timer = setTimeout(() => res(hub.rows), FRESH_WAIT_MS);
  });
  const rows = await Promise.race([hub.ready, slow]);
  clearTimeout(timer);
  return rows ?? hub.ready;
};

// Called when the signed-in user changes — another user may see other data.
export const resetCollectionCache = (): void => {
  hubs.forEach((h) => h.stop());
  hubs.clear();
};

// Firestore's order: by type first, then by value; a query ordered by a
// field leaves out documents that do not have it.
const typeRank = (v: unknown): number =>
  v === null ? 0 : typeof v === "boolean" ? 1 : typeof v === "number" ? 2 : typeof v === "string" ? 4 : typeof (v as { toMillis?: unknown }).toMillis === "function" ? 3 : 5;
const compareValues = (a: unknown, b: unknown): number => {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 3) return (a as { toMillis: () => number }).toMillis() - (b as { toMillis: () => number }).toMillis();
  if (ra === 5) return 0;
  return a! < b! ? -1 : a! > b! ? 1 : 0;
};
const arrange = <T>(rows: WithId<DocumentData>[], spec?: OrderSpec | OrderSpec[]): WithId<T>[] => {
  if (!spec) return rows.slice() as WithId<T>[];
  const arr = Array.isArray(spec[0]) ? (spec as OrderSpec[]) : [spec as OrderSpec];
  return rows
    .filter((r) => arr.every(([f]) => r[f] !== undefined))
    .sort((a, b) => {
      for (const [f, dir] of arr) {
        const c = compareValues(a[f], b[f]);
        if (c) return dir === "desc" ? -c : c;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }) as WithId<T>[];
};

export const listAll = async <T>(
  name: string,
  options?: ListOptions,
): Promise<WithId<T>[]> => {
  if (SHARED.has(name)) {
    return arrange<T>(await hubRows(openHub(name)), options?.orderBy);
  }
  const constraints = buildOrder(options?.orderBy);
  const q = constraints.length
    ? query(collection(db, name), ...constraints)
    : collection(db, name);
  const snap = await readDocs(q);
  return snap.docs.map((d) => mapDoc<T>(d));
};

export const listWhere = async <T>(
  name: string,
  field: string,
  value: unknown,
  options?: ListOptions,
): Promise<WithId<T>[]> => {
  // Already in memory: no round trip (plain values compare like "==").
  const rows = loadedRows(name);
  if (rows && (value === null || typeof value !== "object")) return arrange<T>(rows.filter((r) => r[field] === value), options?.orderBy);
  const constraints: QueryConstraint[] = [where(field, "==", value), ...buildOrder(options?.orderBy)];
  const snap = await readDocs(query(collection(db, name), ...constraints));
  return snap.docs.map((d) => mapDoc<T>(d));
};

export type Unsubscribe = () => void;

// Documents whose `field` lies between `from` and `to`, both included —
// e.g. attendance by dateCode for a period.
export const listRange = async <T>(name: string, field: string, from: string, to: string): Promise<WithId<T>[]> => {
  const snap = await readDocs(query(collection(db, name), where(field, ">=", from), where(field, "<=", to)));
  return snap.docs.map((d) => mapDoc<T>(d));
};

export const subscribeAll = <T>(
  name: string,
  onData: (rows: WithId<T>[]) => void,
  options?: ListOptions,
): Unsubscribe => {
  if (SHARED.has(name)) {
    const hub = openHub(name);
    const fn = (rows: WithId<DocumentData>[]) => onData(arrange<T>(rows, options?.orderBy));
    hub.subscribers.add(fn);
    if (hub.rows) fn(hub.rows);
    return () => {
      hub.subscribers.delete(fn);
    };
  }
  const constraints = buildOrder(options?.orderBy);
  const q = constraints.length
    ? query(collection(db, name), ...constraints)
    : collection(db, name);
  return onSnapshot(q, (snap) => {
    onData(snap.docs.map((d) => mapDoc<T>(d)));
  });
};

export const subscribeWhere = <T>(
  name: string,
  field: string,
  value: unknown,
  onData: (rows: WithId<T>[]) => void,
  options?: ListOptions,
  onError?: (err: Error) => void,
): Unsubscribe => {
  const constraints: QueryConstraint[] = [where(field, "==", value), ...buildOrder(options?.orderBy)];
  const q = query(collection(db, name), ...constraints);
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapDoc<T>(d)));
    },
    onError,
  );
};

// Live rows whose `field` is ≥ `from` (e.g. ads_days since a day).
export const subscribeSince = <T>(name: string, field: string, from: string, onData: (rows: WithId<T>[]) => void): Unsubscribe =>
  onSnapshot(query(collection(db, name), where(field, ">=", from)), (snap) => onData(snap.docs.map((d) => mapDoc<T>(d))));

// Only documents added after the listener is ready: the first answer from
// the server (and any answer from the local cache) is taken as «already
// there». Used where something must pop up once (Celebration).
// includeMetadataChanges: with the persistent cache the first answer comes
// from the cache, and when the server has nothing new the «now from the
// server» answer is metadata only — without this flag it never arrives, and
// the next real order was swallowed as the first answer (2026-11-30).
export const subscribeNewSince = <T>(name: string, field: string, from: string, onNew: (rows: WithId<T>[]) => void): Unsubscribe => {
  let ready = false;
  return onSnapshot(query(collection(db, name), where(field, ">=", from)), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.fromCache) return;
    if (!ready) {
      ready = true;
      return;
    }
    const added = snap.docChanges().filter((c) => c.type === "added").map((c) => mapDoc<T>(c.doc));
    if (added.length) onNew(added);
  });
};

export const subscribeOne = <T>(
  name: string,
  id: string,
  onData: (row: WithId<T> | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe =>
  onSnapshot(
    doc(db, name, id),
    (snap) => {
      onData(snap.exists() ? ({ id: snap.id, ...(snap.data() as T) } as WithId<T>) : null);
    },
    (err) => onError?.(err),
  );

export const getOne = async <T>(
  name: string,
  id: string,
): Promise<WithId<T> | null> => {
  const rows = loadedRows(name);
  if (rows) return (rows.find((r) => r.id === id) as WithId<T> | undefined) ?? null;
  const snap = await readDoc(doc(db, name, id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as T) } as WithId<T>) : null;
};

const stamp = (data: Record<string, unknown>) => {
  const out = { ...data };
  if (!("created_at" in out)) out.created_at = new Date().toISOString();
  return out;
};

export const insertOne = async <T extends Record<string, unknown>>(
  name: string,
  data: T,
): Promise<WithId<T>> => {
  const payload = stamp(data);
  const ref = await addDoc(collection(db, name), payload);
  return { id: ref.id, ...(payload as T) } as WithId<T>;
};

export const upsertOne = async <T extends Record<string, unknown>>(
  name: string,
  id: string,
  data: T,
): Promise<WithId<T>> => {
  const payload = stamp(data);
  await setDoc(doc(db, name, id), payload, { merge: true });
  return { id, ...(payload as T) } as WithId<T>;
};

// Firestore refuses a write holding `undefined` («Unsupported field value:
// undefined»): a form field the record never had (e.g. a Meta form lead
// with no «Mijoz turi») made the whole save fail (2026-12-03, the owner:
// «mas'ulni Nuriddinga o'tkazsam nega anu yozuv chiqyapti»). Such fields
// are left out — the record keeps whatever it had.
export const dropUndefined = <T extends Record<string, unknown>>(data: T): T =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as T;

export const updateOne = async (
  name: string,
  id: string,
  data: Record<string, unknown>,
): Promise<void> => {
  await updateDoc(doc(db, name, id), dropUndefined(data));
};

export const deleteOne = async (name: string, id: string): Promise<void> => {
  await deleteDoc(doc(db, name, id));
};

export const deleteWhere = async (
  name: string,
  field: string,
  value: unknown,
): Promise<void> => {
  const snap = await getDocs(query(collection(db, name), where(field, "==", value)));
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
};

export const insertMany = async <T extends Record<string, unknown>>(
  name: string,
  rows: T[],
): Promise<void> => {
  if (rows.length === 0) return;
  const batch = writeBatch(db);
  for (const row of rows) {
    const ref = doc(collection(db, name));
    batch.set(ref, stamp(row));
  }
  await batch.commit();
};

export const updateWhere = async (
  name: string,
  field: string,
  value: unknown,
  patch: Record<string, unknown>,
): Promise<void> => {
  const snap = await getDocs(query(collection(db, name), where(field, "==", value)));
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.update(d.ref, patch));
  await batch.commit();
};

export const countWhere = async (
  name: string,
  field: string,
  value: unknown,
): Promise<number> => {
  const snap = await readDocs(query(collection(db, name), where(field, "==", value)));
  return snap.size;
};
