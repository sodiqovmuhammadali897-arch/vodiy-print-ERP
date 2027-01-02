const { chromium } = require("/opt/node22/lib/node_modules/playwright");
const FPS = 24, DUR = Number(process.env.DUR || 20);
(async () => {
  const [part, of, only] = [Number(process.argv[2] || 0), Number(process.argv[3] || 1), process.argv[4]];
  const b = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  p.on("pageerror", (e) => console.log("ERR", e.message));
  await p.goto("file://" + __dirname + "/" + (process.env.PAGE || "video.html"));
  await p.evaluate(() => document.fonts.load("900 40px I"));
  if (only) { for (const t of only.split(",")) { await p.evaluate((x) => window.setT(x), Number(t)); await p.screenshot({ path: `${__dirname}/t${t}.jpg`, type: "jpeg", quality: 85 }); } }
  else for (let n = part; n < Math.round(FPS * DUR); n += of) {
    await p.evaluate((x) => window.setT(x), n / FPS);
    await p.screenshot({ path: `${__dirname}/out/${String(n).padStart(4, "0")}.jpg`, type: "jpeg", quality: 94 });
  }
  await b.close();
})();
