"""Kursraketen: Schlusskurse des Basisindex nachführen (Vanguard FTSE All-World Acc, VWRA, SIX, CHF).

Schreibt nur data/raketen.json. Läuft getrennt von update_market.py: Ein Fehler hier stoppt ETF und Markt nie.
Start im Hauptverzeichnis: python3 scripts/update_raketen.py
"""
import json
import os
from datetime import date, timedelta
from pathlib import Path

from update_market import get, last_six_close, six_trading_day

OUT = Path("data/raketen.json")
INDEX = {"name": "Vanguard FTSE All-World UCITS ETF (USD) Accumulating", "isin": "IE00BK5BQT80", "ticker": "VWRA",
         "boerse": "SIX", "waehrung": "CHF"}
START = "2025-12-30"      # Schlusskurs des Vorjahres, Basis für die Jahresrendite 2026
OVERLAP = 7               # letzte Tage nochmals holen, falls die SIX einen Kurs korrigiert
MAX_JUMP = 0.25           # grösserer Tagessprung gilt als Datenfehler


def fetch(since: str) -> dict:
    """Tagesschlusskurse der SIX ab einem Datum: {"2026-01-05": 136.64, …}"""
    url = ("https://www.six-group.com/fqs/charts.json?select=ISIN&columns=Date,Close&netting=1440"
           f"&where=ValorId={INDEX['isin']}{INDEX['waehrung']}4&fromdate={since.replace('-', '')}")
    data = json.loads(get(url))["valors"][0]["data"]
    return {f"{str(d)[:4]}-{str(d)[4:6]}-{str(d)[6:]}": c for d, c in zip(data["Date"], data["Close"])}


def merge(old: dict, new: dict, last: str) -> dict:
    """Neue Kurse übernehmen: nur abgeschlossene Handelstage, nur plausible Werte."""
    out = dict(old)
    for day, close in sorted(new.items()):
        if not START <= day <= last or not six_trading_day(date.fromisoformat(day)) or not close or close <= 0:
            continue
        before = [d for d in out if d < day]
        if before and abs(close / out[max(before)] - 1) > MAX_JUMP:
            raise ValueError(f"Kurs vom {day} unplausibel: {close}")
        out[day] = round(float(close), 2)
    return dict(sorted(out.items()))


def missing(closes: dict, last: str) -> list[str]:
    d, out = date.fromisoformat(START), []
    while d.isoformat() <= last:
        if six_trading_day(d) and d.isoformat() not in closes:
            out.append(d.isoformat())
        d += timedelta(1)
    return out


def dump(closes: dict) -> str:
    """Nach Jahren gruppiert, ein Handelstag pro Zeile."""
    head = json.dumps(INDEX, ensure_ascii=False, indent=4)[1:-2].rstrip()
    years = [f'      "{y}": {{\n' + ",\n".join(f'        "{d}": {c:.2f}' for d, c in closes.items() if d[:4] == y) + "\n      }"
             for y in sorted({d[:4] for d in closes})]
    return '{\n  "basisindex": {' + head + f',\n    "stand": "{max(closes)}",\n    "schlusskurse": {{\n' + ",\n".join(years) + "\n    }\n  }\n}\n"


def load() -> dict:
    if not OUT.exists():
        return {}
    years = json.loads(OUT.read_text(encoding="utf-8"))["basisindex"]["schlusskurse"]
    return {d: c for y in years.values() for d, c in y.items()}


def main() -> None:
    old, last = load(), last_six_close()
    gaps = missing(old, last)
    if old and not gaps:
        print("Basisindex ist aktuell")
        return
    since = min(gaps[0], (date.fromisoformat(max(old)) - timedelta(OVERLAP)).isoformat()) if old else START
    closes = merge(old, fetch(since), last)
    if closes != old:
        text = dump(closes)
        json.loads(text)                       # nie eine kaputte Datei schreiben
        tmp = OUT.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, OUT)
    print(f"Basisindex: {len(closes)} Schlusskurse bis {max(closes)}, fehlend: {missing(closes, last) or 'keine'}")


if __name__ == "__main__":
    main()
