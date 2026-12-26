let trendChartInstance = null;
let markupChartInstance = null;
let refreshTimer = null;
let latestUsdInr = null;

const CURRENCIES = ["USD", "EUR", "GBP", "SGD"];

// Clearly labeled illustrative industry benchmarks (since banks/NPCI do not publish live retail markup feeds)
const MARKUP_CHANNELS = [
  { name: "Traditional Bank Wire", pct: 3.85, tag: "High Cost", cls: "high" },
  { name: "International Credit Card", pct: 2.75, tag: "Retail FX", cls: "high" },
  { name: "Standard Remittance App", pct: 1.60, tag: "Moderate", cls: "mid" },
  { name: "UPI International (P2M)", pct: 0.65, tag: "Best Rate", cls: "best" }
];

// Primary fast public feed (ExchangeRate-API open endpoint) with Frankfurter ECB fallback
async function fetchLiveRates() {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/INR");
    if (!res.ok) throw new Error("Primary feed failed");
    const data = await res.json();
    if (data && data.result === "success" && data.rates) {
      return {
        source: "ExchangeRate-API (open live)",
        asOf: data.time_last_update_utc,
        rates: {
          USD: 1 / data.rates.USD,
          EUR: 1 / data.rates.EUR,
          GBP: 1 / data.rates.GBP,
          SGD: 1 / data.rates.SGD
        },
        isFallback: false
      };
    }
    throw new Error("Invalid primary payload");
  } catch (_) {
    const res = await fetch("https://api.frankfurter.app/latest?from=INR&to=USD,EUR,GBP,SGD");
    if (!res.ok) throw new Error("Fallback feed failed");
    const data = await res.json();
    return {
      source: "Frankfurter (ECB reference)",
      asOf: data.date,
      rates: {
        USD: 1 / data.rates.USD,
        EUR: 1 / data.rates.EUR,
        GBP: 1 / data.rates.GBP,
        SGD: 1 / data.rates.SGD
      },
      isFallback: true
    };
  }
}

// Consistent pair direction: 1 unit of foreign currency -> INR
async function fetch30DayHistory(currency) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 30);

  const fmt = (d) => d.toISOString().split("T")[0];
  const url = `https://api.frankfurter.app/${fmt(start)}..${fmt(end)}?from=${currency}&to=INR`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Failed to fetch historical FX series");
  return res.json();
}

function updateMarkupSection() {
  const amount = Number(document.getElementById("amount-input").value) || 10000;
  document.getElementById("amt-label").textContent = `₹${amount.toLocaleString("en-IN")}`;

  const bestFee = Math.round(amount * (0.65 / 100));
  document.getElementById("best-markup-inr").textContent =
    `Illustrative fee ≈ ₹${bestFee.toLocaleString("en-IN")} (benchmark)`;

  const tbody = document.getElementById("cost-table-body");
  tbody.innerHTML = MARKUP_CHANNELS.map((ch) => {
    const fee = (amount * ch.pct) / 100;
    const net = amount - fee;
    const usdEquiv = latestUsdInr ? `$${(net / latestUsdInr).toFixed(2)}` : "--";
    return `
      <tr>
        <td>${ch.name}</td>
        <td>${ch.pct.toFixed(2)}%</td>
        <td>₹${fee.toFixed(2)}</td>
        <td>₹${net.toFixed(2)}</td>
        <td>${usdEquiv}</td>
        <td><span class="pill ${ch.cls}">${ch.tag}</span></td>
      </tr>
    `;
  }).join("");

  const ctx = document.getElementById("markupChart").getContext("2d");
  if (markupChartInstance) markupChartInstance.destroy();

  markupChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: MARKUP_CHANNELS.map((c) => c.name),
      datasets: [{
        label: "Estimated Markup (%)",
        data: MARKUP_CHANNELS.map((c) => c.pct),
        backgroundColor: [
          "rgba(45, 212, 191, 0.45)",
          "rgba(20, 184, 166, 0.6)",
          "rgba(16, 185, 129, 0.72)",
          "rgba(234, 179, 8, 0.85)"
        ],
        borderRadius: 6
      }]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: "#99d5cf", callback: (v) => `${v}%` },
          grid: { color: "rgba(45, 212, 191, 0.1)" }
        },
        y: {
          ticks: { color: "#f0fdfa", font: { size: 11 } },
          grid: { display: false }
        }
      }
    }
  });
}

