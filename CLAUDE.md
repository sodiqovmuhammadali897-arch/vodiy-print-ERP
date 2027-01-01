# Vodiy Print ERP — project memory

Vodiy Print is a print and branding shop in Fergana (polygraphy, typography,
textile, gift boxes, souvenirs). This repo is its ERP (printvodiy.uz), the
Node server with the Telegram bots and the amoCRM sync, and the deploy.
The user is the owner. They write in Uzbek (often in capitals, voice-typed).

## How to work with the owner

- **Always answer in Uzbek**, plainly, with no jargon. Write short reports:
  what changed, what was verified, what they must do.
- **Before a bigger feature, show it first.** Explain the plan, or make a
  mockup (HTML → PNG with Playwright, sent with SendUserFile). When they ask
  for a presentation, make a PDF deck in the brand style (skill `vp-deck`).
  Build only after they say «ha» / «boshla».
- Say plainly what was verified against real data and what is a mockup or
  sample numbers.
- Their priorities: sales control first; «kam AI bilan ko'proq natija»
  (simple tools that work, not AI for its own sake).
- **Standing request:** keep a list of what changed. At the end, make one
  presentation for the managers that covers all of it.

## Security rules (never break these)

- Never ask for, accept or print API keys, passwords or card details in
  chat. Secrets live only in GitHub Secrets and Variables.
- Customer personal data (names, phones, notes) must never reach GitHub
  Actions logs. Checks print aggregates only, or hashes.
- **Writing to the database needs the owner's approval first.** Read-only
  checks are fine.
- Personal-data imports go through the app's Excel import, not workflows.
- Do not connect to Firestore directly from this container.

## Repo map

- `src/` — React 18 + TypeScript + Vite + Tailwind; Firebase Auth and Firestore.
  - `src/modules/*` — one folder per page (routes in `src/App.tsx`, menu in
    `src/components/layout/nav.ts`):
    - Sotuv bo'limi (leads, incl. «Nazorat» / SalesControl),
    - Darslik, Buyurtmalar, Mijozlar, Mahsulotlar, Tijorat taklifi,
    - Ishlab chiqarish, Pechatnik, Textil, Ombor, Moliya,
    - Marja, KPI, Hisobot, AI Ofis, Davomat va KPI, Vazifalar.
  - `src/lib/*` — the logic, kept testable:
    - `salesKpi.ts`, `margin.ts`, `salesControl.ts`, `orderScope.ts`,
      `amoStats.ts`, `salesPeriod.ts`;
    - types in `types.ts`.
  - `src/lib/firestoreDb.ts` — every database call. `upsertOne` merges.
- `meta-webhook/` — the Node server on the VPS (`/opt/meta-webhook`, a
  systemd service). It holds the Telegram bots, the amoCRM sync, push, the
  KPI sums and the daily lists:
  - `amocrm.js` with `amoTasks.js`, `amoCalls.js`, `amoDeals.js` — amoCRM;
  - `salesKpi.js`, `bonus.js` — KPI sums and the bonus messages;
  - `recall.js` (old customers), `debts.js` (debts);
  - `assistant.js`, `staffbot.js`, `chief.js`, `marketing.js` — bots and agents;
  - `server.js` — the entry point.
  - Its `.env` is rewritten on every deploy from `.github/workflows/deploy.yml`.
- `functions/` — Firebase Cloud Functions (Node 22; Node 20 was retired on 2026-10-31).
- `firestore.rules` — the admin-only collections (costs, KPI, recall …).
- `tests/` — vitest, for both `src/lib` and `meta-webhook`.

## Commands

- `npx tsc --noEmit -p .` — typecheck.
- `npx vitest run` — all tests (about 180).
- `npm run build` — production build.
- Run `git checkout tsconfig.tsbuildinfo` before committing.
- Never commit `meta-webhook/package-lock.json`.
- To render-check a page with mock data, use the vite harness (skill `vp-mockup`).

## Git and deploy

- Develop on `claude/server-talabini-ayt-s48oig`, then:
  - `git push -u origin claude/server-talabini-ayt-s48oig`
  - `git push origin HEAD:main`
- No pull requests. No model names in commits or code.
- A push to `main` runs «Deploy to printvodiy.uz» with four jobs: test, deploy
  (site), deploy-meta-webhook (server) and deploy-functions (Firebase).
  Always watch it until it finishes (skill `vp-deploy`).
- Never use `pkill -f` with a pattern that matches its own command line:
  it kills the shell.
