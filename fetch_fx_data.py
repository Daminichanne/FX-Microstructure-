import csv
from datetime import datetime, timezone
from pathlib import Path
import requests

PRIMARY_URL = "https://open.er-api.com/v6/latest/INR"
FALLBACK_URL = "https://api.frankfurter.app/latest?from=INR&to=USD,EUR,GBP,SGD"
CSV_FILE = Path("fx_history.csv")
PAIRS = ["USD", "EUR", "GBP", "SGD"]


def fetch_rates():
    try:
        r = requests.get(PRIMARY_URL, timeout=15)
        r.raise_for_status()
        data = r.json()
        if data.get("result") == "success" and "rates" in data:
            return "exchangerate-api", data.get("time_last_update_utc", ""), {
                c: round(1 / data["rates"][c], 6) for c in PAIRS
            }
    except Exception:
        pass

    r = requests.get(FALLBACK_URL, timeout=15)
    r.raise_for_status()
    data = r.json()
    return "frankfurter-ecb", data.get("date", ""), {
        c: round(1 / data["rates"][c], 6) for c in PAIRS
    }


def log_fx_snapshot() -> None:
    source, source_ts, rates = fetch_rates()
    file_exists = CSV_FILE.exists()

    with CSV_FILE.open("a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        if not file_exists:
            writer.writerow(["ingested_utc", "source", "source_date", "pair", "rate_in_inr"])

        ingested = datetime.now(timezone.utc).isoformat()
        for code, inr_value in rates.items():
            writer.writerow([ingested, source, source_ts, f"{code}/INR", inr_value])

    print(f"Logged {len(rates)} pairs from {source} ({source_ts}) -> {CSV_FILE}")


if __name__ == "__main__":
    log_fx_snapshot()
