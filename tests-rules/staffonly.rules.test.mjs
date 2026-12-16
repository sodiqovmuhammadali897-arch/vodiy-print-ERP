// Firestore rules test (2026-12-16): own-email docs (push, lesson progress,
// activity) are for staff only — a signed-in account with no staff record
// gets nothing. Run like leads.rules.test.mjs (Firestore emulator on 8089).
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "vp-rules-test", firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8089 } });
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "staff/nur@x.uz"), { full_name: "Nuriddin", role: "staff", permissions: {} });
  await setDoc(doc(db, "push_meta/public"), { key: "pub" });
});
const as = (e) => env.authenticatedContext(e.split("@")[0], { email: e }).firestore();
const nur = as("nur@x.uz"), out = as("stranger@x.uz");
const results = [];
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message]); } };

await t("staff writes own lesson progress", setDoc(doc(nur, "lesson_progress/nur@x.uz"), { a: 1 }), true);
await t("staff reads own lesson progress", getDoc(doc(nur, "lesson_progress/nur@x.uz")), true);
await t("stranger CANNOT write lesson progress", setDoc(doc(out, "lesson_progress/stranger@x.uz"), { a: 1 }), false);
await t("staff saves push sub", setDoc(doc(nur, "push_subs/s1"), { email: "nur@x.uz" }), true);
await t("stranger CANNOT save push sub", setDoc(doc(out, "push_subs/s2"), { email: "stranger@x.uz" }), false);
await t("staff push prefs", setDoc(doc(nur, "push_prefs/nur@x.uz"), { on: true }), true);
await t("stranger CANNOT push prefs", setDoc(doc(out, "push_prefs/stranger@x.uz"), { on: true }), false);
await t("stranger CANNOT push test", setDoc(doc(out, "push_tests/stranger@x.uz"), { at: 1 }), false);
await t("staff reads public push key", getDoc(doc(nur, "push_meta/public")), true);
await t("stranger CANNOT read public push key", getDoc(doc(out, "push_meta/public")), false);
await t("staff writes own activity", setDoc(doc(nur, "activity_daily/d_nur"), { email: "nur@x.uz" }), true);
await t("stranger CANNOT write activity", setDoc(doc(out, "activity_daily/d_out"), { email: "stranger@x.uz" }), false);
await t("stranger CANNOT read staff", getDoc(doc(out, "staff/nur@x.uz")), false);

for (const r of results) console.log(r.join(" · "));
console.log(results.every((r) => r[0] === "PASS") ? "ALL PASS" : "SOME FAILED");
await env.cleanup();
