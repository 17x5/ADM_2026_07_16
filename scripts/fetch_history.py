"""Einmalig: historische Daten für den Test des Wellen-Modells holen (17.12.2026).

Schreibt data/history.json:
  series: {Name: [[Datum, Schlusskurs], ...]}  aufsteigend, Tageswerte
  info:   {Name: {"from": erstes Datum, "to": letztes Datum, "n": Anzahl}}
  errors: [Meldungen]

Quellen: Yahoo (S&P 500, VIX, SPY, RSP, IWM ab 1990 bzw. Börsengang),
CNN (Angst & Gier, Marktbreite und Put/Call, so weit CNN zurück liefert),
FRED (Credit Spreads BAMLH0A0HYM2, ergänzt 17.12.2026).
Wird nur von Hand gestartet (.github/workflows/fetch-history.yml).
"""
import json
import time
from datetime import datetime, timezone
from pathlib import Path

from update_market import get, CNN_HEADERS, fred_series

OUT = Path(__file__).resolve().parent.parent / "data" / "history.json"
START = int(datetime(1990, 1, 1, tzinfo=timezone.utc).timestamp())

YAHOO = {"sp500": "^GSPC", "vix": "^VIX", "spy": "SPY", "rsp": "RSP", "iwm": "IWM"}


def day(ts_seconds: float) -> str:
    return datetime.fromtimestamp(ts_seconds, timezone.utc).date().isoformat()


def yahoo_history(ticker: str) -> list[list]:
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
           f"?period1={START}&period2={int(time.time())}&interval=1d")
    res = json.loads(get(url))["chart"]["result"][0]
    closes = res["indicators"]["quote"][0]["close"]
    return [[day(ts), round(float(c), 4)] for ts, c in zip(res["timestamp"], closes) if c is not None]


def cnn_history() -> tuple[dict, str]:
    """Probiert frühe Startdaten. CNN liefert je nach Startdatum unterschiedlich weit zurück."""
    best, used = None, ""
    for start in ("2011-01-01", "2015-01-01", "2018-01-01", "2020-01-01", "2021-01-01"):
        try:
            data = json.loads(get(f"https://production.dataviz.cnn.io/index/fearandgreed/graphdata/{start}", CNN_HEADERS))
        except Exception as e:  # nächstes Startdatum versuchen
            print(f"CNN ab {start}: {e}")
            continue
        n = len(data.get("fear_and_greed_historical", {}).get("data", []))
        print(f"CNN ab {start}: {n} Werte")
        if n and (best is None or n > len(best["fear_and_greed_historical"]["data"])):
            best, used = data, start
    if best is None:
        raise RuntimeError("CNN lieferte keine historischen Werte")
    pick = lambda key: sorted({day(p["x"] / 1000): round(float(p["y"]), 2)
                               for p in best.get(key, {}).get("data", []) if p.get("y") is not None}.items())
    return {"fearGreed": [list(x) for x in pick("fear_and_greed_historical")],
            "breadth": [list(x) for x in pick("stock_price_breadth")],
            "putCall": [list(x) for x in pick("put_call_options")]}, used   # Smiley Schutz (18.12.2026)


def fred_history(series_id: str) -> list[list]:
    """Ganzer Verlauf als CSV-Export (fehlende Tage stehen als '.' und werden übersprungen)."""
    rows = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}").decode().splitlines()[1:]
    out = []
    for line in rows:
        d, _, v = line.partition(",")
        try:
            out.append([d, float(v)])
        except ValueError:
            pass
    return out


def main() -> int:
    series, errors = {}, []
    for name, ticker in YAHOO.items():
        try:
            series[name] = yahoo_history(ticker)
        except Exception as e:
            errors.append(f"Yahoo {ticker}: {e}")
    try:
        series["hySpread"] = [list(x) for x in fred_series("BAMLH0A0HYM2", 10000)]   # API mit Key, sonst CSV   # Credit Spreads (US High Yield), wie im Frühwarner
    except Exception as e:
        errors.append(f"FRED BAMLH0A0HYM2: {e}")
    try:
        cnn, used = cnn_history()
        series.update(cnn)
        errors.append(f"Hinweis: CNN-Abfrage mit Startdatum {used}")
    except Exception as e:
        errors.append(f"CNN: {e}")
    info = {k: {"from": v[0][0], "to": v[-1][0], "n": len(v)} for k, v in series.items() if v}
    OUT.write_text(json.dumps({"created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                               "info": info, "errors": errors, "series": series}, separators=(",", ":")),
                   encoding="utf-8")
    print(json.dumps(info, indent=1), errors, sep="\n")
    return 0 if "sp500" in series else 1


if __name__ == "__main__":
    raise SystemExit(main())
