import { useEffect, useState } from "react";
import { subscribeOne, upsertOne } from "./firestoreDb";

// «Admin buyurtmalari hammaga ko'rinsin» (owner, 2026-12-15: «admin zakazi
// umumiyga ko'rishni yoqish o'chirish tugmasi»; chose «admin o'zi olgani» and
// Sozlamalar → Bildirishnomalar). crm_settings/main.admin_orders_public —
// missing = on (as before). Off: the owner's own sales (celebrations rows with
// admin_own, lib/celebrate.ts hiddenFromTeam) give the team no toast and no
// line in the top bar's bell; the owner still sees them. An order the owner
// types for a seller is that seller's and stays visible.
export function useAdminOrdersPublic(): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => subscribeOne<{ admin_orders_public?: boolean }>("crm_settings", "main", (d) => setOn(!(d && d.admin_orders_public === false))), []);
  return on;
}

export async function setAdminOrdersPublic(v: boolean, by: string): Promise<void> {
  await upsertOne("crm_settings", "main", { admin_orders_public: v, admin_orders_by: by, admin_orders_at: new Date().toISOString() });
}
