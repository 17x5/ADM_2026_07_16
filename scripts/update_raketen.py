"""Kursraketen: Schlusskurse nachführen. Basisindex VWRA (SIX, CHF), als US-Gegenstück VT (NYSE Arca, USD) und die Aktien aus STOCKS.

Schreibt nur data/raketen.json. Läuft getrennt von update_market.py: Ein Fehler hier stoppt ETF und Markt nie.
Die Kurse sind voneinander unabhängig: Fällt eine Quelle aus, wird die andere trotzdem nachgeführt.
Start im Hauptverzeichnis: python3 scripts/update_raketen.py
"""
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from update_market import easter, get, last_six_close, six_trading_day

OUT = Path("data/raketen.json")
NY = ZoneInfo("America/New_York")
START = "2025-12-30"      # Vorjahr als Basis für den ersten Handelstag 2026
OVERLAP = 30              # letzte Tage nochmals holen, falls ein Kurs korrigiert oder eine Ausschüttung nachgemeldet wird
MAX_JUMP = 0.25           # grösserer Tagessprung gilt als Datenfehler
NEWS_DAYS = 30            # ältere Meldungen erklären nichts Aktuelles mehr
STOCK_JUMP = 1.0          # Einzelaktien springen auch einmal 35 % an einem Tag
INFO = {
    "basisindex": {"name": "Vanguard FTSE All-World UCITS ETF (USD) Accumulating", "isin": "IE00BK5BQT80", "ticker": "VWRA", "boerse": "SIX", "waehrung": "CHF"},
    "us": {"name": "Vanguard Total World Stock ETF", "isin": "US9220427424", "ticker": "VT", "boerse": "NYSE Arca", "waehrung": "USD"},
}


# Papiertest "ruhig steigende Aktien", ausgewählt mit den Schlusskursen vom 28.12.2026 aus dem S&P 500:
# Kurs > 50-Tage-Schnitt > steigender 200-Tage-Schnitt, dazu die zehn gleichmässigsten Anstiege über 3 Monate (Bestimmtheitsmass).
# Die Liste bleibt fest, sonst wäre der Test nicht ehrlich.
STOCKS = {"DIS": ("Disney", "NYSE"), "MSI": ("Motorola", "NYSE", "Motorola Solutions"), "DGX": ("Quest", "NYSE", "Quest Diagnostics"), "REGN": ("Regeneron", "Nasdaq"),
          "SN": ("SharkNinja", "NYSE"), "LYV": ("Live Nation", "NYSE"), "BIIB": ("Biogen", "Nasdaq"), "VRSN": ("Verisign", "Nasdaq"),
          "TSN": ("Tyson Foods", "NYSE"), "PG": ("P&G", "NYSE", "Procter & Gamble")}   # Anzeigename, Börse, Suchname für Meldungen
INFO |= {t: {"name": n, "ticker": t, "boerse": b, "waehrung": "USD"} for t, (n, b, *_) in STOCKS.items()}


# ── Börsenkalender USA ────────────────────────────────────────
def us_holidays(y: int) -> set[date]:
    """Gleiche Regeln wie rkUsHolidays in js/raketen.js."""
    def fix(m: int, d: int) -> date:
        x = date(y, m, d)
        return x + timedelta({5: -1, 6: 1}.get(x.weekday(), 0))

    def nth(m: int, wd: int, n: int) -> date:
        first = date(y, m, 1)
        return first + timedelta((wd - first.weekday()) % 7 + 7 * (n - 1))

    may = date(y, 5, 31)
    out = {nth(1, 0, 3), nth(2, 0, 3), easter(y) - timedelta(2), may - timedelta(may.weekday()), fix(6, 19), fix(7, 4),
           nth(9, 0, 1), nth(11, 3, 4), fix(12, 25)}
    return out if date(y, 1, 1).weekday() == 5 else out | {fix(1, 1)}


def us_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in us_holidays(d.year)


