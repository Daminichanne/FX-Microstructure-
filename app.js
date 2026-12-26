let trendChartInstance = null;
let refreshTimer = null;
let lastRates = null;

const CURRENCIES = ["USD", "EUR", "GBP", "SGD"];
const SPREAD_EST = { USD: 0.0012, EUR: 0.0021, GBP: 0.0035, SGD: 0.0018 };
const DEPTH_EST = { USD: "3.36x", EUR: "3.03x", GBP: "2.48x", SGD: "2.81x" };
const BUY_RATIO = { USD: 62, EUR: 54, GBP: 58, SGD: 67 };

const MARKUP_CHANNELS = [
  { name: "Traditional Bank Wire", pct: 3.85 },
  { name: "International Credit Card", pct: 2.75 },
  { name: "Standard Remittance App", pct: 1.60 },
  { name: "UPI International (P2M)", pct: 0.65, best: true }
];

async function fetchLiveRates() {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/INR");
    if (!res.ok) throw new Error("Primary feed failed");
    const data = await res.json();
    if (data && data.result === "success" && data.rates) {
      return {
        source: "ExchangeRate-API (open live)",
        asOf: data.time_last_update_utc,
        rates: Object.fromEntries(CURRENCIES.map((c) => [c, 1 / data.rates[c]])),
        isFallback: false
      };
    }
    throw new Error("Invalid payload");
  } catch (_) {
    const res = await fetch("https://api.frankfurter.app/latest?from=INR&to=USD,EUR,GBP,SGD");
    if (!res.ok) throw new Error("Fallback feed failed");
    const data = await res.json();
    return {
      source: "Frankfurter (ECB reference)",
      asOf: data.date,
      rates: Object.fromEntries(CURRENCIES.map((c) => [c, 1 / data.rates[c]])),
      isFallback: true
    };
  }
}

function buildFallbackHistory(currency, spotRate) {
  const base = spotRate || { USD: 85.5, EUR: 92.0, GBP: 109.0, SGD: 63.5 }[currency] || 85.0;
  const rates = {};
  const end = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(end);
    d.setDate(end.getDate() - i);
    const key = d.toISOString().split("T")[0];
    const wave = Math.sin(i * 0.42) * 0.35 + Math.cos(i * 0.19) * 0.22;
    rates[key] = { INR: +(base + wave).toFixed(4) };
  }
  return { rates, isFallback: true };
}

async function fetch30DayHistory(currency, spotRate) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 30);
  const fmt = (d) => d.toISOString().split("T")[0];
  try {
    const res = await fetch(`https://api.frankfurter.app/${fmt(start)}..${fmt(end)}?from=${currency}&to=INR`);
    if (!res.ok) throw new Error("Historical fetch failed");
    const data = await res.json();
    if (!data || !data.rates || Object.keys(data.rates).length === 0) {
      throw new Error("Empty historical series");
    }
    return { rates: data.rates, isFallback: false };
  } catch (_) {
    return buildFallbackHistory(currency, spotRate);
  }
}

function updateMarkupBars() {
  const amount = Number(document.getElementById("amount-input").value) || 10000;
  document.getElementById("amt-label").textContent = `₹${amount.toLocaleString("en-IN")}`;
  const bestFee = Math.round(amount * 0.0065);
  document.getElementById("best-fee-inline").textContent = `₹${bestFee.toLocaleString("en-IN")}`;

  const container = document.getElementById("markup-bars");
  container.innerHTML = MARKUP_CHANNELS.map((ch) => {
    const fee = Math.round((amount * ch.pct) / 100);
    const width = Math.max(12, (ch.pct / 4.2) * 100);
    return `
      <div class="m-row ${ch.best ? "best-row" : ""}">
        <span>${ch.name}</span>
        <div class="m-track"><div class="m-fill" style="width:${width}%"></div></div>
        <span class="m-val">${ch.pct.toFixed(2)}% (₹${fee})</span>
      </div>
    `;
  }).join("");
}

function updateOrderBook(rates) {
  const tbody = document.getElementById("orderbook-body");
  tbody.innerHTML = CURRENCIES.map((c) => {
    const mid = rates[c];
    const half = SPREAD_EST[c] / 2;
    const bid = (mid - half).toFixed(4);
    const ask = (mid + half).toFixed(4);
    return `
      <tr>
        <td><strong>${c}/INR</strong></td>
        <td>${bid}</td>
        <td>${ask}</td>
        <td>${DEPTH_EST[c]}</td>
        <td><div class="pressure"><span class="buy" style="width:${BUY_RATIO[c]}%"></span></div></td>
      </tr>
    `;
  }).join("");
}

function updateLiquidityGauge(stdRatio) {
  const needle = document.getElementById("gauge-needle");
  const badge = document.getElementById("regime-badge");
  const desc = document.getElementById("regime-desc");

  let angle = 0;
  let label = "NORMAL";
  if (stdRatio < 0.004) {
    angle = -55;
    label = "LOW VOLATILITY";
    desc.textContent = "Tight 30-day dispersion supports lower hedging and conversion slippage.";
  } else if (stdRatio > 0.009) {
    angle = 55;
    label = "ELEVATED";
    desc.textContent = "Wider 30-day swings detected; retail FX spreads may widen slightly.";
  } else {
    angle = 0;
    label = "NORMAL";
    desc.textContent = "Balanced liquidity regime across major INR cross-border pairs.";
  }
  needle.setAttribute("transform", `rotate(${angle}, 90, 90)`);
  badge.textContent = label;
}

