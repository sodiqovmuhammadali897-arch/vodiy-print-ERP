// AI ROP by hand: reviews N recorded ERP calls (default 10) and sends the
// summary to the admins on Telegram (the daily run is ../callRop.js). Run on
// the server by
// .github/workflows/call-review.yml with the server's .env loaded:
//   node checks/callReviewRun.js 10
// Prints counts and scores only — no names, phones or call text — since
// its output goes to GitHub Actions logs. See ../callReview.js.
const path = require("path");
const fs = require("fs");

const base = path.resolve(__dirname, "..");
// The server's settings, read as plain KEY=VALUE lines (not through a shell).
try {
  for (const line of fs.readFileSync(path.join(base, ".env"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, "$1");
  }
} catch {
  // no .env: rely on the environment
}
const rop = require(path.join(base, "callRop"));
const R = require(path.join(base, "callReview"));
const N = Math.max(1, Math.min(30, Number(process.argv[2]) || 10));
const DAYS = 7;

async function main() {
  if (!process.env.GEMINI_API_KEY || !process.env.ANTHROPIC_API_KEY) throw new Error("GEMINI_API_KEY yoki ANTHROPIC_API_KEY yo'q");
  const admin = require(path.join(base, "node_modules/firebase-admin"));
  admin.initializeApp({ credential: admin.credential.cert(require(path.join(base, "service-account.json"))) });
  const db = admin.firestore();
  const { telegram } = require(path.join(base, "telegram"));
  const agent = rop.create(db, { telegram });
  const now = Date.now();
  const { calls, reviews } = await agent.load(now, DAYS);
  const picked = R.pickCalls({ calls, reviewed: new Set(reviews.map((r) => r.id)), n: N, now, days: DAYS });
  console.log(`ERP calls in ${DAYS} days (answered, no contacts): ${calls.length}, with recording ${R.MIN_SEC}+ s: ${calls.filter((c) => c.record && c.duration >= R.MIN_SEC).length}, picked: ${picked.length} (with manager: ${picked.filter((c) => c.manager).length})`);

  const results = [];
  let failed = 0;
  for (const c of picked) {
    try {
      results.push(await agent.reviewOne(c));
    } catch (err) {
      failed++;
      console.log(`failed: ${String(err.message || err).slice(0, 160)}`);
    }
  }
  console.log(`done: ${results.length}, failed: ${failed}`);
  // Nothing reviewed (a key or service problem): the log says why, the
  // admins get no empty report.
  if (!results.length) return console.log("nothing reviewed — no report sent");
  const after = await agent.load(Date.now(), DAYS);
  // Older calls are said to be older (Tashkent day).
  const day = (v) => new Date((Date.parse(v) || 0) + 5 * 3600e3).toISOString().slice(0, 10);
  const fromToday = results.filter((r) => day(r.at) === day(new Date(now).toISOString())).length;
  const sent = await agent.tell(R.summaryText({ reviews: results, all: after.reviews, failed, fromToday, now }));
  console.log(`report sent to ${sent} admin chat(s)`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(String(e.message || e).slice(0, 300));
    process.exit(1);
  });
