# FX & UPI Microstructure Dashboard (v2)

Peacock-themed real-time data analytics dashboard combining **live spot FX rates** (`USD/INR`, `EUR/INR`, `GBP/INR`, `SGD/INR`) with **30-day ECB historical volatility bands** and **illustrative cross-border remittance benchmarks**.

## What Is Live vs. Illustrative Benchmark
- **Live Spot FX Rates:** Fetched from `open.er-api.com` (ExchangeRate-API open live feed) with automatic fallback to `api.frankfurter.app` (ECB reference rates). Includes configurable auto-refresh (1 min / 5 min / manual).
- **30-Day Trend & Volatility (`±1σ`):** Live historical daily series from Frankfurter ECB API.
- **Cross-Border Markup Table & Chart:** Illustrative industry benchmark percentages paired with live mid-market `USD` conversion equivalents (public APIs do not expose private bank/NPCI retail markups).

## Quick Upload & Hosting (GitHub Pages)
1. Upload the folder contents to a public GitHub repository.
2. Open **Settings → Pages**, select **Branch:** `main`, **Folder:** `/ (root)`, and save.
3. Optional Python logger: `pip install -r requirements.txt && python fetch_fx_data.py` to append timestamped CSV snapshots into `fx_history.csv`.