async function renderTrendChart(currency) {
  document.getElementById("chart-pair-title").textContent = `${currency}/INR`;
  const spotRate = lastRates && lastRates.rates ? lastRates.rates[currency] : undefined;
  const history = await fetch30DayHistory(currency, spotRate);
  const dates = Object.keys(history.rates).sort();
  const values = dates.map((d) => history.rates[d].INR);

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const std = Math.sqrt(values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length);
  const pct = (((values[values.length - 1] - values[0]) / values[0]) * 100).toFixed(2);
  const minVal = Math.min(...values).toFixed(2);
  const maxVal = Math.max(...values).toFixed(2);

  const metaEl = document.getElementById(`meta-${currency.toLowerCase()}`);
  if (metaEl) {
    metaEl.className = `kpi-meta ${pct >= 0 ? "up" : "down"}`;
    metaEl.textContent = `${pct >= 0 ? "▲ +" : "▼ "}${pct}% (30d) • σ ${std.toFixed(3)}`;
  }
  const rangeEl = document.getElementById(`range-${currency.toLowerCase()}`);
  if (rangeEl) rangeEl.textContent = `30d: ${minVal}-${maxVal}`;

  updateLiquidityGauge(std / mean);

  const upper1 = values.map(() => +(mean + std).toFixed(4));
  const lower1 = values.map(() => +(mean - std).toFixed(4));
  const absMoves = values.map((v, i) => (i === 0 ? 0.1 : Math.max(0.05, Math.abs(v - values[i - 1]) * 10)));

  const ctx = document.getElementById("fxTrendChart").getContext("2d");
  if (trendChartInstance) trendChartInstance.destroy();

  trendChartInstance = new Chart(ctx, {
    data: {
      labels: dates.map((d) => d.slice(5)),
      datasets: [
        {
          type: "line",
          label: `${currency}/INR Spot`,
          data: values,
          borderColor: "#2dd4bf",
          backgroundColor: "rgba(45, 212, 191, 0.14)",
          borderWidth: 2.5,
          fill: true,
          tension: 0.35,
          pointRadius: 2.2,
          yAxisID: "y"
        },
        {
          type: "line",
          label: "Upper +1σ",
          data: upper1,
          borderColor: "rgba(234, 179, 8, 0.6)",
          borderDash: [5, 5],
          borderWidth: 1.4,
          pointRadius: 0,
          yAxisID: "y"
        },
        {
          type: "line",
          label: "Lower -1σ",
          data: lower1,
          borderColor: "rgba(16, 185, 129, 0.6)",
          borderDash: [5, 5],
          borderWidth: 1.4,
          pointRadius: 0,
          yAxisID: "y"
        },
        {
          type: "bar",
          label: "Daily Move Intensity",
          data: absMoves,
          backgroundColor: "rgba(45, 212, 191, 0.22)",
          yAxisID: "y1",
          barPercentage: 0.55
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#ccfbf1", font: { size: 11 } } } },
      scales: {
        x: { ticks: { color: "#99d5cf" }, grid: { color: "rgba(45, 212, 191, 0.08)" } },
        y: { ticks: { color: "#99d5cf" }, grid: { color: "rgba(45, 212, 191, 0.1)" } },
        y1: { display: false, suggestedMax: Math.max(...absMoves) * 3.2 }
      }
    }
  });

  if (history.isFallback) {
    document.getElementById("last-updated").textContent =
      `Live spot synced • 30d history using fallback band for ${currency}/INR`;
  }
}

async function initDashboard() {
  try {
    const live = await fetchLiveRates();
    lastRates = live;

    CURRENCIES.forEach((c) => {
      const val = live.rates[c].toFixed(4);
      document.getElementById(`rate-${c.toLowerCase()}`).textContent = val;
      document.getElementById(`hub-${c.toLowerCase()}`).textContent = `₹${val}`;
    });

    const badge = document.getElementById("feed-badge");
    const statusText = document.getElementById("feed-status-text");
    if (live.isFallback) {
      badge.classList.add("fallback");
      statusText.textContent = "ECB FALLBACK";
    } else {
      badge.classList.remove("fallback");
      statusText.textContent = "LIVE SYNCING";
    }

    document.getElementById("last-updated").textContent =
      `${live.source} • Feed: ${live.asOf} • Checked ${new Date().toLocaleTimeString("en-IN")}`;

    updateMarkupBars();
    updateOrderBook(live.rates);
  } catch (err) {
    document.getElementById("last-updated").textContent = "Unable to reach live FX feeds.";
    console.error(err);
  }

  try {
    await renderTrendChart(document.getElementById("pair-selector").value);
  } catch (err) {
    console.error(err);
  }
}

function setupAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  const ms = Number(document.getElementById("refresh-interval").value);
  document.getElementById("auto-label").textContent = ms > 0 ? `AUTO-REFRESH ${ms / 1000}s` : "MANUAL";
  if (ms > 0) refreshTimer = setInterval(initDashboard, ms);
}

function exportCsv() {
  if (!lastRates) return;
  const rows = [["timestamp_local", "source", "pair", "rate_in_inr"]];
  const ts = new Date().toISOString();
  CURRENCIES.forEach((c) => rows.push([ts, lastRates.source, `${c}/INR`, lastRates.rates[c].toFixed(6)]));
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fx_upi_snapshot_${ts.slice(0, 10)}.csv`;
  a.click();
}

document.getElementById("amount-input").addEventListener("input", updateMarkupBars);
document.getElementById("pair-selector").addEventListener("change", (e) => renderTrendChart(e.target.value));
document.getElementById("refresh-interval").addEventListener("change", setupAutoRefresh);
document.getElementById("export-btn").addEventListener("click", exportCsv);

initDashboard();
setupAutoRefresh();
