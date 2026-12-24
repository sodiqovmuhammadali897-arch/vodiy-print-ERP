// Firestore rules test (2026-12-24): reorder_lists — the owner reads «all», a
// seller only their own list; nobody but the server writes. A role-admin
// account reads all through the catch-all rule. Run like leads.rules.test.mjs.
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "vp-rules-test", firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8089 } });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "staff/owner@x.uz"), { full_name: "Owner", role: "admin", permissions: {} });
  await setDoc(doc(db, "staff/nur@x.uz"), { full_name: "Nuriddin", role: "staff", report_manager_id: "m1", permissions: { leads: { view: true } } });
  await setDoc(doc(db, "reorder_lists/all"), { rows: [] });
  await setDoc(doc(db, "reorder_lists/nur@x.uz"), { rows: [] });
  await setDoc(doc(db, "reorder_lists/diy@x.uz"), { rows: [] });
});
const as = (e) => env.authenticatedContext(e.split("@")[0], { email: e }).firestore();
const nur = as("nur@x.uz"), owner = as("owner@x.uz"), out = as("stranger@x.uz");
const results = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); } };

await t("owner reads all", getDoc(doc(owner, "reorder_lists/all")), true);
await t("seller reads own", getDoc(doc(nur, "reorder_lists/nur@x.uz")), true);
await t("seller CANNOT read all", getDoc(doc(nur, "reorder_lists/all")), false);
await t("seller CANNOT read another's", getDoc(doc(nur, "reorder_lists/diy@x.uz")), false);
await t("stranger reads nothing", getDoc(doc(out, "reorder_lists/all")), false);
await t("seller CANNOT write", setDoc(doc(nur, "reorder_lists/nur@x.uz"), { rows: [1] }), false);

for (const r of results) console.log(r.join(" · "));
console.log(results.every((r) => r[0] === "PASS") ? "ALL PASS" : "SOME FAILED");
await env.cleanup();