async function renderTrendChart(currency) {
  document.getElementById("chart-pair-title").textContent = `${currency}/INR`;
  const data = await fetch30DayHistory(currency);
  const dates = Object.keys(data.rates).sort();
  const values = dates.map((d) => data.rates[d].INR);

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const std = Math.sqrt(values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length);

  // Update 30-day delta on the corresponding KPI card
  const first = values[0];
  const last = values[values.length - 1];
  const pct = (((last - first) / first) * 100).toFixed(2);
  const metaEl = document.getElementById(`meta-${currency.toLowerCase()}`);
  if (metaEl) {
    metaEl.textContent = `30d ${pct >= 0 ? "+" : ""}${pct}% • σ = ${std.toFixed(3)} • ECB series`;
  }

  const upperBand = values.map(() => +(mean + std).toFixed(4));
  const lowerBand = values.map(() => +(mean - std).toFixed(4));

  const ctx = document.getElementById("fxTrendChart").getContext("2d");
  if (trendChartInstance) trendChartInstance.destroy();

  trendChartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: dates.map((d) => d.slice(5)),
      datasets: [
        {
          label: `${currency}/INR Spot Rate`,
          data: values,
          borderColor: "#2dd4bf",
          backgroundColor: "rgba(45, 212, 191, 0.14)",
          borderWidth: 2.5,
          fill: true,
          tension: 0.35,
          pointRadius: 2.5
        },
        {
          label: "+1σ Upper Band",
          data: upperBand,
          borderColor: "rgba(234, 179, 8, 0.55)",
          borderDash: [5, 5],
          borderWidth: 1.5,
          pointRadius: 0
        },
        {
          label: "-1σ Lower Band",
          data: lowerBand,
          borderColor: "rgba(16, 185, 129, 0.55)",
          borderDash: [5, 5],
          borderWidth: 1.5,
          pointRadius: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: "#ccfbf1", font: { size: 11 } } }
      },
      scales: {
        x: {
          ticks: { color: "#99d5cf" },
          grid: { color: "rgba(45, 212, 191, 0.08)" }
        },
        y: {
          ticks: { color: "#99d5cf" },
          grid: { color: "rgba(45, 212, 191, 0.1)" }
        }
      }
    }
  });
}

async function initDashboard() {
  try {
    const live = await fetchLiveRates();
    latestUsdInr = live.rates.USD;

    CURRENCIES.forEach((code) => {
      document.getElementById(`rate-${code.toLowerCase()}`).textContent = live.rates[code].toFixed(4);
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
      `Source: ${live.source} • Feed date: ${live.asOf} • Checked ${new Date().toLocaleTimeString("en-IN")}`;

    updateMarkupSection();
    await renderTrendChart(document.getElementById("pair-selector").value);
  } catch (err) {
    document.getElementById("last-updated").textContent = "Unable to reach live FX feeds right now.";
    console.error(err);
  }
}

function setupAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  const ms = Number(document.getElementById("refresh-interval").value);
  if (ms > 0) {
    refreshTimer = setInterval(initDashboard, ms);
  }
}

document.getElementById("refresh-btn").addEventListener("click", initDashboard);
document.getElementById("refresh-interval").addEventListener("change", setupAutoRefresh);
document.getElementById("amount-input").addEventListener("input", updateMarkupSection);
document.getElementById("pair-selector").addEventListener("change", (e) => renderTrendChart(e.target.value));

initDashboard();
setupAutoRefresh();
