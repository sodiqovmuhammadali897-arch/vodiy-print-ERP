// Firestore rules test (2026-12-18): a seller's own SMS templates
// (sms_templates) — only the owner reads and changes them; admins may read
// and delete. Run like leads.rules.test.mjs (Firestore emulator on 8089).
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "vp-rules-test", firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8089 } });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "staff/owner@x.uz"), { full_name: "Owner", role: "admin", permissions: {} });
  await setDoc(doc(db, "staff/nur@x.uz"), { full_name: "Nuriddin", role: "staff", permissions: { leads: { view: true, edit: true } } });
  await setDoc(doc(db, "staff/diy@x.uz"), { full_name: "Diyor", role: "staff", permissions: { leads: { view: true, edit: true } } });
  await setDoc(doc(db, "sms_templates/T1"), { owner_email: "nur@x.uz", label: "To'lov", text: "Rahmat, {Ism}!" });
});
const as = (e) => env.authenticatedContext(e.split("@")[0], { email: e }).firestore();
const nur = as("nur@x.uz"), diy = as("diy@x.uz"), owner = as("owner@x.uz"), out = as("stranger@x.uz");
const results = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); } };

await t("owner of template reads it", getDoc(doc(nur, "sms_templates/T1")), true);
await t("own list query", getDocs(query(collection(nur, "sms_templates"), where("owner_email", "==", "nur@x.uz"))), true);
await t("another seller CANNOT read it", getDoc(doc(diy, "sms_templates/T1")), false);
await t("another seller CANNOT list all", getDocs(collection(diy, "sms_templates")), false);
await t("seller creates own", setDoc(doc(diy, "sms_templates/T2"), { owner_email: "diy@x.uz", label: "Salom", text: "Salom!" }), true);
await t("seller CANNOT create for another", setDoc(doc(diy, "sms_templates/T3"), { owner_email: "nur@x.uz", label: "x", text: "x" }), false);
await t("too long text refused", setDoc(doc(diy, "sms_templates/T4"), { owner_email: "diy@x.uz", label: "x", text: "a".repeat(700) }), false);
await t("owner edits own", updateDoc(doc(nur, "sms_templates/T1"), { owner_email: "nur@x.uz", label: "To'lov 2", text: "Rahmat!" }), true);
await t("another seller CANNOT edit", updateDoc(doc(diy, "sms_templates/T1"), { owner_email: "diy@x.uz", label: "x", text: "x" }), false);
await t("admin reads any", getDoc(doc(owner, "sms_templates/T1")), true);
await t("stranger CANNOT create", setDoc(doc(out, "sms_templates/T5"), { owner_email: "stranger@x.uz", label: "x", text: "x" }), false);
await t("another seller CANNOT delete", deleteDoc(doc(diy, "sms_templates/T1")), false);
await t("owner deletes own", deleteDoc(doc(nur, "sms_templates/T1")), true);

for (const r of results) console.log(r.join(" · "));
console.log(results.every((r) => r[0] === "PASS") ? "ALL PASS" : "SOME FAILED");
await env.cleanup();