def last_us_close(now: datetime | None = None) -> str:
    """Letzter US-Handelstag mit Schlusskurs (Schluss 16:00, ab 16:30 New Yorker Zeit)."""
    now = (now or datetime.now(timezone.utc)).astimezone(NY)
    d = now.date() if (now.hour, now.minute) >= (16, 30) else now.date() - timedelta(1)
    while not us_trading_day(d):
        d -= timedelta(1)
    return d.isoformat()


# ── Quellen ───────────────────────────────────────────────────
def fetch_six(since: str) -> tuple[dict, dict]:
    """Tagesschlusskurse der SIX ab einem Datum: {"2026-01-05": 136.64, …}. VWRA schüttet nichts aus."""
    i = INFO["basisindex"]
    url = ("https://www.six-group.com/fqs/charts.json?select=ISIN&columns=Date,Close&netting=1440"
           f"&where=ValorId={i['isin']}{i['waehrung']}4&fromdate={since.replace('-', '')}")
    data = json.loads(get(url))["valors"][0]["data"]
    return {f"{str(d)[:4]}-{str(d)[4:6]}-{str(d)[6:]}": c for d, c in zip(data["Date"], data["Close"])}, {}


def fetch_us(since: str, ticker: str = "VT") -> tuple[dict, dict]:
    """Tagesschlusskurse und Ausschüttungen eines US-Titels."""
    start = int(datetime.fromisoformat(since).replace(tzinfo=NY).timestamp())
    end = int(datetime.now(timezone.utc).timestamp()) + 86400
    r = json.loads(get(f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?period1={start}&period2={end}&interval=1d&events=div"))["chart"]["result"][0]
    day = lambda t: datetime.fromtimestamp(int(t), NY).date().isoformat()
    paid = {day(x["date"]): round(x["amount"], 4) for x in r.get("events", {}).get("dividends", {}).values()}
    return {day(t): c for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"])}, paid


SOURCES = {"basisindex": (fetch_six, last_six_close, six_trading_day), "us": (fetch_us, last_us_close, us_trading_day)}
SOURCES |= {t: (lambda since, t=t: fetch_us(since, t), last_us_close, us_trading_day) for t in STOCKS}


def fetch_news(ticker: str, now: datetime | None = None) -> dict | None:
    """Neuste Meldung, die den Firmennamen im Titel trägt (Yahoo ordnet sonst auch Fremdes zu)."""
    name = STOCKS[ticker][-1] if len(STOCKS[ticker]) == 3 else STOCKS[ticker][0]
    items = json.loads(get("https://query1.finance.yahoo.com/v1/finance/search?" + urlencode({"q": name, "newsCount": 20, "quotesCount": 0})))["news"]
    items += json.loads(get("https://query1.finance.yahoo.com/v1/finance/search?" + urlencode({"q": ticker, "newsCount": 20, "quotesCount": 0})))["news"]
    return pick_news(items, name, ticker, now or datetime.now(timezone.utc))


def pick_news(items: list, name: str, ticker: str, now: datetime) -> dict | None:
    fits = [x for x in items if re.search(rf"\b{re.escape(name)}\b", x.get("title", ""), re.I) and ticker in (x.get("relatedTickers") or [])
            and str(x.get("link", "")).startswith("https://") and 0 <= now.timestamp() - x.get("providerPublishTime", 0) <= NEWS_DAYS * 86400]
    if not fits:
        return None
    x = max(fits, key=lambda i: i["providerPublishTime"])
    return {"datum": datetime.fromtimestamp(x["providerPublishTime"], ZoneInfo("Europe/Zurich")).date().isoformat(),
            "titel": " ".join(x["title"].split()), "quelle": x.get("publisher", ""), "link": x["link"]}


# ── Nachführen ────────────────────────────────────────────────
def merge(old: dict, new: dict, last: str, trading_day=six_trading_day, max_jump: float = MAX_JUMP) -> dict:
    """Neue Kurse übernehmen: nur abgeschlossene Handelstage, nur plausible Werte."""
    out = dict(old)
    for day, close in sorted(new.items()):
        if not START <= day <= last or not trading_day(date.fromisoformat(day)) or not close or close <= 0:
            continue
        before = [d for d in out if d < day]
        if before and abs(close / out[max(before)] - 1) > max_jump:
            raise ValueError(f"Kurs vom {day} unplausibel: {close}")
        out[day] = round(float(close), 2)
    return dict(sorted(out.items()))


def missing(closes: dict, last: str, trading_day=six_trading_day) -> list[str]:
    d, out = date.fromisoformat(START), []
    while d.isoformat() <= last:
        if trading_day(d) and d.isoformat() not in closes:
            out.append(d.isoformat())
        d += timedelta(1)
    return out


def dump(parts: dict, news: dict | None = None) -> str:
    """Je Börse nach Jahren gruppiert, ein Handelstag pro Zeile. parts: {"basisindex": (Kurse, Ausschüttungen), …}"""
    blocks = []
    for key, (closes, paid) in parts.items():
        lines = [f'    "{k}": {json.dumps(v, ensure_ascii=False)}' for k, v in INFO[key].items()] + [f'    "stand": "{max(closes)}"']
        if paid:
            lines.append(f'    "ausschuettungen": {json.dumps(dict(sorted(paid.items())))}')
        if (news or {}).get(key):
            lines.append(f'    "meldung": {json.dumps(news[key], ensure_ascii=False)}')
        years = [f'      "{y}": {{\n' + ",\n".join(f'        "{d}": {c:.2f}' for d, c in closes.items() if d[:4] == y) + "\n      }"
                 for y in sorted({d[:4] for d in closes})]
        blocks.append(f'  "{key}": {{\n' + ",\n".join(lines) + ',\n    "schlusskurse": {\n' + ",\n".join(years) + "\n    }\n  }")
    return "{\n" + ",\n".join(blocks) + "\n}\n"


def load() -> dict:
    j = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    return {k: ({d: c for y in p["schlusskurse"].values() for d, c in y.items()}, p.get("ausschuettungen", {})) for k, p in j.items() if k in INFO}


def load_news() -> dict:
    j = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    return {k: p["meldung"] for k, p in j.items() if k in STOCKS and p.get("meldung")}


def main() -> None:
    old, parts, failed = load(), {}, False
    old_news, news = load_news(), {}
    for t in STOCKS:
        try:
            news[t] = fetch_news(t)
        except Exception as e:                 # Meldungen sind Beigabe: die letzte bleibt stehen
            news[t] = old_news.get(t)
            print(f"{t}: Meldung nicht geholt ({e})")
    news = {t: n for t, n in news.items() if n}
    for key, (fetch, last_close, trading_day) in SOURCES.items():
        closes, paid = old.get(key, ({}, {}))
        try:
            last = last_close()
            gaps = missing(closes, last, trading_day)
            if gaps:
                since = min(gaps[0], (date.fromisoformat(max(closes)) - timedelta(OVERLAP)).isoformat()) if closes else START
                if key in STOCKS:              # immer ganz neu: nach einem Aktiensplit ändern sich auch alte Kurse
                    new, div = fetch(START)
                    fresh = merge({}, new, last, trading_day, STOCK_JUMP)
                    if set(closes) - set(fresh):
                        raise ValueError("Antwort unvollständig")
                    closes = fresh
                else:
                    new, div = fetch(since)
                    closes = merge(closes, new, last, trading_day)
                paid = {**paid, **{d: v for d, v in div.items() if d in closes}}
            print(f"{INFO[key]['ticker']}: {len(closes)} Schlusskurse bis {max(closes)}, fehlend: {missing(closes, last, trading_day) or 'keine'}")
        except Exception as e:
            failed = True
            print(f"{INFO[key]['ticker']}: nicht nachgeführt ({e})")
        if closes:
            parts[key] = (closes, paid)
    text = dump(parts, news)
    if not OUT.exists() or text != OUT.read_text(encoding="utf-8"):
        json.loads(text)                       # nie eine kaputte Datei schreiben
        tmp = OUT.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, OUT)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
