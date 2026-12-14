// Firestore rules test for the leads lock (2026-12-14). Not part of vitest:
// needs the Firestore emulator (Java). Run from a folder with firebase-tools,
// @firebase/rules-unit-testing and firebase installed, and a firebase.json
// pointing the emulator at port 8089:
//   npx firebase emulators:exec --only firestore --project vp-rules-test \
//     "node leads.rules.test.mjs /path/to/firestore.rules"
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, runTransaction } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "vp-rules-test", firestore: { rules: readFileSync(process.argv[2] || "stage2.rules", "utf8"), host: "127.0.0.1", port: 8089 } });
const leadsPerm = { leads: { view: true, edit: true } };
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "staff/owner@x.uz"), { full_name: "Owner", role: "admin", permissions: {} });
  await setDoc(doc(db, "staff/nur@x.uz"), { full_name: "Nuriddin", role: "staff", permissions: leadsPerm, report_manager_id: "c" });
  await setDoc(doc(db, "staff/diy@x.uz"), { full_name: "Muhammaddiyor", role: "staff", permissions: leadsPerm, report_manager_id: "b" });
  await setDoc(doc(db, "staff/prod@x.uz"), { full_name: "Dilmurod", role: "staff", permissions: { production: { view: true, edit: true } } });
  await setDoc(doc(db, "leads/L1"), { lead_number: "LID-1", assigned_to_email: "nur@x.uz", phone: "901" });
  await setDoc(doc(db, "leads/L2"), { lead_number: "LID-2", assigned_to_email: "diy@x.uz", phone: "902" });
  await setDoc(doc(db, "leads/L3"), { lead_number: "LID-3", assigned_to_email: "", phone: "903", status: "new" });
  await setDoc(doc(db, "lead_activities/A1"), { lead_id: "L1", text: "nur note" });
  await setDoc(doc(db, "lead_activities/A2"), { lead_id: "L2", text: "diy note" });
  await setDoc(doc(db, "lead_activities/A3"), { lead_id: "L3", text: "free note" });
  await setDoc(doc(db, "counters/leads"), { n: 10 });
});
const as = (e) => env.authenticatedContext(e.split("@")[0], { email: e }).firestore();
const nur = as("nur@x.uz"), owner = as("owner@x.uz"), prod = as("prod@x.uz");
const results = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); } };

await t("manager reads own lead", getDoc(doc(nur, "leads/L1")), true);
await t("manager reads unclaimed lead", getDoc(doc(nur, "leads/L3")), true);
await t("manager CANNOT read another's lead", getDoc(doc(nur, "leads/L2")), false);
await t("manager query own leads", getDocs(query(collection(nur, "leads"), where("assigned_to_email", "==", "nur@x.uz"))), true);
await t("manager query unclaimed leads", getDocs(query(collection(nur, "leads"), where("assigned_to_email", "==", ""))), true);
await t("manager CANNOT list all leads", getDocs(collection(nur, "leads")), false);
await t("manager CANNOT query another's leads", getDocs(query(collection(nur, "leads"), where("assigned_to_email", "==", "diy@x.uz"))), false);
await t("owner lists all leads", getDocs(collection(owner, "leads")), true);
await t("production CANNOT read leads", getDoc(doc(prod, "leads/L3")), false);
await t("manager reads own lead timeline (query)", getDocs(query(collection(nur, "lead_activities"), where("lead_id", "==", "L1"))), true);
await t("manager reads unclaimed lead timeline", getDocs(query(collection(nur, "lead_activities"), where("lead_id", "==", "L3"))), true);
await t("manager CANNOT read another's timeline", getDocs(query(collection(nur, "lead_activities"), where("lead_id", "==", "L2"))), false);
await t("manager CANNOT read one note of another's lead", getDoc(doc(nur, "lead_activities/A2")), false);
await t("manager CANNOT list all timelines", getDocs(collection(nur, "lead_activities")), false);
await t("owner reads any timeline", getDocs(query(collection(owner, "lead_activities"), where("lead_id", "==", "L2"))), true);
await t("manager takes the next LID", runTransaction(nur, async (tx) => { const r = doc(nur, "counters/leads"); const s = await tx.get(r); tx.set(r, { n: s.data().n + 1, updated_at: "x" }); }), true);
await t("manager CANNOT move LID back", setDoc(doc(nur, "counters/leads"), { n: 5, updated_at: "x" }), false);
await t("production CANNOT touch LID", setDoc(doc(prod, "counters/leads"), { n: 99, updated_at: "x" }), false);
await t("manager claims an unclaimed lead", updateDoc(doc(nur, "leads/L3"), { assigned_to_email: "nur@x.uz" }), true);
await t("manager CANNOT edit another's lead", updateDoc(doc(nur, "leads/L2"), { note: "x" }), false);

for (const r of results) console.log(r.join(" · "));
console.log(results.every((r) => r[0] === "PASS") ? "ALL PASS" : "SOME FAILED");
await env.cleanup();
