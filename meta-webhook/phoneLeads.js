// «Is there a lead with this phone?» for the app (2026-12-14). A manager may
// read only their own and unclaimed leads (Firestore rules), so the new-lead
// duplicate warning and Mijozlar bazasi's «Qayta ishlash» ask the server.
// POST /webhooks/crm/phone-leads {phones: [...]} → {leads: {last9: row|null}}
// A row names the lead's number and mas'ul; its customer name and brand only
// when the caller may see the lead (owner/admin, their own, or unclaimed).

const digits9 = (p) => String(p || "").replace(/\D/g, "").slice(-9);
const isOpen = (l) => l.status !== "lost" && !l.converted_order_id;

// leads: [{id, phone, status, created_at, ...}] → Map last9 → the lead to show
// (an open one first, else the newest).
function indexByPhone(leads) {
  const m = new Map();
  for (const l of leads) {
    const d = digits9(l.phone);
    if (d.length !== 9) continue;
    const cur = m.get(d);
    const better = !cur || (isOpen(l) && !isOpen(cur)) || (isOpen(l) === isOpen(cur) && String(l.created_at || "") > String(cur.created_at || ""));
    if (better) m.set(d, l);
  }
  return m;
}

function rowFor(l, who) {
  if (!l) return null;
  const owner = String(l.assigned_to_email || "").toLowerCase();
  const mayRead = who.role === "admin" || !owner || owner === who.email;
  return {
    id: l.id,
    lead_number: l.lead_number || "",
    status: l.status || "new",
    open: isOpen(l),
    converted_order_id: l.converted_order_id || null,
    assigned_to_email: owner,
    assigned_to_name: l.assigned_to_name || "",
    ...(mayRead ? { full_name: l.full_name || "", brand: l.brand || "" } : {}),
  };
}

function create(db, { ttlMs = 30e3 } = {}) {
  let cache = null;
  let at = 0;
  const index = async () => {
    if (cache && Date.now() - at < ttlMs) return cache;
    const snap = await db.collection("leads").get();
    cache = indexByPhone(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    at = Date.now();
    return cache;
  };
  const register = (app) => {
    const { staffFromRequest } = require("./auth");
    app.post("/webhooks/crm/phone-leads", async (req, res) => {
      const who = await staffFromRequest(db, req);
      const perms = (who && who.staff && who.staff.permissions) || {};
      if (!who || !(who.role === "admin" || (perms.leads && perms.leads.view))) return res.status(403).json({ error: "Ruxsat yo'q" });
      const phones = (Array.isArray(req.body && req.body.phones) ? req.body.phones : []).slice(0, 200);
      try {
        const idx = await index();
        const leads = {};
        for (const p of phones) {
          const d = digits9(p);
          if (d.length === 9) leads[d] = rowFor(idx.get(d), who);
        }
        res.json({ leads });
      } catch (err) {
        res.status(500).json({ error: String(err.message || err) });
      }
    });
  };
  return { register, drop: () => (cache = null) };
}

module.exports = { create, indexByPhone, rowFor, digits9 };
