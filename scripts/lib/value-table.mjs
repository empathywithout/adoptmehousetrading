// The value table at the top of the houses page (public/houses/index.html).
//
// People reach that page searching for house values, and it used to open on a
// grid of Bucks prices with nothing about what houses trade for. This puts the
// site's own numbers first: what live listings ask, and what the last
// confirmed trade was. Same rules as the house pages: asking ranges need
// MIN_ASKS_FOR_RANGE listings in one unit, units are never converted, and
// asking prices are never called values. With no data it returns "", so a
// build without a database ships the page without the table.

import { escapeHtml, itemsText, UNIT_LABELS } from "./cards.mjs";

const ROWS_SHOWN = 15;

const num = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function valueRows(houses, stats) {
  if (!stats?.ok) return [];
  return houses
    .map((house) => {
      const d = stats.byHouse?.[house.id];
      if (!d) return null;
      const ask = d.askStats?.[0] || null;
      const lastTrade = d.trades?.find((t) => t.items?.length) || null;
      if (!ask && !lastTrade) return null;
      return { house, ask, lastTrade, trades: d.tradeCount || 0, listings: d.listingCount || 0 };
    })
    .filter(Boolean)
    // Most evidence first.
    .sort((a, b) => b.trades - a.trades || b.listings - a.listings || a.house.name.localeCompare(b.house.name));
}

export function valueTableHtml(houses, stats, { asOf }) {
  const rows = valueRows(houses, stats);
  if (!rows.length) return "";
  const totalTrades = rows.reduce((n, r) => n + r.trades, 0);

  const body = rows.map((r, i) => {
    const unit = r.ask ? UNIT_LABELS[r.ask.unit] || r.ask.unit : "";
    const range = r.ask
      ? `<strong>${escapeHtml(`${num(r.ask.median)} ${unit}`)}</strong><span class="vt-sub">${escapeHtml(`${num(r.ask.min)} to ${num(r.ask.max)}, ${r.ask.n} listings`)}</span>`
      : `<span class="vt-none">Not enough listings</span>`;
    const traded = r.lastTrade
      ? `${escapeHtml(itemsText(r.lastTrade.items))}<span class="vt-sub">${r.trades} verified ${r.trades === 1 ? "trade" : "trades"}</span>`
      : `<span class="vt-none">None yet</span>`;
    return `<tr${i >= ROWS_SHOWN ? ` class="vt-extra" hidden` : ""}>
        <th scope="row"><a href="${r.house.id}.html">${escapeHtml(r.house.name)}</a></th>
        <td>${range}</td>
        <td>${traded}</td>
      </tr>`;
  }).join("\n      ");

  const more = rows.length > ROWS_SHOWN
    ? `<button type="button" class="btn" id="vt-more" style="margin-top:12px;">Show all ${rows.length} houses</button>
  <script>
    document.getElementById("vt-more").addEventListener("click", function () {
      document.querySelectorAll(".vt-extra").forEach(function (r) { r.hidden = false; });
      this.remove();
    });
  </script>`
    : "";

  return `
  <style>
  .vt-wrap { overflow-x:auto; border:1.5px solid var(--line); border-radius:12px; }
  .vt { width:100%; border-collapse:collapse; font-size:14px; }
  .vt th, .vt td { padding:10px 14px; text-align:left; vertical-align:top; border-top:1px solid var(--line); }
  .vt thead th { border-top:none; background:var(--surface); font-size:13px; white-space:nowrap; }
  .vt tbody th { font-weight:700; }
  .vt a { color:var(--accent); text-decoration:none; }
  .vt a:hover { text-decoration:underline; }
  .vt-sub { display:block; font-size:12px; color:var(--muted); margin-top:2px; }
  .vt-none { color:var(--muted); }
  @media (max-width:640px) { .vt { font-size:13px; } .vt th, .vt td { padding:9px 8px; overflow-wrap:anywhere; } .vt thead th { white-space:normal; overflow-wrap:normal; } }
  </style>
  <h2 style="margin:20px 0 6px;">What houses are trading for</h2>
  <p class="hint" style="margin-bottom:12px;">Asking prices come from live listings here, with joke prices left out. Last trade is what a house actually went for, confirmed by both players, from ${totalTrades} verified ${totalTrades === 1 ? "trade" : "trades"}. The build inside changes the price a lot, so use these as a starting point. As of ${escapeHtml(asOf)}.</p>
  <div class="vt-wrap"><table class="vt">
    <thead><tr><th scope="col">House</th><th scope="col">Middle asking price</th><th scope="col">Last verified trade</th></tr></thead>
    <tbody>
      ${body}
    </tbody>
  </table></div>
  ${more}
  <p class="sd-more" style="margin:14px 0 0;"><a href="../recent-trades.html">See every verified trade &rarr;</a></p>`;
}
