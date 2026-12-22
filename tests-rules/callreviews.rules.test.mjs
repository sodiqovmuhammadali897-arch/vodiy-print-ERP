// Firestore rules test (2026-12-22): call_reviews — the owner reads all, a
// seller only their own calls' reviews and writes nothing. An account with
// role admin reads all through the catch-all rule (the page still shows a
// manager account only its own). Run like leads.rules.test.mjs.
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc, collection, query, where, getDocs } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "vp-rules-test", firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8089 } });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "staff/owner@x.uz"), { full_name: "Owner", role: "admin", permissions: {} });
  await setDoc(doc(db, "staff/nur@x.uz"), { full_name: "Nuriddin", role: "staff", report_manager_id: "m1", permissions: { leads: { view: true } } });
  await setDoc(doc(db, "staff/diy@x.uz"), { full_name: "Diyor", role: "admin", report_manager_id: "m2", permissions: {} });
  await setDoc(doc(db, "call_reviews/A"), { staff_email: "nur@x.uz" });
  await setDoc(doc(db, "call_reviews/B"), { staff_email: "diy@x.uz" });
});
const as = (e) => env.authenticatedContext(e.split("@")[0], { email: e }).firestore();
const nur = as("nur@x.uz"), diy = as("diy@x.uz"), owner = as("owner@x.uz"), out = as("stranger@x.uz");
const results = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); } };

await t("owner reads all", getDocs(collection(owner, "call_reviews")), true);
await t("manager lists own", getDocs(query(collection(nur, "call_reviews"), where("staff_email", "==", "nur@x.uz"))), true);
await t("manager CANNOT list all", getDocs(collection(nur, "call_reviews")), false);
await t("manager CANNOT read another's", getDoc(doc(nur, "call_reviews/B")), false);
await t("manager-admin reads own", getDoc(doc(diy, "call_reviews/B")), true);
await t("stranger reads nothing", getDoc(doc(out, "call_reviews/A")), false);
await t("seller CANNOT write", setDoc(doc(nur, "call_reviews/C"), { staff_email: "nur@x.uz" }), false);

for (const r of results) console.log(r.join(" · "));
console.log(results.every((r) => r[0] === "PASS") ? "ALL PASS" : "SOME FAILED");
await env.cleanup();
