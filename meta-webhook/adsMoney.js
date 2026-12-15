// Ad money in dollars (2026-12-15, the owner: «reklama accountdagi pul
// ma'lumotlari dollarda tursin»). The ad account is in USD; the server still
// stores so'm (= $ × the day's Central Bank rate) next to the dollars, and
// ERP sales stay in so'm. These helpers turn ad money back into dollars for
// the Telegram texts, and read the limits the owner now types in dollars.

// «$1 234.56»
function usdText(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const [i, d] = Math.abs(v).toFixed(2).split(".");
  return `${v < 0 ? "−" : ""}$${Number(i).toLocaleString("ru-RU").replace(/\s/g, " ")}.${d}`;
}

// A so'm figure (dollars × rate) as dollars; so'm text when no rate is known.
function moneyText(som, rate) {
  if (Number(rate) > 0) return usdText((Number(som) || 0) / Number(rate));
  return `${Math.round(Number(som) || 0).toLocaleString("ru-RU").replace(/\s/g, " ")} so'm`;
}

// The limits in so'm for the checks: the dollar fields (× rate) when set,
// else the old so'm fields.
function limitsSom(cfg, rate) {
  const r = Number(rate) > 0 ? Number(rate) : Number(cfg && cfg.rate) || 0;
  const pick = (usd, som) => (Number(usd) > 0 && r > 0 ? Number(usd) * r : Number(som) || 0);
  return { daily: pick(cfg && cfg.daily_limit_usd, cfg && cfg.daily_limit), monthly: pick(cfg && cfg.monthly_limit_usd, cfg && cfg.monthly_limit) };
}

const somText = (n) => `${Math.round(Number(n) || 0).toLocaleString("ru-RU").replace(/\s/g, " ")} so'm`;

module.exports = { usdText, moneyText, limitsSom, somText };