- **Two app channels (since 2026-11-04, the owner's request):**
  - A deploy reaches the owner's admin account at once: the app sets the
    cookie `vp_channel=next`, and nginx then serves `index-next.html`.
  - Everyone else gets the new version at 19:00 Tashkent, through a cron
    calling `/usr/local/bin/vodiyprint-promote`. A deploy between 19:00 and
    07:00 reaches everyone at once.
  - For an urgent fix, run the `promote.yml` workflow.
  - The server (bots) and the Firestore rules still go live at once for
    everyone, so keep them compatible with yesterday's app.

## Business facts (as of 2026-11-03 — re-check numbers with `vp-data`)

- **When data is reliable:**
  - the ERP is used for every order from **July 2026**;
  - December 2025–June 2026 were imported from Excel, so treat them as history;
  - **costs (tannarx) are typed only from September 2026**
    (`COST_TRACKING_FROM` in `src/lib/margin.ts`). Never compute margin
    from older months.
  - Margin: September 34.3%, October 34.6%.
- **Managers ("Managerlar" collection):** Muhammadiyor, Nuriddin, Muhammadali.
  - An order belongs to a manager **by `manager_name`**
    (`isManagersOrder` in `src/lib/orderScope.ts`: trimmed, lower-cased
    name). `manager_id` on orders is empty.
  - Maryam (21 orders) and Moxlaroy (14) appear on orders but are not in
    Managerlar.
  - 453 orders have an empty `manager_name` (old imports).
  - Dilmurodjon is the production manager, not a seller.
  - Staff links: Muhammaddiyor's and Nuriddin's accounts are linked to
    their Managerlar records. Maryam's account is linked to none. No staff
    account is linked to Muhammadali.
  - Monthly plans: Nuriddin 60 mln, Muhammadiyor 120 mln, Muhammadali
    8 mln (possibly a typo for 80).
  - The recall and debt bots go to `RECALL_MANAGERS`
    (deploy.yml, default "Muhammadiyor,Nuriddin" since 2026-11-17 — owner:
    «klient bazani Nuriddin va Muhammadiyorga yubor»; Maryam's Managerlar
    record was renamed «Jamila» and she has had no list since 2026-11-14;
    her customers are shared out between the two). `recall-who.yml` shows
    who gets the lists, per day.
- **amoCRM** (read only, `AMO_SUBDOMAIN` / `AMO_TOKEN`):
  - Users: «Diyorbek» (13825110) is Muhammadiyor's account,
    Nuriddin (13825130), and «Menejer 2» (14021786) is Maryam's.
    Staff are linked to amoCRM users by `staff.amo_user_id`.
  - One pipeline «Воронка», with these stages in order:
    Неразобранное → Қабул Қилинди → маълумот берилди → Таклиф Юборилди →
    Дизайн/аванс → ишлаб чикариш → етказилди (won, 142) / Муваффақиятсиз (lost, 143).
  - October: 745 leads; 24 won in amoCRM against ~94 orders in the ERP.
  - 513 leads sit in Қабул Қилинди; no lead is in Таклиф.
  - Loss reasons: managers fill the custom select field «Ёпилиш сабаби»
    (id 304899), not amoCRM's built-in loss reason (0 used). 2 082 of
    2 181 deals lost from July to 5 Nov have it: Алоқа йўқ 576, Хато рақам 477,
    Буюртма бекор бўлди 398, Нарх қиммат 343, Рақобатчи танланди 142,
    Қадриятимизга тушмади 77, Тахи 54. `lossOf` in `amocrm.js` reads both;
    `amo-loss.yml` counts them.
- **amoCRM usage audit (`amo-audit.yml`, 30 days to 2026-11-12):** 3 users,
  1 pipeline; 945 leads (no source integration — typed or from calls);
  2 974 tasks touched (2 443 done, 531 open), almost all «Связаться»;
  4 301 outgoing / 966 incoming calls and ~155 SMS each way through the
  only widget, Mois Zvonki; ~720 changes each on the lead fields (Буюртма
  хажми, Мижоз тури/манбаси, Вилоят, Бизнес тури, Тўлов тури, Махсулот тури,
  Brend nomi, Тайёр бўлиш санаси …); 1 679 tags; no customer chats (231
  internal messages). The owner is weighing an own CRM in the ERP (asked
  2026-11-12, advice given, nothing built). The ERP once had its own leads
  (`leads`, LID-numbers; `ERP_LEADS=on` turns the server's lead creation
  from Meta, Instagram and Mois Zvonki back on).
- **KPI:**
  - payout = sales × `sales_rate` (7.5%, always paid) + collected ×
    `collect_rate` (2%). The second part is paid only if attendance and
    amoCRM tasks are both ≥ 80%.
  - The server writes `kpi_sales/{YYYY-MM}_{managerId}` for every month that
    has data.
  - An approved month is frozen in `kpi_months.snapshot`. If its orders
    change later, the card shows «Qayta hisoblash»; `paid_before` keeps
    what was already paid.
  - In October the snapshots were stale (approved before the data was
    complete). Muhammadiyor's October has been recounted: approved, payout
    9 781 583, of which 1 148 183 was already paid. Nuriddin's and
    Muhammadali's October are still open.
  - **Task exemption (2026-11-30, the owner: «zadachalarni berganingga
    managerlarda zadacha foizni tushirib yuboribsan, istisno qilib hamma
    managerni bu oyni 100%lik qilib qo'y»):** `kpi_settings/sales.
    task_free_months` (default ["2026-11"] in `DEFAULT_SALES_KPI` and
    staffbot's KPI_DEFAULTS) — in those months the task % counts as 100 for
    everyone (`countedTaskPct`), attendance still counts. KPI cards say
    «Vazifalar 100% · istisno» (real % in the tooltip); KPI → Sozlamalar has
    the month's checkbox. Approving the month freezes 100 in the snapshot.
- **Launch gates:** these went live on **2026-11-02**:
  - the recall lists (oldest first; since 2026-11-20 ONE AT A TIME — the
    owner: «bittadan bersin, qabul qilib gaplashsa keyingi mijozni ber»:
    from 09:00 to 19:00 a manager gets the next customer as soon as the
    current one is marked, up to `RECALL_PER_DAY` (default now 20) a day;
    an unmarked one blocks the next; «tugadi» message at the limit;
    `recall.js sendNext` + `whoNeedsNext`);
  - the debt lists;
  - the deal alerts (10:00 and 15:00);
  - the missed-call buttons.
- **Products:**
  - 72 active products, all with price tiers.
  - The sales fields are almost empty: description 1/72, SPIN, sales
    notes, advantages and upsell 0/72.
  - Order lines are typed by hand, so there are 127 distinct names.
  - About 15–20 products bring about 2/3 of sales: paket, bloknot,
    futbolka, kepka, nimcha/bomber, bakal, ruchka, papka, flayer, gift box.

## Firestore collections

- **Orders and customers:** `orders`, `order_products`, `order_payments`,
  `order_status_history`, `order_costs` (admin), `customers`, `customer_notes`.
- **People:**
  - `staff` — doc id = email; holds `report_manager_id`, `amo_user_id`,
    `telegram_chat_id` and `permissions`;
  - `managers` — `monthly_plan` and the rates.
- **KPI:** `kpi_sales`, `kpi_months`, `kpi_settings/sales`.
- **amoCRM:** `amo_stats`, `amo_tasks`, `amo_calls`, `amo_meta/status`
  (users and stages), `amo_missed`, `amo_funnel/{month}`,
  `amo_lost/{day}` (lost deals with reason, admin read).
- **Bots:** `recall_calls`, `recall_days`, `debt_calls`, `debt_days`.
- **Content:** `lessons` (Darslik overrides), `products`, `product_costs` (admin).
- **Audit of data fixes:** `data_fixes`.

## Read-only workflows (Actions → Run workflow; see skill `vp-data`)

- `snapshot.yml` — **start here**. One run gives everything as aggregates:
  sales, managers, kpi, debt, cost, amo, products, productfacts, guide.
- Narrower checks:
  - `kpi-check.yml`, `cost-coverage.yml`, `amo-stages.yml`, `product-check.yml`;
  - `business-stats.yml` — the long SWOT-style stats;
  - `check-import.yml` — modes no / yes / ref / near.
- Writers, run only with the owner's approval: `fix-order-totals.yml`,
  `fix-order-dates.yml`.

## Open items (as of 2026-11-03)

- **Sales funnel («Voronka») — built 2026-11-04** (Sotuv bo'limi → Voronka):
  - `meta-webhook/amoFunnel.js` runs from the amoCRM sync every 30 minutes
    and writes `amo_funnel/{month}` (admin read). It uses stage history
    from amoCRM events since July 2026. «Talked» means a call of 30 s or
    more. An ERP order counts when the phone matches and it comes within
    60 days of the lead.
  - Calls are loaded only from the previous month, so «talked» and
    first-call speed are unknown for older months.
  - The 10:00 manager message lists deals lost in the last 3 days with
    no reason.
  - October, real: 745 leads → 571 talked → 34 reached info → 27 offer
    → 24 ERP orders matched → 24 paid. Of the 101 ERP orders in October,
    only 24 came from an October amoCRM lead; the rest are repeat
    customers, other channels or phone mismatches. 517 leads are stuck in
    the first stage.
  - Until 2026-11-05 the server read only the built-in loss reason, so the
    funnel and the 10:00 message wrongly said «no reason». Fixed: the
    reasons now show on the Voronka page («Nega yo'qotdik»).
- **New-seller onboarding — built 2026-11-03** (Darslik → «Mahsulot
  qo'llanmasi», `/darslik/qollanma`):
  - `meta-webhook/guideFacts.js` writes `guide_facts/{family}` and `_meta`
    every 6 hours. There are 17 families; the top 10 are 89% of sales.
    Catalog images are inline data URLs, so they are never copied into docs.
  - Card texts come from the Darslik lessons, so edit them there.
  - The 5-day path lives in `lesson_progress/{email}.guide`; team results
    show it.
  - Next: a printable PDF guide; fill the catalog (24 products without a
    photo, 14 without a category, «Paket 8» twice); make choosing a catalog
    product required on order lines (258/324 lines since July are typed by hand).
- **The owner still has to:**
  - set the November plans on the KPI page;
  - approve October for Nuriddin and Muhammadali;
  - decide on Muhammadali's debts;
  - add Maryam and Moxlaroy to Managerlar if needed.
- **AI ROP (test, 2026-11-04):** `meta-webhook/callReview.js` +
  `checks/callReviewRun.js`, run by hand from `call-review.yml`. It takes
  amoCRM calls (`amo_calls.record` = Mois Zvonki's recording link on the
  amoCRM note, downloadable without auth; ~270 of 505 calls in 3 days have
  one), transcribes them (OpenAI), scores them with Claude against the
  Darslik call order, writes `call_reviews/{amoCallId}` (admin only) and
  sends the admins a Telegram report. The server's ANTHROPIC_API_KEY was
  invalid (401) on 2026-11-04 — the owner must renew the GitHub Secret;
  `ai-check.yml` verifies it. `amo-records.yml` checks the recording links.
  **2026-12-22 (owner «AI ROP qo'sh», «OpenAI emas Gemini»):** now reviews
  ERP `calls` (answered, talk ≥ 90 s, no contacts; `callReview.erpCalls`),
  speech to text by Gemini (`GEMINI_API_KEY` secret; `gemini-flash-latest`,
  retries then `-lite`), score by Claude; `call-review.yml` (input count)
  still by hand. First test: 2 of 10 (Gemini busy), report sent. Page Sotuv
  bo'limi → «AI ROP» (`?v=airop`, `crm/AiRopPage.tsx`, `lib/aiRop.ts`):
  owner all managers, a seller only their own (`call_reviews.staff_email`;
  rules: own for staff — role admin still reads all via the catch-all;
  `tests-rules/callreviews.rules.test.mjs`). Daily automatic run not built
  (waiting for the owner to judge quality).
  **2026-12-23 — daily and deep** (owner «har kuni 10tadan … odam ROPday»,
  mockup «Boshla»): `meta-webhook/callRop.js` in the server: 19:30 takes 10
  calls (today's first, in turn per manager, then earlier days), Gemini
  transcript with [m:ss], Claude review (adds verdict, customer need /
  deadline / worry, 3–6 moments «aytildi → shunday deyish mumkin edi»,
  next_action + ready message, recoverable; phones scrubbed) and at 20:00
  one Telegram summary to admins (average vs last, top mistake, up to 3
  recoverable LIDs, best call, weekly drill per seller — fixed texts,
  `DRILLS`). State `crm_meta/ai_rop`; Variables `AI_ROP=off`,
  `AI_ROP_COUNT`. Page: cards open to the full review (`AiRopCall.tsx`; ▶
  plays from the moment, «+ Zadacha», «✉️ SMS» with the ready text), drill
  and «Qaytarsa bo'ladigan bitimlar» on top. `call-review.yml` still runs
  extra reviews by hand. Seeking in Mois Zvonki recordings and transcript
  accuracy not verified yet.
- **Qayta buyurtma — built 2026-12-24** (mockup «boshla»):
  `meta-webhook/reorder.js`: purchases = order days < 7 apart as one; gap =
  median between them (14–365), one buy → `crm_settings/main.reorder_days`
  (45, Sotuv → Sozlamalar); due = last + gap. The recall bot gives due ones
  (due −5 … +90 days) before the oldest, with a «🔁 Qayta buyurtma vaqti»
  card (what/how much, rhythm, line to say; ✅ 🕒 📵 🚫 Endi olmaydi —
  `rc:X`, reason never). Lists `reorder_lists/all` (owner) and `/{seller
  email}` (own; rules), hourly 08–20 and after a mark; page Sotuv bo'limi →
  «Qayta buyurtma» (`crm/ReorderPage.tsx`, `lib/reorder.ts`), «+ Buyurtma».
  `reorder-check.yml` (read only) prints counts.
- **Yutqazilganlar — built 2026-11-05** (Sotuv bo'limi → Yutqazilganlar,
  `?v=yutqazilgan`): `meta-webhook/amoLost.js` writes `amo_lost/{day}`
  every 10 minutes (lost deals since July: reason, group, stage reached,
  sum, manager by staff name) and at 19:00 sends the admins the day's
  lost deals by reason and manager (`amo_meta/lost_daily`). Groups:
  price, competitor, no_answer, wrong_number, cancelled, other, none.
  The owner may want each manager to get their own list too (asked, not
  answered yet). «Тахи» meaning unknown — asked the owner.
- **Qarzdorlik filters — built 2026-11-05** (Moliya → Qarzdorlik,
  `DebtsPanel.tsx` + `src/lib/debts.ts`): period by order date (Hammasi,
  Hafta, Oy, O'tgan oy, Yil), four status groups (Yangi/dizayn, Ishlab
  chiqarilmoqda, Tayyor, Yetkazildi — pul yo'q, shown red), manager chips
  by `manager_name`, Excel export. Real on 2026-11-05: 119.0 mln / 42
  orders; delivered-unpaid 17.2 mln (8).
- **Moliya dashboard — built 2026-11-08** (Moliya page top,
  `src/modules/finance/dash/*`, logic in `src/lib/financeDash.ts`). From
  the owner's «ERP Moliya 2.0» PDF (45 pages, a full accounting TZ) only the
  parts that work with today's data were built:
  - KPI cards with ↑↓: Buyurtmalar (order date), Topshirilgan (first
    «Yetkazildi/Yopildi» in order_status_history), Tushgan pul (payment
    date), Yalpi foyda, Sof foyda («Dastlabki» while data is missing);
    «Bu oy» compares with the same days of last month (`compareSpan`);
  - Ma'lumot sifati (missing cost, no ijara/maosh/reklama/kommunal this
    month, «Naqd» share, customers without region);
  - month charts from July 2026, the savdo→foyda waterfall, breakdowns by
    viloyat / manba / mahsulot, debt aging, 30-day outlook, reklama CPL/CAC;
  - Doimiy xarajatlar: `expense_templates` (finance rules); «Kiritish»
    adds that month's expense with `template_id` — never automatic.
  - Not built: double-entry ledger, kassa/bank accounts, inventory
    valuation, payroll, branches, period close, the PDF's progressive KPI.
  - **Owner's decisions (2026-11-08):** one branch only (Farg'ona) — no
    branch/consolidation; no buxgalter — keep everything simple, one-click;
    sales are recognised **when the order is taken** (order date — as now;
    «Topshirilgan» is information only); **KPI stays** as it is
    (7.5% of sales + 2% of collected), no progressive scale.
- **Tushlik eslatmasi — built 2026-11-10** (`meta-webhook/lunch.js`, run by
  the HR agent in `hr.js`): at the general schedule's breakStart (the owner
  sets 12:00–13:00 on the Davomat page; the code default is 13:00–14:00)
  each person at work (checked in, not out, Telegram linked, not on leave
  or day off, not a holiday) gets «Ism, tushlik (abet) vaqti bo'ldi…»; at
  breakEnd «abet vaqti tugadi» with «✅ Ishxonadaman» (callback `ln:`,
  `lunch_breaks/{day}_{email}`, admin read); at breakEnd+15 the admins get
  who came back. `LUNCH_REMINDERS=off` turns it off.
- **Gift box narxi — built 2026-11-10, reworked the same day** (menu
  «Gift box narxi», `/giftbox`; logic in `src/lib/giftbox.ts`). A box is
  bought at the market (170–200k) and the logo is UV-printed on the items
  inside. **The manager types the box's name and market price and ticks the
  items** (owner: no admin-made types — «chalg'itadi»). Cost of one box =
  market price + Σ items × print price; price = cost + markup by quantity
  tier, rounded up to 1 000.
  - `giftbox_settings/main` (prints, tiers, round) is admin-only. Saving
    also writes `giftbox_prices/main` (per tier: box multiplier `k` and each
    item's sale-price part; `names`) — what managers read. The markup can
    still be worked out from price ÷ market price; told the owner.
    `giftbox_types` / `giftbox_costs` are the first version's, unused.
  - Order form: category «Gift Box» shows name, market price, items; the
    unit price follows the quantity and is read-only for managers (once the
    table exists); an admin's typed price sets `price_manual`. Lines keep
    `giftbox {name, box_cost, items}`.
  - Marja suggests a gift box line's cost from `box_cost` + prints.
  - Access: the owner, or staff given «Gift box narxi» in Xodimlar
    (permission `giftbox`: view = see costs, edit = save; `canGiftbox` in
    `rolePermissions.ts`, `giftboxPerm` in the rules). Never a manager
    account, even with role=admin.
  - **Souvenirs (2026-11-11):** each item has `buy` (what it costs us) and
    `cost` (logo print); a gift box adds buy + print per item (buy 0 when the
    item comes inside the box). Order category «Suvenir» → `SouvenirPicker`
    (item + «Logo bilan») priced by its own markup table
    (`souvenir_tiers` → `giftbox_prices/main.souvenir`, `souvenirPrice`);
    lines keep `souvenir {name, logo}`; Marja cost = buy (+ print). Menu and
    page: «Gift box va suvenir narxi». Gift box items show as a numbered list
    (`giftbox/ItemsList.tsx`).
  - Suvenir taklifi (2026-11-11; menu «Suvenir taklifi» `/suvenir-taklif`,
    Tijorat taklifi → «Suvenir taklifi», `/proposals/suvenir/:id`;
    `SouvenirOfferEditor.tsx` + `SouvenirOfferPreview.tsx`): customer, rows
    (souvenir, logo, qty → price from the souvenir table; the owner may type
    a price), «Tayyor bo'ladi», valid-until, note (`souvenirNote`). Saved in
    `proposals` with `souvenir {rows, ready_in}`; PNG/PDF.
  - Gift box taklifi (menu «Gift box taklifi» `/gift-box`, or Tijorat
    taklifi → «Gift box taklifi»; `GiftboxOfferEditor.tsx` +
    `GiftboxOfferPreview.tsx`): customer, box name, market price, items,
    quantity, «Tayyor bo'ladi» typed by hand, optional valid-until; the
    note writes itself (`offerNote`). Saved in `proposals` with `giftbox`;
    PNG/PDF like the proposal. **Photo (2026-11-29**, owner changed his mind:
    «gift box rasmini joylaydigan qil, sifatini yo'qotmasdan, katta MB ham,
    Ctrl+V bilan ham»): «Gift box rasmi» field (`OfferPhotoField.tsx`: pick,
    drop, or Ctrl+V anywhere on the page) → `src/lib/offerPhoto.ts` uploads
    the file AS IS (≤ 40 MB) to `POST /webhooks/photo`
    (`meta-webhook/photos.js`: staff with proposals/orders edit or admin;
    type checked by its bytes; kept byte for byte in
    `/var/lib/vodiyprint/photos/{24-hex id}` + `.json`, made by deploy.yml,
    owned by www-data; nginx `location ^~ /webhooks/photo` 42 MB);
    `GET /webhooks/photo/{id}` serves it (no extension — nginx's image regex
    would catch one). `giftbox.photo {url, w, h, name}`; the preview shows it
    under the price, sized by w/h (html2canvas ignores object-fit).
- **ERP CRM, phase 1 — built 2026-11-12** (Sotuv bo'limi → «Lidlar (ERP)»,
  `?v=lidlar`; lead page `/leads/:id`; `src/modules/leads/crm/*`, rules in
  `src/lib/crm.ts`, writes in `src/lib/crmService.ts`). Runs **next to
  amoCRM** until the owner switches. Uses the first version's collections
  `leads` (+ new fields customer_type, order_volume, payment_type,
  product_types, ready_date, address, tags; statuses `accepted`, `offer`),
  `lead_tasks` (+ `result`, required when done) and `lead_activities`.
  - Board columns = amoCRM stages; up to «Taklif yuborildi» the lead's own
    status, from «Dizayn / avans» the converted order's status
    (`leadConversion` makes customer + draft order). Lost needs a reason
    (amoCRM's «Ёпилиш сабаби» list, `CRM_LOST_REASONS`).
  - Field options are amoCRM's (amo-audit.yml «lead field options»).
  - Every staff with leads view sees all leads (rules changed); a manager
    edits only their own; tasks: own, admins all.
  - **Only the owner sees it for now** (2026-11-12: «managerlarga ko'rinmay
    tursin») — the tab and `/leads/:id` are admin-only. The 133 leads from
    the first version (all «new», before `CRM_START`) are hidden unless
    «Eski lidlar» is ticked.
  - **Phase 2 (2026-11-12): calls.** Mois Zvonki already posts every
    call.finish to the server (`calls`: ~1 244 in 7 days). `handleCallFinish`
    (+ `meta-webhook/callLeads.js`) now puts a call on the caller's OPEN
    ERP lead (not lost, not old, order not delivered/closed/cancelled), with
    the recording in the timeline; an incoming call with no open lead opens
    a new lead (source «Telefon», repeat customers too); a missed incoming
    call adds a «call back» task 30 min on. Switch: `ERP_CALL_LEADS=off`
    (separate from `ERP_LEADS`, which still keeps Meta/Instagram leads out
    of the ERP). Who took the call: read from the event if it carries an
    e-mail (`callStaffEmail`), matched to the staff login or the staff's
    «Mois Zvonki akkaunti» (`staff.moizvonki_email`, Xodimlar form). The
    owner says 3 manager numbers are on Mois Zvonki with 3 gmail accounts.
    **The event has no e-mail** (seen 2026-11-13): fields are user_name,
    src_number, src_id, src_slot, user_group_id, client_number, recording …
    `callLeads.matchStaff` matches staff by the «Mois Zvonki akkaunti» field
    (e-mail, user_name or number), the staff phone, then the first name.
    Recordings open (15/15 tried, audio). Confirmed by the owner 2026-11-13: Mois
    Zvonki «Администратор» (number …55) = Muhammaddiyor, «Menejer» (…77) =
    Nuriddin, «Menejer 2» (…59) = Maryam (matched by staff phone; all three
    linked and working 2026-11-13). `calls.event_keys` / `mz_account`
    (user_name) / `mz_src` record what arrives;
    `calls-check.yml` and `mz-check.yml` print them (masked). The Mois
    Zvonki API key on the server is rejected («Username or password is
    invalid», 2026-11-12) — the webhook still arrives, only API calls fail.
  - **Inbound leads (2026-11-12, «lidlarni tushadigan qilish»):**
    `ERP_LEADS` now defaults to on (`ERP_LEADS=off` stops it): the Meta form
    webhook, the Instagram agent and the site form (`siteLeads.js`
    `toErpLead`, touches the open lead or opens a new one, source «Sayt»)
    open ERP leads; managers' Telegram messages are unchanged. Every new
    lead gets a first task via `leads.js startLead` (call in 15 min; a lead
    from an answered call gets «Qayta aloqa» tomorrow, a missed one the
    30-min call-back). New leads are unassigned unless a call's Mois Zvonki
    account is linked — the owner assigns them on the lead page.
  - Not yet: SMS, bot reminders for tasks, task KPI from ERP, importing
    amoCRM leads, outgoing calls opening leads, auto-distribution.
- **CRM home page — built 2026-11-13** («Lidlar (ERP)» opens on «Bosh sahifa»,
  `src/modules/leads/crm/CrmHome.tsx`, logic in `src/lib/crmDash.ts`), from
  amoCRM's dashboard: period (Bugun/Kecha/Hafta/Oy/Davr) and manager chips;
  tiles for overdue / done / due-today tasks, leads without a task, new
  leads, calls, talk time (answer → end), leads turned into orders; managers
  table; sources donut; funnel; calls by hour; loss reasons. **Every tile and
  bar opens its leads, tasks or calls** (owner: «ustiga bossa o'sha lidlar
  chiqsin»); overdue tasks can be closed there. Calls are read only for the
  period (`calls` by created_at). Still admin-only like the board. The
  manager version (own tiles, daily talk target, monthly plan) was mocked,
  not built — waiting for the owner to open the CRM to managers and set the
  talk target.
- **Integrations, step 1 — built 2026-11-13** («hamma integratsiyalarni
  boshlalik»; owner chose auto-reply on and round-robin):
  - **One Meta key:** the owner puts a System User token (never expires)
    into the `META_PAGE_ACCESS_TOKEN` secret; `meta-webhook/metaToken.js`
    runs on every deploy and swaps it for the Page token, uses it as the ads
    key when `META_ADS_TOKEN` is empty, finds the ad account when
    `META_AD_ACCOUNT_ID` is empty (Variable `META_PAGE_ID` picks the Page).
  - **Facebook Messenger** → the same fixed-text agent as Instagram
    (`instagram.js`, channel "fb", `ig_conversations/fb_{psid}`, source
    «Facebook Messenger»). The agent subscribes the app's page/instagram
    webhooks and the Page's `subscribed_apps` (leadgen, messages).
  - The agent is on by default now (`AI_AGENTS` default
    staffbot,bosh,instagram — it uses no AI); replies still need Sozlamalar
    → Instagram «Yoqilgan» (`instagram_config.enabled`, false on 2026-11-13).
  - **Round-robin** (`meta-webhook/assign.js`, `startLead(..., {assign:
    true})`): Instagram, Messenger, Meta form and site leads go to the next
    seller — the names in the Variable `LEAD_MANAGERS` (else
    RECALL_MANAGERS, else Muhammadiyor,Maryam,Nuriddin) matched to staff by
    first name (a permissions rule took in «test», Jamila and Dilmurodjon —
    fixed the same day); people checked in today first; turn in `crm_meta/assign`;
    `LEAD_ROUND_ROBIN=off` stops it. Calls stay with whoever took them.
  - **Round-robin is OFF since 2026-11-13** (owner: «biriktirilishi
    shartmas, yangi lidga tushsin, manager o'ziga olsin»): `LEAD_ROUND_ROBIN=on`
    brings it back. Instead **«✅ Qabul qildim»** (`meta-webhook/leadClaim.js`):
    a new unassigned Facebook-form lead is announced in the work group's
    Sotuv topic with the button (Instagram's and the site's own messages get
    the button too); the first staff member who presses (found by
    `staff.telegram_chat_id`) takes it — assigned, «new» → «accepted», open
    unassigned tasks follow, timeline line. Same button on the lead page and
    on unassigned board cards (`crmService.claimLead`); the rules let anyone
    with leads edit take an unassigned lead for themselves.
  - **Facebook connected 2026-11-13, step by step with the owner:** the
    System User «vodiy-erp» (Page, ad account and the app «Vodiy print Crm»
    with full access) made a never-expiring key; it is in
    `META_PAGE_ACCESS_TOKEN`; the deploy turned it into the Page key
    (Page «Vodiy Print», ad account found, ads key = same). The Page is
    subscribed to `leadgen` (not `messages` — no pages_messaging; the owner
    dropped Instagram Direct: «isntagramga yozishi shartmas»).
    `meta-check.yml` shows token, scopes, subscriptions and counts.
  - **Meta never delivered the leadgen webhook** (2026-11-13: nginx saw no
    POST while forms «Vodiy print 9/10/11» got leads; the app is likely in
    Development mode). So `meta-webhook/leadPoll.js` reads the Page's ACTIVE
    forms every 3 min (leads after `crm_meta/meta_poll.since`, which starts
    at the first run — older leads are not imported) and hands each to
    `ingestLead` (now takes a prefetched lead); `meta_leads/{leadgenId}`
    makes a lead go in once whether the webhook or the poll sees it.
    `LEAD_POLL=off` stops it. `leadgen-check.yml` (read only) shows nginx
    hits, masked server lines, app/page subscriptions, forms with their
    newest lead times, the poll state and counts.
- **Targetolog read-only — 2026-11-13** (owner: «budjetni o'zgartirishga
  tegmasin, lid narxi, soni, summasi, qaysi videodan nechta lid — har kuni
  10:00»): on by default now (`AI_AGENTS` default adds targetolog; no AI is
  used). `ADS_CHANGES` is off unless «on»: no proposals, warnings, pausing
  or budget changes (an approved proposal is refused). Reads campaigns +
  ad-level insights (yesterday and month; video flag from the creative),
  writes `ads_state/ads`; the report at `report_hour` (default 10) in the
  🎯 Reklama topic: spend in so'm (+$), leads, lead price, every ad
  (🎬 video / 🖼 image) with leads and price, ERP Facebook leads of that day,
  month so far. Leads = the largest of Meta's lead counters, not their sum
  (the old code summed «lead» + «leadgen_grouped» + … — 2–3× too many).
  `meta-check.yml` prints a report preview.
- **Reklama 2.0, phase 1 — 2026-11-24** (owner's PDF «Targetolog Agent 2.0
  TZ», 15 pages; «har bir sent qadrli»; «har 2 minutda»; «kursni o'zing
  avtomatik ol»). Still READ ONLY (never changes budgets).
  - `meta-webhook/adsSpend.js` + targetolog.js: today every 2 min (2 insight
    calls: ad level + account), everything every 30 min (`ADS_FAST_MIN`,
    `ADS_HEAVY_MIN`); fast ticks wait when Meta's usage header ≥ 80%
    (development tier, ~1%/call). `ads_days/{day}` = every ad's spend that
    day (campaign → ad set → ad, usd + so'm, impressions, clicks, Meta
    results, ERP leads by `leads.ad_id`), account reach, placements.
    `ads_state/reach` = reach for 7d/30d/month. Summary today/month are
    summed from ads_days.
  - Dollar rate = Central Bank (cbu.uz) per day in `ads_fx/{day}`; the
    settings rate is only a fallback. Real on 2026-11-24: 12 002,93 (the old
    fixed 12 800 overstated so'm by ~6.6%). The account is in USD.
  - Limit alerts to 🎯 Reklama once a day each (`ads_alerts/{day}`): month
    over, month forecast, today over, active budgets over the daily limit.
    The page's monthly card now shows the real % (was capped at 100%).
  - Page: Reklama → «Har bir so'm qayerga ketdi» (`SpendWhere.tsx`, logic
    `src/lib/adsSpend.ts`): periods, KPIs (reach, CTR, CPM, CPC), the
    expandable tree, placements. 10:00 report adds «💸 Pul qayerga ketdi».
  - `ads-probe.yml` (read only): what Meta gives (all breakdowns and video
    metrics work), usage headers, CBU rate, what the server wrote.
  - **Phase 2 — built 2026-11-24:** hourly (`ADS_AUDIENCE_MIN`, 5 insight
    calls) the heavy sync adds to each ads_days doc `aud {age, region, hour,
    device}` and `video` (starts, 25–100%, ThruPlay, avg time × starts);
    ad rows carry `v3` (3-second views); `ads_state/creatives` maps ad →
    video id + thumbnail. Page tabs under the tree (`AdsBreakdowns.tsx`):
    Joylashuv, Video (one row per video id, retention chips, hints from
    `videoHints`), Auditoriya (age·gender, region, device), Soatlar (24 bars,
    night 00–06 flagged). The 10:00 report adds night spend and top audiences.
  - **Phase 3 — built 2026-11-25:** `meta-webhook/adsAttr.js` every 2 h
    (`ADS_ATTR_MIN`; reads all customers, orders, payments, order_costs):
    each ERP Facebook/Instagram lead (they keep campaign/adset/ad ids) →
    customers by phone (last 9 digits) or `converted_order_id` → their sale
    orders from the day before to 60 days after (one order → one lead, the
    earliest) → `ads_attr/{lead month}.rows` (ids and sums only: orders,
    revenue, paid, typed cost + the sales it covers, new customer, open).
    Rules: like order_costs (admin, not a manager account). Page (owner
    only): «Pul → savdo → foyda» card (`AdsMoney.tsx`; ROAS, ROMI, CAC, new
    vs repeat; uncosted sales get the costed ones' margin → «taxminiy») and
    «Buyurtma» + «Savdo · ROAS» columns in the tree. The 10:00 report adds
    the month's orders and sales from ad leads (no cost/profit — the topic
    is not admin-only). ERP has ad leads only from 2026-11-13 (leadPoll).
  - **Phase 4 — built 2026-11-25:** `meta-webhook/adsSignals.js`, after
    every full sync (30 min), alerts only: money without results today (ad
    set, ≥ max(2× avg CPL, 50 000)), lead price jump (campaign, last 3 days
    ≥ 2× its earlier CPL and ≥ 1.5× account avg; names the costliest video),
    CTR drop (ad, last 3 vs previous 7 days, −35%, ≥ 3 000 impressions),
    tired audience (7-day frequency ≥ 2.5 and CPL ≥ 1.3× avg), leads
    without sales (≥ 10 ERP leads 14–60 days old, no order), working well
    (ad set ROAS ≥ 5 with ≥ 2 buyers), Meta rejected / issues (ads in active
    ad sets), 3 failed syncs in a row. `ads_state/signals` = the current
    list (page card «Agent kuzatuvi», `AdsSignals.tsx`); new ones go to
    🎯 Reklama 08:00–22:00 with per-kind cooldowns (`ads_signals/{key}`).
- **Who turns ads off — 2026-12-03** (owner: «facebook videolarimni
  o'chirib qo'yyapti»): `ads-status.yml` (read only) prints the account
  state, every ad of the last 30 days with status + Meta's review notes,
  and the account activity log (who: a person via Power Editor / Ads
  Manager, or «Meta»). Found: our server never touched ads (ADS_CHANGES
  empty, «read only»); Meta rejected videos v1, v6, v7, v8 of
  VODIYPRINT_LEAD_VODIY_202612 on 03.12 (Advertising / Community
  Standards); targetologist Amirulla Maksudkhonov deleted v6–v8 and set
  the campaign Inactive at 14:45; nothing was running at that moment.
- **Which deals have no task — 2026-11-14** (owner: «zadachasiz lid deyapti,
  qaysiligini ko'rsatib turadigan qilish kerak, amoda ko'rinmayapti»): the
  count now opens the deals (`src/components/amo/NoTaskLeads.tsx`, from
  `amo_tasks.no_task_list` — the 30 biggest by sum — each with «amoCRM'da
  ochish» via `amo_meta/status.host`) on KPI («vazifasiz bitim: N —
  qaysilar?») and in amoCRM tahlil → «Zadachasiz lid»; the managers' 09:00
  Telegram message adds the 5 biggest with links (`amoTasks.noTaskText`,
  sent even when there are no tasks that day).
- **Margin on product price tiers — 2026-11-17** (owner: «marjani yozsam
  avtomatik o'zi sotuv narxini chiqsin»): Mahsulotlar → product form → Narx,
  admin only: Nechtadan · Tan narx · Marja % · Foyda · Narxi per tier. Margin
  = profit ÷ SALE price (as the Marja page), not markup: price = cost ÷
  (1 − m), rounded UP to 100 so'm (`src/lib/priceMargin.ts`); a typed price
  re-computes the margin; a new cost keeps the margin. The margin is not
  saved — price_tiers and product_costs are as before.
- **Sotuv bo'limi background («Fon») — built 2026-11-13** (owner: amoCRM-like,
  «ko'zga yoqimli»): button «Fon» on Sotuv bo'limi (every tab, everyone) →
  6 pictures (`public/fon/*.svg`, drawn by us; light ones get a dark veil),
  «Oddiy (fonsiz)», «O'z rasmingiz» (shrunk to 1920 px JPEG), «Kartalar
  shaffofligi». Kept per person in this browser only (`localStorage`
  `vp_fon_{email}`, `src/lib/salesFon.ts`), nothing in the database; default
  «Tog'lar». `SalesFon.tsx useSalesFon` puts `dark fon-glass` + the picture
  on the layout's `<main>` (also on `/leads/:id`); `.fon-glass` in
  `index.css` = dark palette + frosted cards (`.fon-col` board columns,
  `.fon-solid` lead cards and the picker). `Modal` now renders on
  `document.body` (createPortal) so the blur can't trap it. Only Sotuv
  bo'limi — the rest of the ERP is unchanged.
- **Viloyat majburiy — 2026-11-23** (owner: «viloyatni tanlamasa buyurtma
  kirgizilmasin»; «Tuzatish … ashi zakazlar ko'rinsin»): a new order, or a
  draft made real, is not saved without a customer that has a region
  (`src/lib/orderRegion.ts regionProblem`; drafts and older orders are
  exempt). The wizard's Mijoz step shows a red region picker when the chosen
  customer has none (writes `customers.region`); the customer form requires
  Viloyat. Moliya → Ma'lumot sifati «N ta mijozda viloyat yo'q → Tuzatish»
  opens `NoRegionModal` (those customers, their orders of the period, a
  region picker each; `financeDash.salesOf`).
- **«Bot unga nima bersin» — 2026-11-24** (owner: «doim sanga managerga
  buyruqlar beryapman, shuni xodimlar ruxsatiga belgidan qil»): Xodimlar →
  edit form section + «Botdan oladi» chips. `staff.bot_tasks {recall,
  recall_per_day, debts, leads, amo}` (`src/lib/botTasks.ts`,
  `meta-webhook/botTasks.js wants/perDay`). recall.js `managers(kind)`
  (debts get `managers("debts")`), each person's own daily cap; leadClaim
  refuses the Telegram «Qabul qildim» without `leads` (admins always may);
  amocrm.js sends no Telegram reminders without `amo` (admins' summaries
  stay). Unticked = old behaviour (recall/debts by RECALL_MANAGERS, leads
  and amo on); on start the server writes that once onto staff without
  bot_tasks (`migrate`). From now on change who gets what in Xodimlar,
  not RECALL_MANAGERS. The web claim button isn't gated (CRM is admin-only).
- **Motion everywhere — 2026-11-25** (owner: «hamma panelda raqamlar
  dinamika bo'yicha ishlasin, panellar yumshoq, iPhone stilda ochilsin»).
  Cause found: Windows' «animation effects» off (prefers-reduced-motion)
  silently disabled page transitions and count-ups, and count-up ran only
  in StatCard. Now:
  - `src/lib/motion.ts`: on by default, per device choice in Sozlamalar →
    Ilova va yangilanish → «Animatsiyalar» (Yoqilgan / Kompyuter sozlamasi
    bo'yicha / O'chirilgan; localStorage `vp_motion`; `html.no-motion`).
  - `src/lib/countUpDom.ts` (started in main.tsx): one MutationObserver
    counts up every big number (font-display + text-xl…6xl + bold, or
    `[data-count]`) when it comes into view, and from the old value when it
    changes. Skips letters-before-number ("VP-1201"), `.force-light`
    documents, `[data-no-count]`, AnimatedNumber (`[data-motion]`). PNG/PDF
    exports call `finishCountUps()` first.
  - Computers: another section opens like an iPhone app (`data-nav="open"`,
    scale 0.94 → 1 spring), deeper pages slide (push/pop) like on phones.
    Modals pop with a spring (`.modal-pop`, `.modal-backdrop`).
- **DECISION 2026-11-25 — leave amoCRM for the ERP within one month**
  (owner: «amodan to'liq 1 oy ichida ERPga o'tamiz»), after the deck
  «Sotuv bo'limi — yangi tartib» (5 sections in a left menu: Bosh sahifa,
  Lidlar with the card in a right-side panel, Zadachalar, Qo'ng'iroqlar,
  Tahlil; one place for each thing). Dashboards and analysis will read ERP
  leads, not amoCRM. Proposed 4 weeks (plan sent, waiting for «boshla»):
  1) new section shell + ERP-based Bosh sahifa/Tahlil + import of amoCRM's
  open leads (server job started from the app, never via Actions logs);
  2) tasks with Telegram reminders, outgoing calls on leads; 3) open to
  managers, KPI's task condition and the 09:00/10:00/15:00 messages from
  ERP tasks; 4) a week in parallel, compare counts, then stop the amoCRM
  sync (history kept). Open: managers see it at once or after the owner's
  test; keep the «Fon» picture or a plain light look; SMS needs a working
  Mois Zvonki API key.
- **Sotuv bo'limi rebuild, step 1 — 2026-11-25** (owner: «endi ketma-ketlikda
  sotuv bo'limini quramiz»): admins get `SalesShell.tsx` — a left menu
  (a scrolling row on phones) with Bosh sahifa (CrmHome, ERP data),
  Lidlar (LeadsBoard `mode="board"`), Zadachalar (`mode="tasks"`),
  Qo'ng'iroqlar (`CallsLog.tsx`, logic `src/lib/callsLog.ts`: a day of
  Mois Zvonki `calls`, who/talk/recording/lead, missed and not returned)
  and Tahlil (the amoCRM reports as inner tabs: Voronka, Yo'qotilganlar,
  Menejerlar kuni = old Nazorat, amoCRM hisobotlari; badge «amoCRM ma'lumoti
  · o'tish oyida»). URLs `?v=home|lidlar|zadachalar|qongiroqlar|tahlil&t=…`;
  old `?v=voronka|yutqazilgan|amo|control` land in Tahlil (`sectionOf`).
  `useCrm(enabled)` + `CrmData`: the data is read once in the shell. Managers
  still see only their amoCRM view (opens to them in week 3).
- **Step 2 — built 2026-11-26:** the lead card opens in a right-side panel
  over Sotuv bo'limi (`crm/LeadDrawer.tsx`, `?lead=ID` in the address next to
  the section; slides in, Esc / dimmed side / «orqaga» close it). LeadPage.tsx
  now exports `LeadCard({id, crm, panel, onClose})` — panel layout: fields
  left, tasks + history right; `/leads/:id` still renders it as a page.
  `crm/leadLink.ts useLeadHref` decides where a lead opens (in /leads → the
  panel, elsewhere → its page) for the board, tasks, home and calls.
- **Step 3 — built 2026-11-26:** Zadachalar in four columns (Muddati o'tgan ·
  Bugun · Ertaga · Keyinroq; `taskColumn`, `TASK_COLUMNS` in `src/lib/crm.ts`;
  cards with quick results and ⏰ +1 soat / Ertaga 10:00 → `moveLeadTask`).
  Telegram reminders: `meta-webhook/leadTaskBot.js` every minute — at the
  due time «⏰ Zadacha vaqti bo'ldi», 30 min later one «🔴 muddati o'tdi»,
  08:00–20:00 only, tasks older than 12 h skipped, `lead_tasks.reminded
  {due, late}` (cleared on a move). Buttons `lt:{task}:talk|noans|h1|tom`:
  Gaplashdim (+ Qayta aloqa tomorrow 10:00 if nothing else open), Javob
  bermadi (+ a call in 2 h, or 10:00 next day), +1 soat, Ertaga; only the
  assignee or an admin. Only staff ticked «Zadacha eslatmalari (ERP)» in
  Xodimlar (`bot_tasks.tasks`, default OFF); `TASK_REMINDERS=off` stops it.
  Calls: an answered call of 30 s+ (in or out, `callLeads.talkedSeconds`)
  on an open lead closes its call / Qayta aloqa tasks due by today
  (`tasksDoneByTalk`) with «📞 Gaplashildi (N daq) — … qo'ng'iroq», and adds
  Qayta aloqa tomorrow 10:00 if nothing stays open. Outgoing calls were
  already put on the lead's timeline.
  **2026-11-27** (owner: «gaplashsa birorta kiruv yoki chiquv bo'lsa qabul
  qildiga tushsin»): any ANSWERED call, in or out, on a lead in «Yangi» moves
  it to «Qabul qilindi» (`callLeads.acceptByCall`; first_contact_at), gives a
  nobody's lead to whoever talked (its open unassigned tasks follow), adds
  «✅ Qabul qilindi — … qo'ng'iroqda gaplashildi» to the timeline and edits
  the lead's Telegram «Qabul qildim» messages (`leadClaim.markTaken`).
  Outgoing calls to a number with no open lead still open no lead.
  **Pictures on notes and tasks — 2026-11-30** (owner, with amoCRM's note
  carrying a screenshot: «zadacha qo'yishga rasm qo'shishni ham qo'sh, Ctrl+V
  yoki yuklasa»): `crm/ImageAttach.tsx` (`useImageAttach` + «📎 Rasm» bar +
  `ImageThumbs`) on the lead card's «Izoh yozing…» and the new-task form —
  Ctrl+V in the field or pick files (several); uploaded as they are through
  `/webhooks/photo` (photos.js now also lets `leads` editors upload).
  `lead_activities.images` / `lead_tasks.images` = links; the timeline and
  task rows show thumbnails (click = full picture). A note may be pictures only.
- **Step 4 — built 2026-11-26** (owner: «4-qadamni boshla»):
  - **Tahlil → «ERP tahlili»** (first tab; amoCRM tabs renamed «(amo)»):
    `src/lib/crmAnalysis.ts` + `crm/CrmAnalysis.tsx` — the period's lead
    cohort (Bu oy / O'tgan oy / 30 / 90 kun, by created_at): leads, turned
    into orders (conversion), sales, lost; funnel «reached stage» (a lost
    lead counts only in the first bar — its last stage isn't kept); loss
    reasons; sources and managers tables. Every number opens its leads.
  - **amoCRM → ERP import** (`meta-webhook/amoImport.js`; owner only — admin
    and not a manager account): Lidlar → «amoCRM'dan ko'chirish» card
    (`crm/AmoImportCard.tsx`). `POST /webhooks/crm/amo-import/preview`
    (counts only, written to `crm_meta/amo_import.preview`) and `/run`
    (background, progress in `crm_meta/amo_import`). Open deals (all
    statuses but 142/143) with main contact name/phone, stage → ERP status,
    responsible → staff by `amo_user_id`, custom fields by name, Cyrillic →
    Latin (`latin`), price, tags; open amoCRM tasks → lead_tasks; Dizayn /
    Ishlab chiqarish deals matched to the phone's ERP order. Leads keep
    `amo_id` + `amo_ids` (other deals of the same phone joined to it), so
    pressing again adds only new deals. A phone with an open ERP lead →
    linked, blanks filled. `isOldLead` and `callLeads.pickOpenLead` treat
    `amo_id` leads as current although created before CRM_START. amoCRM is
    never written to. `amocrm.js importApi()` exposes pageAll/loadMeta.
  - **Managers switch:** `crm_settings/main.open_to_managers` (rules: staff
    read, admin write; `crm/crmOpen.ts`), the owner's button «Managerlar:
    yopiq/ochiq» under «Fon». On → managers get SalesShell with their own
    leads/tasks/calls; Tahlil shows them only «ERP tahlili» and «amoCRM
    hisobotlari»; `/leads/:id` lets them in. Default OFF.
- **Step 5 — built 2026-11-26** (owner: «5-qadamni boshla»): the main
  system switch, `crm_settings/main.task_source` ("amo" default | "erp"),
  set on Tahlil → «amoCRM → ERP» (owner only, `crm/SwitchCard.tsx`: the
  switch + this month's tasks side by side — amoCRM vs ERP on time / late /
  no-task, ERP open leads — for the parallel week).
  - `meta-webhook/erpTasks.js`: every 30 min `erp_tasks/{YYYY-MM}_{email}`
    (same shape as amo_tasks; rules like amo_tasks). A task counts in its
    deadline's month: done by it = on time; done later or open past it =
    late; `missed` (set when a task whose day has come is moved to a later
    day — `missedOnMove`, in the app's `moveLeadTask` and the Telegram
    +1 soat/Ertaga) keeps it late in that month. No-task = open lead (not
    lost, no order, manual stage) without an open task.
  - When "erp": KPI's task condition reads erp_tasks (`useKpiMonth`
    `taskSource`; labels «ERP zadachalar»); erpTasks.js sends 09:00 tasks
    (+ overdue + no-task leads with ERP links), 10:00 no-task + 3-day stale
    leads (admins a line each), 15:00 still no task, 18:00 left today (18:05
    admins) — to staff with `bot_tasks.amo` (Xodimlar label now «Kunlik
    eslatmalar (amoCRM / ERP)»); sent days in `crm_meta/erp_messages`;
    10:00/15:00 skip Sundays and holidays. amocrm.js then sends none of its
    own (remind, dealAlerts, postpone notices — `erpIsMain`). amoCRM sync
    and its data keep running; switching back is one click.
- **Step 6 — built 2026-11-26** (owner: «6 qadamni boshla»): the amoCRM
  sync can be switched off — `crm_settings/main.amo_sync` (on unless
  false), the button «amoCRM'ni o'chirish / Qayta yoqish» on Tahlil →
  «amoCRM → ERP», allowed only once task_source = "erp" (going back to
  amoCRM as main turns the sync on again). Off → amocrm.js `tick` returns
  at once (nothing read or sent; amo_* docs stay as history; Tahlil badge
  «amoCRM arxivi»). The ERP then sends what amocrm.js did
  (`meta-webhook/erpDaily.js`, only while the sync is off): a missed
  incoming call (`calls`) not followed up in 15 min → the lead's manager
  (else the managers' group, else admins) with the lead link, edited
  «✅ Javob qaytarildi …» when a later call to the number appears, an hour
  on → admins once; 09:30 sellers with calls in 14 days but none today →
  admins (not Sundays/holidays/leave); 19:00 the day (calls, 30 s+ talks,
  talk time, first–last per seller, new leads, missed left) and the leads
  lost today by reason/seller → admins. State in
  `crm_meta/erp_alerts_{day}`. `leads.lost_at` is now written by
  markCrmLost (older ones fall back to updated_at). staffbot's KPI answer
  and bonus.js read/say «zadachalar» from the main system.
  - **2026-12-01 — the ERP is the ONLY task system** (owner: «tizim
    vazifalar tekshiruvini faqat ERP bo'yicha olinsin, amo emas»; «19:00dan keyin»): from
    2026-12-01 19:00 Tashkent the code no longer reads `task_source` — useKpiMonth, staffbot, erpTasks
    `erpIsMain` and amocrm.js `erpIsMain` are fixed to the ERP; the
    SwitchCard shows «Asosiy tizim: ERP» with no way back; amoCRM sends no
    task reminders or deal alerts; the amoCRM sync itself still runs until
    the owner presses «amoCRM'ni o'chirish».
- **Main Bosh sahifa = the sales home — 2026-11-26** (owner: «sotuv
  bo'limida bosh sahifani olib tashlaymiz, bitta bosh sahifa bo'ladi»;
  «bu oy rejasi, aylanmasi, qarzdorlik qolsin, qolganlari shartmas»;
  «hammasi qo'shilsin» for the 4 recommendations). Sotuv bo'limi has no
  «Bosh sahifa» now (Lidlar · Zadachalar · Qo'ng'iroqlar · Tahlil; `/leads`
  opens Lidlar). `/dashboard`: compact mission banner, only Bu oy rejasi /
  aylanmasi (+ «Qoldi X · N ish kuni → kuniga ~Y», `managerHome.ts
  planLine/workDaysLeft`) / qarzdorlik, then `dashboard/SalesToday.tsx`
  (for admins or leads view; logic `src/lib/salesToday.ts`): Bugun / Kecha
  / Hafta; talk time vs `crm_settings/main.talk_target_min` (set on Tahlil
  → «amoCRM → ERP»); Kiruvchi and Chiquvchi — count + minutes talked
  (+ answered / missed); Eslatmalar = lead tasks (overdue first, then
  today, closable there); «Qaytarilmagan qo'ng'iroqlar» (missed, not
  called back — the seller's leads' or ownerless; tel: link);
  «Zadachasiz lidlar» (biggest first, opens the lead drawer); «Jamoada
  o'rningiz — bu hafta» from `sales_rank/{week}_{email}`
  (`meta-webhook/salesRank.js`, every 30 min: talk, ERP tasks done, sales
  by manager_name like KPI, places from Monday; rules: own doc, owner all).
  A seller sees their own (missed calls on their leads count to them); the
  owner sees the team + «Menejerlar — bugun» table (talk, target %, in/out
  with minutes, missed, done/left/overdue tasks, no-task leads, first call;
  a name opens that seller) and can pick one seller. ManagerHome.tsx was
  removed. `talkLabel` now says «2 soat 14 daq».
  - **2026-11-27** (owner: «bularni olib tashla», then chose «faqat olib
    tashla» over a new-blocks mockup he disliked): the Eslatmalar list,
    «Qaytarilmagan qo'ng'iroqlar», «Zadachasiz lidlar» and «Jamoada
    o'rningiz» are off the Bosh sahifa; it keeps talk time + in/out calls
    and the owner's team table.
- **Jarayon, calm amoCRM-like board — 2026-11-28** (owner, with amoCRM and
  ERP screenshots: «bizda ranglar juda ko'p, ko'zga noqulay; amoda
  minimalizm; tepada bugungi zadacha, o'tib ketganlar — belgisa chiqadi;
  mijoz kartasi kattaroq»; mockup approved, «avval manga adminga
  ko'rinsin»). `crm/MinimalBoard.tsx` — admins first, everyone from 28.11
  19:00 (owner: «managerlarga 19:00dan keyin och»; LeadsBoard hands
  `view === "board"` to it — the old board code is only the tasks view now):
  one plain dark ground (`main.vt-page.mb-solid`, the «Fon» picture is not
  used while it is open), a top bar (search, manager, N lid: sum, Yangi
  lid), the amoCRM-like strip — Bugungi zadachalar / Zadachasiz / Muddati
  o'tgan / Yangi bugun·kecha / Prognoz (Dizayn/avans) — whose numbers count
  LEADS and are filters (`src/lib/boardFilters.ts` `boardCounts`/`passes`;
  chip «Ko'rsatilmoqda … ✕»), 300 px columns with a thin stage line, bigger
  cards (name, date `cardDate`, blue brand · LID, tags, task dot + label,
  initials or «✓ Qabul qildim»; «Yangi» cards show Ism / Nechta / Mahsulot /
  Telefon / Manba). Drag, «Yo'qotildi» drop and the modals as before.
- **Unclaimed leads out of the seller's numbers — 2026-12-08** (owner, with a
  manager's Jarayon showing «Zadachasiz 13» = the 13 new leads nobody took:
  «managerga faqat o'zining danniylarini ko'rsat … zadachasi qolmadimi, nol
  tursin, yangini qabul qilsa keyin chiqsin»). A new lead's first task is
  made unassigned (`leads.startLead`), and a seller can't read nobody's
  tasks, so the card said «Zadacha yo'q». Now `BoardRow.owned` (assigned):
  unowned rows count in no strip number but «Qabul qilinmagan» (shown when
  > 0; also a filter), the «N lid: sum» and Prognoz count owned leads only,
  and the card reads «Qabul qilinmagan · 25 daq oldin» (blue,
  `boardFilters.agoLabel`). They still show in «Yangi» to be claimed.
- **Lead tasks follow the mas'ul — 2026-12-08** (owner, LID-553: the admin
  saw Muhammadali's overdue 26.11 task on a lead now Nuriddin's, which the
  seller couldn't see; «manager zadachani o'zgartirsa adminda ham o'zgarsin»;
  approved «HA BOSHLA»). Rule (`src/lib/taskOwner.ts ownerFixes` = server
  `erpTasks.tasksOffOwner`): an open task on a lead with a mas'ul (not lost),
  held by someone else or nobody → moves to the mas'ul (`reassigned_from/at`);
  an overdue one → today 18:00 (tomorrow 10:00 after 18:00) with `missed`,
  `late_alerted`, `reminded` cleared — not late for the new owner; overdue
  AND the mas'ul already has an open task there → cancelled «Bekor: mas'ul
  o'zgardi». The lead card's save does it on a Mas'ul change
  (`crmService.reassignLeadTasks`, timeline «Mas'ul o'zgardi: X → Y, N ta
  zadacha o'tkazildi»); the server sweeps every 30 min (tasks the changer
  couldn't see; timeline «🔁 …», actor «Tizim»). `crm-check.yml` prints
  «open tasks not with the lead's mas'ul» and the moved/cancelled counts.
  **2026-12-09** (owner, LID-1064 in the admin view: an overdue «Yangi lid —
  qo'ng'iroq qiling» the seller never saw — the web «Qabul qildim» couldn't
  take the lead's unassigned first task, a seller can't read nobody's tasks):
  `useCrm` shows an open task on a lead with a mas'ul only when the mas'ul
  holds it (`taskOwner.shownTask`/`ownersOf`) — the admin sees what the
  seller sees; the rules let leads viewers read nobody's tasks
  (`assigned_to_email == ''`), and `claimLead` also takes them
  (`listWhere` assigned_to_email == ""). `lead-why.yml` (read only, input
  LID) prints one lead's tasks/timeline (staff names only, masked) and who
  holds the overdue tasks.
- **Sotuv bo'limi: a manager sees only their own — 2026-11-26** (owner:
  «sotuv bo'limida faqat bitta manager o'zini ma'lumotlari o'ziga
  ko'rinsin»): `useCrm` gives non-admins only their leads + untaken new ones
  (`visibleToManager`, to claim with «Qabul qildim»); no seller picker on
  the board; the lead card says «boshqa menejerga biriktirilgan» for
  another's lead; Qo'ng'iroqlar shows only their calls + missed calls on
  their leads or nobody's (`CallsLog me/leads`); the home page's missed
  list skips leads they can't see; the new-lead duplicate warning names only
  the other lead's manager. This is in the app — the Firestore rules still
  let leads viewers read all leads (needed for LID numbers and the phone
  duplicate check); a rules-level lock would need server endpoints for those.
- **Kontaktlar — 2026-11-26** (owner: «ishxona nomerlari, shaxsiy
  kontaktlarni kirgizib qo'ysak, u nomerlar zadacha yoki yangi lidlarga
  tushmasin»; «manager ham qo'shsa bo'lsin»; menu Lidlar · Zadachalar ·
  Qo'ng'iroqlar · Tahlil · Kontaktlar): `crm_contacts/{id}` {name, phone,
  digits (last 9), type office|staff|supplier|personal, note, added_by_*,
  calls_count, last_call_at}; rules: leads viewers read, leads editors add
  as themselves, the adder or an admin edits/deletes. `src/lib/contacts.ts`
  (index, `contactOfCall`, `salesCalls`, `contactProblem`),
  `crm/useContacts.ts`, `crm/ContactsPage.tsx` (list, type chips, search,
  `ContactModal`; saving closes open leads with that number as lost
  «Kontakt (lid emas)» where the rules allow). Server `meta-webhook/
  contacts.js` (cached 2 min): `handleCallFinish` opens/touches no lead for
  a contact's call (no task, no task closing), writes `calls.contact` and
  bumps the contact's calls_count; erpDaily (missed / 09:30 / 19:00) and
  salesRank leave contacts' calls out. In the app: Qo'ng'iroqlar shows
  «📇 Name · type · kontakt», keeps them out of the tiles and «qayta
  qo'ng'iroq qiling», and has «📇 Kontaktga qo'shish» on other numbers;
  Bosh sahifa's Bugungi sotuv counts no contact calls (talk time included).
- **Sotuv bo'limi → Sozlamalar — 2026-11-26** (admins; owner: «etablarni
  almashtira olishim kerak, nomlarini; qo'ng'iroqlar, zadachalar nomini ham;
  kontaktlardagi turlarni ham nomini o'zgartirish, qo'shish»):
  `crm/CrmSettings.tsx` saves `crm_settings/main` {stages [{key,label,
  color}], sections {lidlar…sozlamalar}, task_types [{key,label,icon}],
  contact_types [...]}; `src/lib/crmSettings.ts applyCrmSettings` (run by
  `useCrm` on every change; `settingsVersion` re-renders) rewrites in place
  `CRM_COLUMNS`/`MANUAL_COLUMNS` (`applyStages`: «new» first, built-in
  manual stages always kept, added ones `st_*` anywhere after it; advance /
  production / delivered last — names and colours only), `CRM_TASK_TYPES`
  (`applyTaskTypes`), `CONTACT_TYPES` (`applyContactTypes`) and the section
  names (`sectionLabel`, used by the menu and the page titles).
  `CrmColumn` is now a string; `columnOf` takes any manual stage, sends a
  removed stage's leftovers to «accepted»; `moveToColumn` uses
  MANUAL_COLUMNS. Built-in stages/types are renamed, not removed; removing an
  added stage asks where its leads go (moved on save). Server: erpTasks
  `needsTask` = not lost, no order, not a later status (so added stages
  count); task names in Telegram follow `task_types` (`leadTaskBot
  setTaskTypes/typeInfo`, refreshed by erpTasks each minute).
- **Managers' group + lead message format — 2026-11-26** (owner: «alohida
  managerlar bor guruh ochaman, lidni o'sha yerga ham umumiy guruhga ham
  yuborsin»; «formada qanday to'ldirilsa shunday jo'natsin», with an
  example). `telegram_config/main.sales_group {chat_id, title}`, linked with
  `/ulash_sotuv CODE` (same one-time code as /ulash; Sozlamalar → Telegram
  guruh → «Managerlar guruhi», «Uzish» = `/webhooks/tg-group/unlink-sales`).
  It is NOT a work chat (no Hisobchi there). `groups.salesTargets()` = Sotuv
  topic + managers' group; `leadClaim.announce` posts to both,
  `toManagers` for Instagram/site leads, every copy kept in
  `lead_posts/{leadId}` and edited on «Qabul qildim» (captions too). Meta
  form leads now read: «🧾 Nomi: form / 📝 Ma'lumotlar: each answer as
  filled (labels and choice texts from the form's questions, cached) /
  ℹ️ Manba: Instagram|Facebook / 📆 Sana / 📣 Reklama / 🆔 LID» —
  `meta-webhook/leadText.js metaLeadText`.
- **Lead portrait from the Meta form — 2026-11-26** (owner: «amoCRM'da mijoz
  portretida ismi, soni, qayerdanligi turibdi, sandagida faqat nomeri»):
  `leadText.js leadFields` keeps every answer as filled in
  `leads.form_answers [{label, value}]` (card block «Formada to'ldirgani»)
  and fills the card's fields by the question's key/label (Latin or
  Cyrillic): name (custom «Ismi» too), phone, brand, address (+ region from
  the town, `regionOf`), industry, product (`interested_product_name` +
  matching `product_types`), `quantity` («Nechta», new card field, shown on
  board cards). Older form leads: `meta-webhook/leadPortrait.js` runs once
  90 s after the server starts (owner approved): reads each `meta_leads` doc
  back from Meta, matches the ERP lead (`meta_leads.lead_id`, now written on
  ingest, else phone among form leads), fills blanks only; counts in
  `crm_meta/portrait_backfill` (delete `done_at` to run it again).
- **Mijozlar bazasi — 2026-11-26** (owner: «yopilgan, qimmat degan hamma
  lidlar to'planadigan baza, kontaktlardan pastda; amodagi eski hamma
  ma'lumotni ol (3000+)»; «managerlar ham umumiyni ko'ra olsin — boshqa
  manager gaplashgan bo'lsa tarix ko'rinishi kerak»). `crm_base/{last 9
  digits}` = one customer with every closed deal (`deals[]`: source amo|erp,
  won|lost, reason (Latin), group as amoLost, closed_at, manager, product,
  price, comment) + `last`, `lost`, `won`, `sum`, `reopened`.
  `meta-webhook/crmBase.js`: owner-only `/webhooks/crm/amo-base/preview|run`
  (amoCRM's 142/143 deals with contacts; progress `crm_meta/amo_base`;
  merges by key, re-run adds only new) and every 30 min the ERP's lost leads
  (not «Kontakt (lid emas)»). Rules: leads viewers read; people update only
  `reopened`. Page Sotuv bo'limi → «Mijozlar bazasi» (`?v=baza`,
  `crm/BasePage.tsx`, logic `src/lib/crmBase.ts`, read once per 5 min by
  `useBase`): tiles by group, filters, Excel (CSV), expandable history,
  «Qayta ishlash» (`crmService.reopenFromBase`: new lead «Qabul qilindi»,
  source «Mijozlar bazasi», «Qayta aloqa» task in 30 min, or the open lead
  of that phone); admins pick «Kimga beriladi» and give many at once. Lead
  card: «📚 Oldin N marta murojaat qilgan» (`useBaseOf`, own deal hidden).
  First import run by the owner 2026-11-26.
  - **Full customer card (2026-11-26, «polni ma'lumotlari bilan, audio
    qo'ng'iroqlari bilan»):** the import also reads every amoCRM call note
    (leads + contacts, call_in/call_out, matched by `params.phone`, else the
    deal's/contact's phone; deduped by `params.uniq`) → `crm_base.calls`
    (≤150: at, dir, sec, who, link = Mois Zvonki recording, src), the deals'
    «common» notes → `notes` (≤60), every filled field → `deals[].fields`,
    tags → `deals[].tags`; `calls_count`, `talk_sec`. Preview runs in the
    background too (`previewing`). `crm/CustomerPanel.tsx` (right panel over
    the base and from the lead card's «To'liq tarix»): tabs Qo'ng'iroqlar
    (amoCRM's + the ERP's own `calls` of that phone, `mergeCalls`,
    `phoneForms`; ▶ audio) · Bitimlar (all fields, tags) · Izohlar. Old
    recordings may be gone from Mois Zvonki.
    Notes are read per deal/contact (`filter[entity_id][]`, 50 a request):
    reading the whole notes list stopped at 17.09. Real after the re-run
    (2026-11-26 18:24): 17 265 calls (8 559 with a recording) → 3 248 of
    3 450 customers have calls; 358 notes; recordings from 14.05 to today
    open (HTTP 206 audio).
- **ERP'ga o'tish (switchover) — built 2026-11-26** (owner: «25 kundagi
  yangi lidlardan boshqa eski lidlarni yop; ertadan managerlar ERP bo'yicha
  ishlaydi; amodan hamma zadachalarni ko'chir — Muhammadiyor, Nuriddin»).
  `meta-webhook/switchover.js`, owner-only `/webhooks/crm/switchover/
  preview|run` (body `{day}`, default 2026-11-25 = cut-off at 00:00
  Tashkent), card on Lidlar (`crm/SwitchoverCard.tsx`), state in
  `crm_meta/switchover`. Every open amoCRM task on an OPEN deal → an ERP
  lead_task (`amo_task_id`; the task's amoCRM user → staff by amo_user_id)
  on the deal's ERP lead (amo_id/amo_ids, else the phone's open lead, else a
  new lead from the deal; a lost one is reopened); tasks the first import
  copied (same lead + due day + time) are not doubled. Then every other
  open ERP lead created before the cut-off with no order is closed: lost
  «Eski lid (ERP'ga o'tish)», `lost_at`; its open tasks → done +
  `cancelled: true` (erpTasks, salesRank and crmDash skip them). Closed
  leads flow into Mijozlar bazasi (a phone that still has an open lead is
  left out — `crmBase.syncErp` `active`).
  - **Run 2026-11-26 ~17:00** — together with «amoCRM'dan ko'chirish» at
    the same moment, so doubles were made; a second run closed most. Then
    `crm-fix.yml` (writer, owner: «ha, uchalasini qil»; preview/apply,
    counts only, logged in `data_fixes`): Jamila's (Maryam's old amoCRM
    «Menejer 2») 161 open leads + 162 tasks shared Muhammaddiyor 81 /
    Nuriddin 80; 74 ownerless tasks → the lead's manager (7 left, lead
    has nobody); 8 double leads closed «Takror lid (birlashtirildi)»; 2
    double + 1 orphan task cancelled. Before the fix: 513 open leads (460
    from amoCRM with tasks, 53 from 25.11), 647 open tasks (214 overdue),
    753 old leads closed. `crm-check.yml` (read only) prints these counts.
  - **Then (owner, 26.11 evening: «jamiladagi hamma zadachalarni yangi
    lidga o'tkaz, ertaga obrabotka» → chose «Yangi + mas'ulsiz»):**
    `crm-jamila-new.yml` (writer) put those 160 still-open leads back to
    «Yangi» with nobody on them (managers take them with «Qabul qildim»)
    and moved their 182 open tasks to 2026-11-27 10:00, unassigned (they
    follow whoever claims the lead).
- **«Yangi buyurtma» tabrigi — built 2026-11-27** (owner: lid → buyurtma
  bo'lganda 3–4 s ovoz, «Tabriklayman, Muhammadiyor! … KPI», boshqalarga
  «Muhammadiyor buyurtma oldi»; chose sound 3 and «KPI bo'yicha ol»).
  `src/lib/celebrate.ts` (`shouldCelebrate`: a new order saved for real,
  or a draft — e.g. from a lead — made real, total > 0; `kpiBonus`),
  `src/lib/celebrateService.ts announceOrder` (called by OrderWizard after
  save): a seller (staff with report_manager_id) gets the dialog with the
  KPI part (rate as the KPI page: month → manager → kpi_settings, 7.5 now);
  every save writes `celebrations/{id}` (rules: staff read, create as
  themselves) → `src/components/Celebration.tsx` (in Layout) shows others a
  6 s toast. Sound `public/yangi-buyurtma.mp3` (made by us: arpeggio +
  applause, 3.8 s); confetti `.vp-confetti` (off with «no-motion»).
  **2026-11-27** (owner: «man kirgizsam ham ko'rinsin, admin bo'lsam ham»):
  whoever saves gets the dialog — an admin sees «Tabriklaymiz! X yangi
  buyurtma oldi» + X's KPI part; the order's manager is found by
  manager_name (`orderManagerOf`); `celebrations` rows now carry
  `manager_id`, `kpi`, `rate_pct`, and that manager gets the full
  «Tabriklayman» dialog with the sound even when someone else typed it.
  **2026-11-30 fix** (owner: «har safar boshqattan kirilsa qayta chiqyapti»):
  toasts came back on every visit — a computer with a wrong clock/time zone
  stamps `created_at` hours ahead, so «since I opened the page» held for
  hours. Now `firestoreDb.subscribeNewSince` (last 12 h; skips cache
  answers and the first server answer, then only `added` changes) — each
  celebration pops up once, for orders added while the page is open. It
  listens with `includeMetadataChanges: true`: with the persistent cache the
  «now from the server» answer is metadata only and otherwise never arrives
  (the first real order was swallowed — owner: «zakaz kirgizdim, managerlarda
  ko'rinmadi», fixed the same day).
- **Qo'ng'iroqcha (orders bell) — built 2026-11-30** (owner: «shuni bossak
  bir kunlik hamma managerlarni zakazi ko'rinib, animatsiya bilan
  qo'ng'iroqchadan chiqib, qaytib kirsin»; animation video approved; admin
  at once, managers with the 19:00 release). `components/layout/
  OrdersBell.tsx` replaces the top bar's dummy bell: reads `celebrations`
  (staff read; one row per new real order) from Tashkent midnight
  (`src/lib/orderBell.ts`: `bellSince`, `todayRows`, `bellSummary`,
  `bellManagers`, `unseenCount`, `shortSum`); the panel (Bugungi
  buyurtmalar: count + sum, manager chips, rows: manager, customer · order
  no., sum, time; a row opens `/orders/{id}`) grows out of the bell and
  shrinks back (index.css `.bell-open/.bell-closing`, rows `.bell-item`).
  Red number = today's orders by others not yet seen (localStorage
  `vp_bell_seen_{email}`), cleared on open. Celebration toasts now fly
  into the bell after 4 s (`.toast-fly`, `[data-bell]`) and fire
  `vp:bell-in` → the bell rings (`.bell-ring`, `.badge-bump`). Orders
  entered before 27.11 (no celebrations row) and cancelled later still
  show — the list is «what was taken today».
- **«Admin buyurtmalari hammaga ko'rinsin» — 2026-12-15** (owner: «admin
  zakazi umumiyga ko'rishni yoqish o'chirish tugmasi»; chose «admin o'zi
  olgani» and Sozlamalar): Sozlamalar → Bildirishnomalar, owner only (admin,
  not a manager account) → `crm_settings/main.admin_orders_public` (missing =
  on). celebrations rows get `admin_own` (an admin saved it and it has no
  seller — `celebrateService`); off → the team gets no toast and no bell line
  for them (`celebrate.hiddenFromTeam`, `lib/adminOrders.ts`; older rows: no
  manager_id = admin's). An order the owner types for a seller stays visible.
  UI only — celebrations stay readable by staff in the rules.
  **2026-12-21** (owner: «shu joyda admin zakazi ko'rinsin ko'rinmasin
  pitichka tursin»): the same switch as a checkbox in the bell panel's
  header, owner only — «Mening zakazlarim xodimlarga ko'rinsin»
  (`OrdersBell.tsx` → `setAdminOrdersPublic`).
- **Tannarx taqsimoti — 2026-12-18** (owner, on Moliya's «Xarajatlar»:
  «tannarx kimlarga qanchadan bo'lindi bilishimiz kerak»; mockup approved
  «Boshla»). Real check first (`cost-split.yml`, read only): costs were
  split only by the line's «Ishlab chiqaruvchi» (Dec 1–18: 137.0 mln —
  Vodiy Print 88.7 / Kans Print 35.4 / Boshqa 12.9); nothing tied a cost to
  the 9 suppliers in `production_companies`; «Ta'minotchiga to'lov» expenses
  exist only for September (7 suppliers, 42.2 mln). Built:
  - Marja → column «Kimga» (`VendorSelect`; needs a cost first; «＋ Yangi
    ta'minotchi» for admins) → `order_costs.vendor_id/vendor_name`
    (`MarginRow.vendorId/vendorName`; a cost re-save keeps it); filter
    «Kimga yo'q»; `/margin?m=YYYY-MM&f=novendor` opens it.
  - Moliya → «Tannarx taqsimoti» (`finance/CostSplitPanel.tsx`, logic
    `src/lib/costSplit.ts`), above «Xarajatlar», admin (canViewMargin) only:
    the period's costed lines by Kimga / Ishlab chiqaruvchi / Mahsulot
    (category) / Menejer; tiles; bars; a row opens its lines (VP link);
    Kimga tab adds the period's «Ta'minotchiga to'lov» per supplier
    (To'landi, Qarzimiz = cost − paid, «+N oldindan» when paid more) and the
    «Belgilanmagan» warning with the link to Marja; CSV.
  - Older costs have no «Kimga» — they sit in «Belgilanmagan» until filled.
  - **Profit per group (2026-12-18**, owner: «kans printdan … nech pul foyda
    oldik»; mockup approved «Boshla»): every tab also shows Sotuv (the costed
    lines' share of the order total, after discount), Foyda = sotuv −
    tannarx, Marja %, Foyda ulushi, a cost|profit bar, tiles Sotuv / Tannarx /
    Yalpi foyda / O'rtacha marja; expanded lines show sotuv/tannarx/foyda/
    marja; CSV too. Real Dec 1–18: Vodiy Print 149.1 → 59.0 (39.5%), Kans
    Print 56.9 → 21.6 (37.9%), Boshqa 19.9 → 6.9 (34.9%); every Sep–Dec line
    has a cost (`cost-split.yml` «PROFIT» block).
- **Ta'minotchilar hisobi, month by month — 2026-12-20** (owner, the
  panel full of «0 so'm» rows: «har oyniki chiqib turishi kerak, eski
  kiritilganlar ham chiqib qolyapti»; mockup approved «Boshla»).
  `suppliers-check.yml` (read only) first: 21 suppliers (9 from Sept, 12
  added 18–19.12 via Marja «Kimga»), 0 invoices ever, payments Sept 42.2 mln
  (7) + Dec 49.8 mln (4), 67 of 339 costs with «Kimga» (Dec 139.4 mln).
  `finance/SuppliersPanel.tsx` (logic `src/lib/supplierLedger.ts`): own
  month picker ‹ Oy › from `LEDGER_FROM` = 2026-12 (older costs have no
  «Kimga»; the constant moves it); per supplier Oy boshiga · Tannarx (Marja
  «Kimga» by the order's sale month + invoices) · To'landi («Ta'minotchiga
  to'lov» by date) · Qarzimiz (carries to the next month; «Avans» when paid
  ahead); suppliers with nothing up to the month hidden («Hammasini
  ko'rsatish»); internal ones left out; a row opens its costs (VP links),
  invoices and payments; CSV. Costs come from Finance's `allCostRows`
  (admin only — others see invoices only). Similar names (`similarVendors`:
  same words, or one name inside the other) → owner's «Birlashtirish»
  (`lib/vendorMerge.ts`: moves order_costs / expenses / supplier_invoices
  to the kept one, deletes the other). «Vodiyprint» is a supplier record
  (0.8 mln) — left as is; marking it internal hides it.
- **Harakat vaqti — 2026-12-19** (owner: «uzoq o'tirish chekishdan ham
  zararli … ish boshlangandan 1 soat o'tib, masalan 9:55 da ekran 5 minut
  to'liq bloklansin, «Muhammadiyor, harakatlanish vaqti»»; mockup approved
  «Boshla»). `src/components/MoveBreak.tsx` (in Layout; logic
  `src/lib/moveBreak.ts`): for the people ticked, at :minute of every
  working hour the ERP is covered for `duration` minutes (portal, top
  z-index, keys swallowed): icon, «Ism, Harakatlanish vaqti!», ring timer,
  4 tips, next time; a toast 1 minute before. Slots (`breakSlots`): ≥ 50 min
  after the person's workStart, ≥ 1 h of work after, never touching lunch
  (their schedule from `getWorkSchedule(email)`); not on off days or
  `holidays`. Time = the server's (HEAD `/` Date header offset), so a wrong
  computer clock doesn't move it. Settings `crm_settings/main.move_break
  {enabled, minute 55, duration 5, emails}` — OFF until the owner switches
  it on in Sozlamalar → Bildirishnomalar «🤸 Harakat vaqti»
  (`notifications/MoveBreakSettings.tsx`, owner only). Only the ERP tab is
  covered; calls are not detected (no call-start event).
  **Same day, v2** (owner: «ovoz maqul; ekran yumshoq chiqsin, iPhone
  stilda 2 soniyada; 3 minutga qo'ysam 10:57–11:00 bo'lsin»): the break
  always ENDS on the hour — `minute` = 60 − duration (settings card: a free
  1–30 minute box, no «Qachon»); first break ends ≥ 1 h after workStart.
  Sounds made by us: `public/harakat-start|tik|tik2|end.mp3` (start chime,
  a tick each of the last 10 s — higher for the last 3 — and an end chime;
  a refused autoplay is ignored). Last 10 s the ring and number turn amber.
  `.move-in` (2 s fade + card rising from scale 0.86 with blur) and
  `.move-out` (0.7 s) in index.css; off under «no-motion». `move-check.yml`
  (read only) prints the settings, each person's break times today and how
  many browsers asked the server clock.
  **2026-12-22, times picked by the owner** (owner, a «17:57 da ERP 3
  daqiqaga yopiladi» toast when work ends at 18:00: «o'zim qaysi vaqtda
  bloklanishini qo'yay»; mockup approved «Boshla»): `move_break.hours` = the
  hours a break ENDS at (chips 09:57–10:00 … 19:57–20:00 in the settings
  card; lunch chips greyed by the general schedule). Picked → only those, and
  only inside the person's work time (start ≤ break, end ≤ workEnd; 17:57–18:00
  allowed if picked), never on lunch. None picked = the old automatic rule.
  The card lists «Bugun kimda qachon» per ticked person (`daySchedule`,
  `onLunch` in moveBreak.ts); move-check.yml follows the same rule.
- **No «kechikdi» on finished orders — 2026-12-18** (owner, a column of
  «89 kun kechikdi» on delivered/closed orders: «tayyorga olsa ham doim
  kechikdi deb turadi»): `orderConstants.deadlineDone` (ready,
  ready_to_deliver, delivered, closed, cancelled) blanks the deadline
  countdown in Buyurtmalar (row + «kechikkan» stat), the order card / side
  panel, Qarzdorlik, Ishlab chiqarish (list + card) and Hisobot's late
  buckets; the assistant bot's «overdue» list uses the same set (chief.js
  already did). No finish date is stored, so «on time / late» after the
  fact is not shown.
- **Draft → real order splits too — 2026-12-02** (owner, with a lead's
  order holding 3 products under one number: «nega bitta id bo'ldi, alohida
  ajralmadi»): the wizard split one-order-per-product only for NEW orders;
  a draft (e.g. `leadConversion`'s) saved for real kept every product on
  one order. Now `orderSplit.splitsOnSave` also covers wasDraft && !asDraft:
  `splitDraft` keeps the draft's id + VP number on the first product, the
  rest become new orders; the first keeps the status-history entry.
- **Overdue tasks nobody owns — 2026-12-03** (owner: «muddati o'tgan 182
  ta deyapsan, kimda u»; crm-check, real): 474 open tasks, 180 overdue —
  179 «mas'ulsiz», 1 Muhammadaliy; 155 due 27.11 (Jamila's moved tasks);
  137 overdue sit on LOST leads (154 open tasks on closed leads in all):
  `markCrmLost` closes only the tasks the closer can see, and a manager
  can't read unassigned tasks (rules). App fix: `useCrm` hides tasks of
  lost leads; the tasks view's manager filter has «Mas'ulsiz». Owner
  approved both («Ikkalasini qil» / «HA»): `crm-task-cleanup.yml` (writer,
  preview/apply, counts only, `data_fixes`) ran 2026-12-03 — 142 tasks on
  closed leads cancelled; 25 nobody's tasks → the lead's manager; 18
  ownerless leads (+20 tasks) shared Muhammaddiyor 9 / Nuriddin 9; 39
  overdue moved to that day 18:00. `erpTasks.tasksOfClosedLeads`: every
  30 min the server cancels open tasks of lost leads («Bekor: lid
  yopilgan»).
- **Undefined fields — 2026-12-03** (owner, a lead card with «Function
  updateDoc() called with invalid data. Unsupported field value: undefined
  (customer_type)» when changing Mas'ul): the lead form sends every field,
  and a Meta form lead never had «Mijoz turi». `firestoreDb.updateOne` now
  drops undefined fields (`dropUndefined`) for every update.
- **«Vazifalar nega …%?» + late alerts — 2026-12-04** (owner, KPI card
  «Vazifalar 79% ✗»: «nega pastga tushganini aniq ko'rib turaylik … sababi
  yozilsin, kunligi … bot xabar bersin manga va managerga o'sha zahoti»;
  mockup approved «HA BOSHLA»):
  - `erpTasks.computeErpTasks` now also writes `late_list` (≤150: task,
    lead label, type, due, reason open | late_done | moved, done_at,
    late_min; `lateRow`) and `by_day {day: {due, late}}` on erp_tasks.
  - KPI → Batafsil and the manager's own KPI: `kpi/TaskWhy.tsx` (logic
    `src/lib/taskWhy.ts`): due / on time / late, «80% ga chiqish uchun
    keyingi N ta» (`onTimeToReach`) + the collect bonus, reason chips,
    per-day bars, the late tasks with reasons and lead links.
  - `meta-webhook/taskLate.js`, every minute 08:00–21:00: a task 30 min
    past its time and open (today's open tasks only), moved after its day
    came (`missed_at`), or done late (`completed_at`) — events of the last
    20 min, each once (`lead_tasks.late_alerted`, `late_kind`) — → the
    seller (Telegram, if `bot_tasks.tasks` or `amo`; the reminder buttons
    for open ones) with % before → after, the locked collect bonus, how
    many on time bring it back; → admins a line with the %. Exempt months
    say «istisno». leadTaskBot's own «muddati o'tdi» is skipped while it
    runs; `TASK_LATE_ALERTS=off` turns it off.
- **Ishlab chiqarish as a table — 2026-12-09** (owner: «zamonaviy,
  tushunarli … mijoz shaxsiy ma'lumotlari ishlab chiqarishga ko'rinishi
  shart emas … buyurtmalar paneli kabi ketma-ketlikda»; «mahsulot oniga Fayl
  ustuni», «iconlar shartmas, ko'k havola»; mockup approved «boshla»):
  `production/Production.tsx` + logic `src/lib/productionBoard.ts`
  (`prodCounts`, `tabCounts`, `prodVisible`, `dueText`, `byColor`). Tiles
  (Ishda · Kechikkan · Bugun/ertaga · Pechatnik biriktirilmagan (Textil
  only) · Sifat nazoratida · Tayyor) are filters; status tabs; category /
  company / printer (incl. «Biriktirilmagan») filters; search by ID or
  product. Table ID · Mahsulot · Fayl (plain blue links, «fayl yo'q» red) ·
  Soni · Kategoriya · Ishlab chiqaruvchi · Pechatnik (select, Textil only)
  · Muddat · Holat · Menejer, most urgent first; a row opens the right panel
  (product, colour/size groups, files, company/printer/status, Qabul
  qilindi / Tayyor bo'ldi, «Buyurtmani to'liq ochish» only with orders
  view). The page no longer reads customers or brands; the Pechatnik card
  shows no customer, phone or brand and no order link. Manager kept, ID
  opens the panel. **Brend column added the same day** (owner: «brend degan
  ustun ham qo'sh»): ID · Brend · Mahsulot …, from `brands` (production may
  read it); the panel shows the brand and «Brend logotipi» (logo_url);
  search covers the brand. The panel is sticky on computers (`xl:sticky xl:top-4`,
  own scroll) — owner: a row picked low in the list opened the panel at the
  top of the page, out of sight.
- **Dark mode — 2026-12-28** (owner, Marja screenshot: white tabs with white
  text, blank inputs): only the ink scale inverts; light tints, coloured
  text and borders now get dark values in one block of `src/index.css`
  («Tungi rejim»; `.force-light` excluded), and `tests/darkTheme.test.ts`
  fails when a new one is used without it. Never `dark:bg-ink-600+` (light
  in dark mode); window backdrops use `bg-slate-900/…`, not ink.
- **One font — 2026-12-09** (owner: «tizimdagi hamma shrift Inter qil»,
  «hamma joyi, raqamlari»): Tailwind `display` and `mono` are Inter too (the
  big numbers and headings used Manrope); AI Ofis css/canvas use Inter;
  the Manrope @font-face lines and `public/fonts/manrope-*` are gone. Keep
  every new screen, PDF and mockup in Inter.
- **Grouped numbers + «Qoldiqni qo'shish» — 2026-12-10** (owner: «ichidagi
  raqamlar 130 000, 13 000 000 shunaqa stilda ajrab tursin»; mockup approved
  with «qoldiqni qo'shish knopka qo'sh»): `components/ui/NumInput.tsx` (logic
  `src/lib/numInput.ts`: `cleanNumber`, `showNumber`, `caretAfter`) — a text
  field that groups digits while typing («1 360 000», caret kept), hands the
  page a plain number (`onValue(n, plain)`), `decimals` for «2,5», `hint`
  adds «1,36 mln so'm» (`format.sumHint`) from a million. Used for every sum
  and quantity (order lines, delivery, payments, discounts, expenses,
  suppliers, historical orders, plans, product tiers/costs, proposals, gift
  box/souvenir, warehouse, textile matrix, expense templates); the Marja cost
  box groups too. Percent, minutes, days and coordinates stay plain.
  `format.groupDigits` / `formatMoney` now group with a no-break space in
  every browser (the browser's "uz-UZ" gave «1,036,585» on some computers).
  To'lov qabul qilish: «Qoldiqni qo'shish · N so'm» fills the order's unpaid
  rest (computed fresh from its products and payments when the window opens).
- **First task of a new lead, counted fairly — 2026-12-11** (owner: «yangi
  lid tushdi, manager qabul qildi, nega kechikdi deb bot hisoblayapti»;
  mockup approved «HA HAMMASINI ADOLATLIK QIL»). Real December: 97 of 107
  first tasks «late» (61 leads came 19:00–09:00; median 18 h from lead to
  «Qabul qildim»); a claim kept the lead's time (lead + 15 min).
  `meta-webhook/firstTask.js` (= `src/lib/firstTask.ts`): working hours
  09:00–19:00, not Sunday, not a `holidays` date; `workDue` — startLead's
  first task and the missed-call call-back land inside them (a night lead →
  09:15 next work day); `takePatch` — a task taken by «Qabul qildim»
  (Telegram leadClaim.claim, web crmService.claimLead) or by an answered call
  (server.js accept branch, before the talk closes it) gets «now + 15 min»
  when earlier, late marks cleared (`retimed_at`). Unassigned tasks count in
  nobody's KPI. The watcher (every minute, working hours; only leads after
  `crm_meta/unclaimed.since`): a new lead nobody took for 30 working minutes
  → admins once («⏳ Lid 30 daqiqadan beri qabul qilinmadi», no customer
  name; `leads.unclaimed_alerted`) with «🔔 Sotuv guruhiga qayta eslatish»
  (`uc:{lead}`, admins only → re-announced with «Qabul qildim»).
  `UNCLAIMED_ALERTS=off` stops it. `first-task-fix.yml` (writer, preview/
  apply, counts, `data_fixes`): this month's late first tasks of managers →
  taken time + 15 min (`old_due` kept). `lead-why.yml` prints the first-task
  lateness counts.
  **2026-12-22** (owner: «lidni qabul qilsa … vazifalar foizi tushib
  ketyapti»; real: LID-1850 taken 14:49, due 15:04, done 15:05 = late; two
  leads taken in one minute; 29 Nuriddin / 22 Muhammaddiyor late first
  tasks in December; mockup approved «Boshla»): `takePatch` gives a taken
  task **now + 1 hour** (`CLAIM_MIN` 60; after hours → next work day
  10:00; `workDue(…, morning)`), and an outgoing call by the holder — even
  unanswered or under 30 s — closes the lead's open first task
  (`firstTasksDoneByCall`, server.js; result «📵 Qo'ng'iroq qilindi — javob
  bermadi», `done_by_call`) and, if nothing else is open, adds a call in 2 h
  (`leadTaskBot.nextCallSlot`). `first-task-fix.yml` v2 recounts this
  month's late first tasks with that rule (take + 1 h; a call after taking
  counts as done; `old_due`/`old_completed_at` kept) — applied 2026-12-22 (owner «Ha to'grila»): 52 late → 48 on time
  (28 by a call; Nuriddin 29/30, Muhammaddiyor 19/22), 4 still late;
  `data_fixes` kind first_task_fair_time_v2.
- **Managerlar statistikasi switch — 2026-12-11** (owner: «tepaga tumbler
  qo'y: umumiy belgilasam managerlarga umumiy ko'rinsin, o'chirsam faqat
  o'ziniki»; mockup approved «HA BOSHLA»; default not given → «Faqat
  o'zini»). Bosh sahifa → `dashboard/ManagerStatsPanel.tsx` (logic
  `src/lib/teamStats.ts`: `teamRows` — sums by manager_name, case-blind;
  leaves out managers with no plan and no sales (Jamila); `shownRows`).
  The owner (admin, not a manager account) sees everyone and the «Umumiy |
  Faqat o'zini» switch → `crm_settings/main.team_stats_public`. Sellers
  (staff with report_manager_id) now see the card: everyone + «Siz» on
  their row when public, else «Mening natijam» with only their row and
  «🔒 Boshqa managerlar natijasi yopiq».
- **Shared out leads nobody took — 2026-12-11** (owner: «BO'LIB BER»):
  `crm-share-unclaimed.yml` (writer, preview/apply, counts, `data_fixes`)
  gave the 10 open mas'ulsiz leads with an overdue task (8 «Noma'lum
  (qo'ng'iroq)» from the unlinked Mois Zvonki line «Администратор» …02 —
  62 calls in 7 days, nobody's — and 2 Instagram) in turn to Muhammaddiyor
  5 / Nuriddin 5, «Qabul qilindi», tasks → that day 18:00. Line …02 is
  …1302, a manager's personal number (owner, 2026-12-11) — see below.
- **Only work lines reach the ERP — 2026-12-11** (owner: «1302 managerni
  shaxsiy nomeri, 1302 orqali kelgan suhbatlar ERGA emas»; «hozircha
  myzvonkidan faqat 3377 8855 yozuvlari yetarlik»; …3377 = Nuriddin's
  «Menejer», …8855 = Muhammaddiyor's «Администратор»).
  `meta-webhook/callLines.js`: handleCallFinish drops a call.finish whose
  `src_number` doesn't end with a listed line — no lead, task, `calls` row,
  alert or stats; only counted in `crm_meta/call_lines_skipped.days.{day}.
  {last4}`. A call with no src_number is kept. List =
  `crm_settings/main.call_lines` (last 4 digits; missing = ["3377","8855"],
  [] = every line; cached 2 min), edited in Sotuv bo'limi → Sozlamalar
  «Mois Zvonki — ERP'ga tushadigan liniyalar» (`crmSettings.ts
  cleanCallLines/currentCallLines`). Older …1302 calls were left as they
  are. `mz-check.yml` prints the list and skipped counts. Owner «8TATANI
  YOP»: `crm-close-personal.yml` (writer, preview/apply) closes open
  Telefon leads whose every call is from …1302 as «Shaxsiy raqam (lid
  emas)» (crmBase leaves that reason out). Preview 2026-12-11: nothing left
  to close — the 8 shared leads were already closed by the managers as
  «Xato raqam»; …1302 had 377 calls in 60 days on 71 leads, 70 of them
  closed (29 «Eski lid», 25 «Xato raqam», 9 «Taxi» …) or ordered. Not applied.
- **Times in Tashkent time on every computer — 2026-12-12** (owner, a lead
  timeline showing 07:35 for Muhammadiyor's 09:35 call): the owner's
  computer is set to a UTC+3 zone with the clock moved by hand (its UTC is
  ~2 h ahead — the same cause as the 30.11 celebration bug).
  `format.formatDate/formatDateTime` now read Tashkent (UTC+5) whatever the
  computer's zone (tests run under TZ=Europe/Moscow too). Times the owner's
  browser itself stamps are still ~2 h ahead until Windows is set to
  «(UTC+05:00) Tashkent» with automatic time — told the owner.
- **A manager hands their lead on — 2026-12-12** (owner: «muhammadiyor
  gaplashgan lid nuridinga o'tib qolsa nuridin masulni o'zgartira oladigan
  qilish kerak, masulni o'zgartirib saqlashni»): the lead card's «Mas'ul»
  select shows for the owner on any lead and for a manager on their OWN
  lead (`LeadPage canAssign`; the rules already allowed it). A manager
  choosing someone else gets a confirm, then save → `reassignLeadTasks`
  (their open tasks follow; nobody's tasks follow by the server sweep) and
  the card says «✅ Lid X ga o'tkazildi» (the lead leaves their view).
- **Dependency security, step 1 — 2026-12-13** (owner: «xavfsizlikdan
  boshla»; GitHub said 163 alerts): `npm audit` before → site 20 (4
  critical, 9 high), functions 18 (2 critical, 4 high), server 8 moderate
  (needs firebase-admin 14, major). Done: `npm audit fix` (site + functions,
  no majors) and jspdf 2 → 4.2.1 (our use is only new jsPDF / addImage /
  addPage / save — smoke-tested). After: site 12 (2 critical + high are
  vite/vitest/tinypool = build/test tools only, not shipped; firebase 13
  and react-router 7 are majors — client-side, low real risk), functions 11
  moderate, 0 high. Left for later, one at a time with testing: firebase
  12 → 13, react-router 6 → 7, vite 5 → 8 + vitest 2 → 5, firebase-admin
  12 → 14 (server + functions).
- **No order without the customer's details — 2026-12-14** (owner, with
  Mijozlar showing «Noma'lum (qo'ng'iroq)» and «Avtokontakt +998…»
  customers: «buyurtma olindiga o'tkazayotganda mijoz to'liq malumoti
  yozilmasa o'tmasin, tepada malumotlar kiritilmadi chiqsin»; mockup
  approved «ha boshla»). `src/lib/leadReady.ts`: `isPlaceholderName`
  (empty, digits only, Noma'lum…, Avtokontakt/Автоконтакт, Без имени…),
  `leadMissing` = Ism (real), Telefon (9 digits), Viloyat, Mahsulot
  (product_types or interested_product_name); `LeadInfoError`.
  `convertLeadToCustomer` refuses without them (every path), and gives an
  existing placeholder-named customer of that phone the lead's name/region.
  Lead card: «Dizayn / avans» / «Yutildi → buyurtma» → red banner on top +
  red fields (`missing` state; green «to'ldirildi» once saved); boards
  (MinimalBoard, LeadsBoard) refuse the drop, say «LID-… o'tmadi — …» and
  open the card with the banner (`crm/fillRequest.ts`). Order wizard:
  `customerNameProblem` blocks a new order / draft made real for such a
  customer; CustomerStep has a red «Mijoz ismi…» box that renames it. The
  customer form refuses placeholder names. Existing such customers were not
  touched (asked the owner about a «ismi yo'q» filter — no answer yet).
- **Security headers + staff review — 2026-12-14** (owner: «ERP xavfsiz
  ishlayaptimi» → «ha boshla»): `deploy/nginx-security.conf` (HSTS 180 d,
  X-Frame-Options SAMEORIGIN, nosniff, Referrer-Policy) installed by
  deploy.yml as `/etc/nginx/snippets/vodiyprint-security.conf` and included
  in the server block and in every location with its own add_header (nginx
  drops inherited headers there) — tested with nginx 1.24 locally. No CSP
  yet (could break the app). `staff-check.yml` (read only): every staff
  record with role, position, edit modules, Telegram, last sign-in from
  Firebase Auth (emails masked) + sign-in accounts with no staff record.
  Told the owner: turn on 2-step sign-in for Google, Meta/BM and GitHub;
  remove ex-staff. Windsor.ai connector (Instagram @vodiyprint_uz, 30-day
  trial) was connected to Claude the same day — not part of the ERP.
  **New Meta BM (2026-12-14):** the Page stays in the old «Vodiy Print BM»
  (leads keep arriving), the NEW ad account is in a new BM, so the ERP's
  key (system user vodiy-erp, old BM) reads only the old account
  act_1821152105433074 (0 active campaigns, 0 $ in 7 days). Owner told to
  share the new ad account with the old BM (Assign partners, View
  performance) and assign it to vodiy-erp; then set `META_AD_ACCOUNT_ID`.
  `meta-check.yml` now lists every ad account the key sees (BM, 7-day spend).
  **Firebase review (2026-12-16**, owner: «firebase to'liq xavfsizmi»): login
  is e-mail + password and the rules trust `token.email` without
  `email_verified`, so if the console allows self sign-up a stranger could
  register a staff e-mail that has no account yet. Owner told to turn off
  Authentication → Settings → User actions «Enable create (sign-up)» /
  «Enable delete» (not confirmed yet). Rules: the own-e-mail docs
  (lesson_progress, push_subs/prefs/tests, push_meta/public, activity_daily)
  now need `isStaff()`, not just a signed-in account
  (`tests-rules/staffonly.rules.test.mjs`, 13 cases, emulator).
  Same day: an outsider sent the owner a video «kirib oldim» — the ERP
  menu with an empty Bosh sahifa. staff-check: 7 accounts, all staff, none
  new, no sign-in that day; the video's main card is not in our code and
  the menu (Marja/KPI/AI Ofis but no Sotuv bo'limi) fits no real account →
  an edited copy of the public page; Firestore gave it nothing. Server
  routes all check a token/secret. **App Check (owner «App Check qo'y»):**
  `src/lib/appCheck.ts` + `firebase.ts` start reCAPTCHA v3 App Check when
  a site key is set (Variable `VITE_RECAPTCHA_SITE_KEY`, else the constant
  `RECAPTCHA_SITE_KEY`; off on localhost); the corner badge is hidden and
  Login says «reCAPTCHA bilan himoyalangan». Off until the owner makes the
  key (google.com/recaptcha, v3, printvodiy.uz) and registers the web app
  in Firebase → App Check with the secret. Enforce Firestore/Auth only after
  a day of «verified» requests (yesterday's app has no App Check).
  **Sign-in outage 2026-12-16 evening** (owner changed Firebase Auth
  settings while following the security steps; the project is on Identity
  Platform now): 1) Password policy was «Require» → staff with old
  passwords got `auth/password-does-not-meet-requirements` — set to Notify
  (auth-check shows enforcementState OFF, min 6); 2) a **blocking function
  (Before sign in) pointed at our callable attendance function** → every
  sign-in failed with `auth/internal-error` «HTTP Cloud Function returned an
  error … Tizimga kirish talab qilinadi» — owner set both blocking triggers
  to None, sign-in works again. Login.tsx now shows the error code, Firebase's
  own text for unexpected errors, and plain hints for password policy / App
  Check / disabled e-mail sign-in; loginAlert reports unknown codes too.
  `auth-check.yml` (read only) prints the project's auth config (password
  policy, e-mail reCAPTCHA, MFA) and every account's state (masked).
  **Wrong sign-in alerts (owner: «kimdir kirmoqchi bo'lsa eslatma bersin,
  xato kod tersa»):** Login.tsx reports a failed sign-in (any auth/* code
  but network) to `POST /webhooks/login-fail` → `meta-webhook/
  loginAlert.js` → admins (not manager accounts) in Telegram: e-mail typed
  + whose (staff name or «xodim emas»), reason, Nth try from that IP today,
  IP (nginx X-Real-IP), browser · system, Tashkent time. No auth, so
  throttled in memory: per IP the 1st/3rd/10th/25th/every 50th try, ≤ 40 a
  day (+ one «to'xtatildi» note); nothing stored. Tries made straight
  against Firebase (not through our page) are not seen — App Check closes
  that once enforced.
  **2026-12-15:** Windsor (Claude only, not the ERP) shows the new account
  «ad account» act_29375376415460999 — ads there since 04.12 ($164.59 →
  222 form leads to 15.12, $0.74 a lead; old account $262.64 → 170, $1.54).
  The META_AD_ACCOUNT_ID secret is empty (deploy log: «ad account
  «…print ad account»»), so `metaToken.pickAdAccount` now takes the active
  account with the most spend in the last 7 days (insights.date_preset) —
  once the key can see the new account, the next deploy switches to it.
  **Done 2026-12-15 evening:** the owner shared the account with the old BM
  and vodiy-erp; the deploy log («Meta ad accounts: …3074 7d $0; …0999 7d
  $99.72») picked «ad account»; meta-check «← ERP o'qiyapti» on
  act_29375376415460999; 1 campaign active; month $166.31 · 225 leads ·
  $0.74 (Dec 1–3 old-account days stay in ads_days history). The first
  redeploy still took the old one (spend not read that time) — the log line
  now shows what the picker saw.
  **Ads money in dollars — 2026-12-15** (owner: «reklama accountdagi pul
  ma'lumotlari dollarda tursin» → «HA» to the plan): the Reklama page
  (cards, campaigns, «Har bir dollar qayerga ketdi» tree, placements,
  video, audience, hours), the 10:00 report, limit alerts and «Agent
  kuzatuvi» signals show `$` (`lib/ads.ts formatUsd/usdOfSom/limitsUsd`,
  `meta-webhook/adsMoney.js usdText/moneyText/limitsSom`; so'm ÷ the day's
  rate where only so'm is stored, the rows' own `usd` where kept). ERP money
  stays so'm: sales, paid, profit, revenue in the report; ROAS unchanged;
  CAC in $. Limits are typed in $ (`ads_settings.daily_limit_usd /
  monthly_limit_usd`, the so'm fields saved = $ × rate for older code;
  until saved they show so'm ÷ rate).
- **SMS through Mois Zvonki — built 2026-12-16** (owner: «SMS xizmatini
  ulashimiz kerak» → all four uses, «Mois Zvonki orqali»; mockup approved
  «Boshla»). An SMS goes from a manager's OWN phone (SIM) via the Mois
  Zvonki app: REST `calls.send_sms {to, text}` signed with THAT user's
  login + API key. `meta-webhook/sms.js` (+ `smsText.js` = `src/lib/sms.ts`):
  - keys: secret `MOIZVONKI_SMS_KEYS`, «3377=KEY» or «3377=login@x:KEY»
    per work line (newlines become commas in deploy.yml); the login, when not
    given, is learned from call webhooks (`webhook.user_login` →
    `crm_meta/mz_lines`). Sender = the lead's mas'ul's line / the order manager's
    (by first name) — owner 2026-12-16: «mas'ul kim belgilangan bo'lsa
    o'shandan ketsin» — else the caller's own (staff.phone's last 4); the
    modal names that phone (`/webhooks/sms/status?lead_id=` → `from`).
  - manual: lead card «✉️ SMS» (`crm/SmsModal.tsx`: ready texts with {Ism},
    own text, GSM/Unicode part counter, «Sizning telefoningizdan …»);
    `POST /webhooks/sms/send` (leads edit + own/unclaimed lead, or admin);
    timeline entry kind "sms" with `sms_text`/`sms_ok`.
  - automatic, each OFF until switched on in Sotuv bo'limi → Sozlamalar →
    «✉️ SMS» (`crm/SmsSettings.tsx`, `crm_settings/main.sms`), only
    09:00–19:00 work days: noanswer (outgoing call to an open lead not
    answered → from the calling line, once a day per lead, hooked in
    handleCallFinish); ready (order_status_history → «ready» after the
    switch was turned on, `crm_meta/sms.ready_since`; once per order); debt
    (delivered, unpaid, 3+ days, weekly, max 3, from 11:00). Every 5 min.
  - daily cap per phone (default 50, transaction in `sms_days/{day}`);
    contacts and staff numbers get no automatic SMS; `sms_log` (every SMS,
    ok/error), `sms_months/{month}` counts, `sms_state/{lead_|ord_}` marks —
    all admin-only by the catch-all rule. `GET /webhooks/sms/status`: the
    caller's line + today's count; admins every phone with a key check
    (`calls.get_sms_templates`, cached 10 min) and the month's counts.
  - Needs from the owner: each manager's Mois Zvonki API key (their
    cabinet → Настройки → Интеграция) in `MOIZVONKI_SMS_KEYS`; until then
    sending says «kalit qo'yilmagan». Keys put 2026-12-16 (one account,
    one admin key, logins per line — Menejer …3377 and Administrator
    …8855 both «OK» in mz-check); released to everyone the same day
    (promote.yml). First test: 5 SMS, all accepted by Mois Zvonki from
    Nuriddin's phone (the owner has no line → the lead's mas'ul's), the
    first arrived, 4 identical ones to one number in 4 min did not —
    phone/operator side. `sms-check.yml` (read only) prints the last 30.
  - **Templates (2026-12-18**, owner: «shablon qo'shish va saqlab qo'yish
    tugmasi»; mockup approved «Boshla»): SmsModal has «＋ Yangi shablon» and
    «💾 Shablon sifatida saqlash» (name ≤ 40, text ≤ 480, `templateProblem`);
    the lead's name in the text becomes {Ism} (`asTemplate`). «Faqat menga»
    → `sms_templates/{id}` {owner_email, label, text} (rules: only the owner
    of the template reads/edits, admin may read/delete;
    `tests-rules/smstemplates.rules.test.mjs`), chips «👤 …» with ✎/✕.
    «Hamma uchun» (owner only) → appended to `crm_settings/main.sms.templates`.
  - **Phone confirmation (owner «Ha, qo'sh»):** on start sms.js subscribes
    Mois Zvonki's `sms.message` webhook (with a key that works as admin;
    call hooks untouched) to the same /webhooks/moizvonki-calls URL;
    `onPhoneSms`: an outgoing SMS from an ERP line → our sms_log row to
    that number (same text, 2 days) gets `phone_at` and its timeline entry
    `sms_phone: "sent"` («✓ Telefon yubordi»); else a hand-sent SMS goes
    on the lead's timeline; an incoming one → «💬 Mijoz SMS yozdi» on the
    phone's lead (open first); lines not in call_lines and contacts are
    skipped. `flagLate` (in the 5-min tick): accepted 15+ min ago and no
    phone report → `sms_phone: "late"` («⚠ Telefondan ketmadi») — only
    while reports arrive (`crm_meta/sms.hook_seen_at` within 7 days). The
    phone app must have SMS recording («запись SMS») switched on.
- **«Buyurtma qabul qilindi» SMS — 2027-01-01** (owner: «manager zakaz
  kirgizsa managerni o'z nomeridan sms borsin … sozlamalardan tahrirlay»;
  mockup, then his text): auto kind `accepted` in `crm_settings/main.sms`
  (off until switched on; text editable with word buttons). Trigger: the
  `celebrations` row (one per save, all VP numbers; server createTime, not
  the client clock), 2+ min later, 09:00–21:00 any day, from the order
  manager's line, else `fallback_line` («Yubormaslik» by default — Muhammadali
  and Jamila have no line); the order gets `sms_accepted` {at, ok, line,
  error, phone}. Test SMS: `POST /webhooks/sms/test` (admin). With it a new
  real order (or draft made real) needs the ready DAY and HOUR
  (`deadline_time`, `lib/orderDeadline.ts`, 08:00–21:00 by half hours); a
  missing value drops that sentence from the SMS.
- **Leads locked in the database — 2026-12-14** (owner: «ha boshla» to the
  plan). Stage 1 (app + server): LID numbers from `counters/leads {n}`
  (`numbering.nextLeadNumber` transaction = max(counter, scan if allowed)+1;
  server `leads.nextLeadNumber` the same, `healLeadCounter` on start and
  every 10 min — bulk imports number by scanning); «is there a lead with
  this phone?» from the server `POST /webhooks/crm/phone-leads`
  (`meta-webhook/phoneLeads.js`, 30 s cache; customer name/brand only to
  whom may see the lead) via `src/lib/leadLookup.ts phoneLeads` (NewLeadModal
  duplicate warning, BasePage «Qayta ishlash», `reopenFromBase` now takes
  `byPhone`); `useCrm` gives managers two queries (assigned_to_email == me
  / == ''); LeadPage treats a refused lead as another manager's
  (`subscribeOne` onError). Stage 2 (rules, deployed the same night after
  the 19:00 release — everyone had the new app): `leads` read = admin, or
  leads view AND (assigned_to_email == me or == ''); `lead_activities` read
  = admin or the lead (get) is mine/unclaimed; `counters/leads` only goes
  up. Tested in the Firestore emulator (`tests-rules/leads.rules.test.mjs`,
  20 cases): `resource.data.get('assigned_to_email','')` in the leads rule
  let an UNFILTERED list through in the emulator — compare the field
  directly. Real 2026-12-14: counter 1267 = highest LID; every lead has the
  assigned_to_email field. 357 duplicate lead numbers (pairs; 355 from the
  amoCRM import; 294 lost, 58 open, 5 with an order) were fixed the same
  night by `lid-dedupe.yml` (writer, owner «Boshla»): the older lead of each
  pair kept its number, the other got LID-1268…1624 from the counter,
  `old_lead_number` kept, a «🔢 LID raqami yangilandi» timeline line; after:
  0 duplicates, counter 1626 = highest. `calls` and `crm_base` stay readable by all leads
  viewers (Mijozlar bazasi history is shared by the owner's choice).
- **Lavozim — 2026-12-01** (owner, with the «Hamma menejerlar» picker
  showing Dilmurodjon, Jamila and test: «ishlab chiqarish deb belgilanganda
  sotuv managerlariga oid ro'yxatda ularni ismi ko'rinmasin»): Xodimlar
  form «Lavozim» chips → `staff.position` (sales | production | designer |
  printer | other; `src/lib/staffPosition.ts`). `useCrm` sellers =
  `isSeller`: a set position must be «sales»; no position = the old rule
  (report_manager_id or leads edit). The staff table shows the position
  chip («lavozim?» when unset). The owner marks each person.
- **Darslik → «🎬 Video darslar» — built 2026-11-27** (owner: «darsliklar
  bo'limiga video dars joylamoqchiman»; chose YouTube over uploading):
  `/darslik/video` (`darslik/VideoPage.tsx`, logic `src/lib/videoLessons.ts`,
  link card on the Darslik page). `lesson_videos/{id}` {title, description,
  section (`VIDEO_SECTIONS`), url, youtube_id (`youtubeId` reads watch /
  youtu.be / shorts / embed / live links), order}; rules: staff read, admin
  write. Played inside the ERP via youtube-nocookie embed; the owner uploads
  them to YouTube as «Ro'yxatsiz» (Unlisted). «Ko'rdim» →
  `lesson_progress/{email}.videos.{id}`; admins see «Kim ko'rdi» (sellers =
  staff with report_manager_id).
- **Bosh sahifa by role — 2026-12-28** (owner: «bosh sahifa ma'lumotlari
  faqat umumiy manga ko'rinsin, ishlab chiqarishdagilarga 0, managerlarga
  faqat o'ziniki»; mockup approved «Boshla»). `src/lib/homeKind.ts`: admin
  who is not a manager account = company totals (as before); «Sotuv
  menejeri» (or, with no Lavozim, a Managerlar link) = only their own,
  whatever `orders_scope` says (team list only while «Umumiy» is on);
  everyone else = `dashboard/WorkHome.tsx`: Ishda / Kechikkan / Bugun-ertaga
  / Tayyor tiles and the 8 most urgent lines (production view; pechatnik
  only = own lines; neither = banner + Ish kunlari), no sums or customer
  names; tiles open `/production?f=…`. UI only — Buyurtmalar still shows
  sums to anyone with orders view.
- **Portfolio channel — 2026-12-28** (owner: «botdan yuborasan, tasdiqlasam
  ishga olasan, har kuni 17:30da video»; Telegram «Vodiy Print Portfolio»).
  `meta-webhook/portfolio.js`: at 17:30 the owner (admin, not a manager
  account) gets the next queued video with «✅ Kanalga chiqar / ⏭ Boshqasi /
  🗑 O'chirish»; only an approved one is posted; one waiting is asked again
  the next day. Queue `portfolio_queue`; videos from
  `meta-webhook/portfolio-media/` + `list.json` (1080p, caption) and from the
  owner's videos sent to the bot with a caption starting «portfolio»;
  `/video` = next one now. Linked by making the bot channel admin or
  forwarding a channel post. `PORTFOLIO=off`, `PORTFOLIO_TIME`. First two:
  vizitka, atlas lenta.
- **Still to build for sales control:** weekly ranking.
  Proposal tracking was dropped by the owner on 2026-11-04: «tijorat
  taklifi shart emas».
