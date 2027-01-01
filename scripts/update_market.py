#!/usr/bin/env python3
"""
update_market.py – holt ALLE Marktwerte für das Cockpit und schreibt data/market.json.

Ersetzt die fünf Einzel-Workflows (ETF, Gold, Öl, MOVE, Zinskurve).
Eine Quelle darf ausfallen, die übrigen Werte bleiben erhalten.

Quellen (alle ohne Pflicht-Key):
  SIX            → ETF-Kurs und Vortag (Yahoo als Ersatz)
  Yahoo Finance  → ETF inkl. 200-Tage-Linie und Allzeithoch, S&P 500, MOVE, Gold, Öl, Bitcoin, Frühwarner, Bollinger
  FRED           → Zinskurve (T10Y2Y), Credit Spreads (BAMLH0A0HYM2)
                   mit Secret FRED_API_KEY über die offizielle API, sonst CSV
  CNN            → Angst & Gier inkl. aller 7 Teilindikatoren, VIX, Put/Call
"""

import csv
import io
import json
import os
import statistics
import re
import sys
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
from email.utils import parsedate_to_datetime
from urllib.parse import urlencode
from urllib.request import Request, urlopen

# ── Konfiguration ─────────────────────────────────────────────
OUT_FILE = Path("data/market.json")
DAILY_FILE = Path("data/daily.json")     # ein kleiner Auszug pro Handelstag (24.12.2026), Grundlage für die Tendenzpfeile
CHARTS_FILE = Path("data/charts.json")   # lange Verläufe für die Chart-Fenster (22.12.2026), lädt das Cockpit erst beim Öffnen
LONG_YEARS = 10
DAILY_DAYS = 400      # jüngster Teil Tag für Tag, älter: 1 Punkt pro Woche
TIMEOUT = 30
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
CNN_HEADERS = {**UA, "Referer": "https://edition.cnn.com/", "Origin": "https://edition.cnn.com",
               "Accept": "application/json, text/plain, */*"}   # ohne diese Header: HTTP 418
FRED_KEY = os.environ.get("FRED_API_KEY", "").strip()

ETFS = {  # Schlüssel → Yahoo-Ticker; ISIN + Währung für die SIX-Abfrage
    "world": {"ticker": "VWRA.SW",  "name": "All-World",      "currency": "CHF", "isin": "IE00BK5BQT80", "weight": 100},
}
TREND_DAYS = 200      # 200-Tage-Linie für VWRA
CHART_DAYS = 252      # Verlauf für die Chart-Fenster im Cockpit: rund 1 Jahr Börsentage
QUOTES = {  # Einzelwerte mit Vortagesvergleich
    "sp500":   "^GSPC",
    "move":    "^MOVE",
    "gold":    "GC=F",
    "oil":     "CL=F",
    "bitcoin": "BTC-USD",
}
CNN_PARTS = [  # CNN-Teilindikatoren (Score 0–100)
    "market_momentum_sp500", "stock_price_strength", "stock_price_breadth", "put_call_options",
    "market_volatility_vix", "junk_bond_demand", "safe_haven_demand",
]
BOLLINGER_TICKER = "VWRA.SW"
SMA_DAYS = 50
WEEKS = 26            # Verlauf im Wochencheck
CONFIRM_DAYS = 5      # so viele Schlusskurse muss CRASH oder ERHOLUNG halten, bis eine Zusatztranche empfohlen wird
HISTORY_DAYS = 2      # Vortage für die 3-Tage-Regel der Gesamtampel
MAX_AGE_DAYS = 5      # ältere Kurse gelten als veraltet (Feiertage und Wochenende eingerechnet)
MAX_JUMP = {"sp500": 10, "move": 50, "gold": 10, "oil": 20, "bitcoin": 30}   # Tagesbewegung in %, darüber Meldung
BB_DAYS, BB_STD = 20, 2
BTC_SMA_DAYS = 20     # Bitcoin im Frühwarner: 20-Tage-Schnitt (Bitcoin kippt schnell, 50 Tage wären zu träge)
BTC_VIX = 20          # Bestätigung 1: VIX über 20 und steigend
BTC_FEAR = 45         # Bestätigung 2: Angst & Gier unter 45
VIX_CALM = 0.95       # "VIX entspannt" erst, wenn der VIX mindestens 5 % unter dem 3-Monats-VIX liegt


NEWS_QUERIES = {  # Thema → Suche in Google News
    "aktien": "S&P 500 stocks today when:1d",
    "breite": "small caps Russell 2000 market breadth when:3d",
    "zinsen": "Fed decision treasury yields inflation week ahead when:2d",
    "kredit": "credit spreads high yield corporate bonds when:5d",
}
NEWS_SOURCES = re.compile(r"Reuters|CNBC|Bloomberg|Associated Press|AP News|Yahoo|MarketWatch|WSJ|Wall Street Journal|Barron|Financial Times|CNN|New York Times|Investopedia|Morningstar")
NEWS_JUNK = re.compile(r"Charts, Data|Stock Price, Quote|\(\^", re.I)   # Kursseiten statt Nachrichten
NEWS_PER_TOPIC = 5


# ── Hilfsfunktionen ───────────────────────────────────────────
def get(url: str, headers: dict = UA, retries: int = 2) -> bytes:
    for attempt in range(retries + 1):
        try:
            with urlopen(Request(url, headers=headers), timeout=TIMEOUT) as r:
                return r.read()
        except Exception:
            if attempt == retries:
                raise


def safe(fn, label: str, errors: list):
    try:
        return fn()
    except Exception as e:
        errors.append(f"{label}: {e}")
        return None


def rnd(x, n=2):
    return None if x is None else round(float(x), n)


def yahoo_rows(ticker: str, rng: str = "6mo") -> list[tuple[str, float | None]]:
    """[(Datum, Schluss)] aufsteigend, letzter Wert kann ein Intraday-Kurs sein.
    Yahoo lässt den Vortag manchmal leer: dann kommt er aus einer zweiten Abfrage, sonst bleibt er None."""
    base = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
    res = json.loads(get(f"{base}?range={rng}&interval=1d"))["chart"]["result"][0]
    rows = [(datetime.fromtimestamp(ts, timezone.utc).date().isoformat(), None if c is None else float(c))
            for ts, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"])]
    # Yahoo lässt den letzten Tag manchmal leer, obwohl regularMarketPrice ihn kennt: dann damit füllen statt verwerfen
    meta = res.get("meta") or {}
    if rows and rows[-1][1] is None and meta.get("regularMarketPrice") and meta.get("regularMarketTime"):
        if datetime.fromtimestamp(meta["regularMarketTime"], timezone.utc).date().isoformat() == rows[-1][0]:
            rows[-1] = (rows[-1][0], float(meta["regularMarketPrice"]))
    while rows and rows[-1][1] is None:
        rows.pop()
    if len(rows) > 1 and rows[-2][1] is None:
        try:
            meta = json.loads(get(f"{base}?range=5d&interval=60m"))["chart"]["result"][0]["meta"]
            same_day = datetime.fromtimestamp(meta["regularMarketTime"], timezone.utc).date().isoformat() == rows[-1][0]
            if same_day and meta.get("previousClose"):
                rows[-2] = (rows[-2][0], float(meta["previousClose"]))
        except Exception:
            pass
    return rows


# Falsche Schlusskurse bei Yahoo (26.12.2026): VWRA.SW steht an diesen Tagen auf 131–133 statt rund 108 CHF
BAD_CLOSES = {"VWRA.SW": {"2025-04-14", "2025-04-15", "2025-04-16"}}


def yahoo_closes(ticker: str, rng: str = "6mo") -> list[tuple[str, float]]:
    bad = BAD_CLOSES.get(ticker, ())
    return [(d, v) for d, v in yahoo_rows(ticker, rng) if v is not None and d not in bad]


def last_prev(ticker: str, digits: int = 2) -> dict:
    """Ohne Schlusskurs vom Vortag gibt es keine Tagesveränderung, nie einen Vergleich mit einem älteren Tag."""
    rows = yahoo_rows(ticker, "1mo")
    last, prev = rows[-1][1], rows[-2][1]
    return {"value": rnd(last, digits), "prev": None if prev is None else rnd(prev, digits),
            "changePct": None if prev is None else rnd((last / prev - 1) * 100, 2), "date": rows[-1][0]}


def fred_series(series_id: str, n: int = 80) -> list[tuple[str, float]]:
    """[(Datum, Wert)] aufsteigend. Offizielle API mit Key, sonst CSV-Export."""
    if FRED_KEY:
        url = ("https://api.stlouisfed.org/fred/series/observations"
               f"?series_id={series_id}&api_key={FRED_KEY}&file_type=json&sort_order=desc&limit={n}")
        obs = json.loads(get(url))["observations"]
        vals = [(o["date"], float(o["value"])) for o in obs if o["value"] not in (".", "")]
        return list(reversed(vals))
    raw = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}").decode()
    vals = [(r[0], float(r[1])) for r in list(csv.reader(io.StringIO(raw)))[1:] if r[1] not in (".", "")]
    return vals[-n:]


def sma(values: list[float], n: int) -> float:
    return sum(values[-n:]) / n


def chart_rows(rows: list[tuple[str, float]], avg_days: int | None = None, digits: int = 2, n: int = CHART_DAYS, second: int | None = None) -> list[list]:
    """Verlauf fürs Chart-Fenster im Cockpit: [Datum, Wert] oder [Datum, Wert, Schnitt], letzte n Tage.
    second = zweiter Schnitt als vierter Wert (50-Tage-Linie, 01.01.2027)."""
    vals = [v for _, v in rows]
    out = []
    for i in range(max(0, len(rows) - n), len(rows)):
        r = [rows[i][0], rnd(vals[i], digits)]
        for days in filter(None, (avg_days, second)):
            r.append(rnd(sma(vals[max(0, i + 1 - days): i + 1], days), digits) if i + 1 >= days else None)
        out.append(r)
    return out


def crosses(rows: list[tuple[str, float]], n: int = 2530) -> list[list]:
    """Goldenes Kreuz und Todeskreuz der letzten n Tage (01.01.2027): [Datum, "gold" oder "tod"].
    gold = 50-Tage-Schnitt steigt über den 200-Tage-Schnitt, tod = er fällt darunter."""
    vals, out, above = [v for _, v in rows], [], None
    for i in range(TREND_DAYS, len(vals) + 1):
        now = sma(vals[:i], SMA_DAYS) > sma(vals[:i], TREND_DAYS)
        if above is not None and now != above and i > len(vals) - n:
            out.append([rows[i - 1][0], "gold" if now else "tod"])
        above = now
    return out


def thin(rows: list[list], daily_days: int = DAILY_DAYS, both: bool = False) -> list[list]:
    """Ältere Werte auf 1 Punkt pro Woche verdichten (22.12.2026). Pro Woche bleibt der Wert, der am stärksten
    vom zuletzt behaltenen abweicht: so bleiben Tiefs und Spitzen erhalten. Jüngster Teil Tag für Tag.
    both=True (Kurse): Hoch UND Tief jeder Woche bleiben, damit Rückgänge vom Hoch auf das Prozent genau stimmen."""
    if not rows:
        return rows
    cut = (date.fromisoformat(rows[-1][0]) - timedelta(days=daily_days)).isoformat()
    old, new = [r for r in rows if r[0] < cut], [r for r in rows if r[0] >= cut]
    out, week, last = [], [], None
    def flush():
        nonlocal last
        if week:
            if both:
                lo, hi = min(week, key=lambda r: r[1]), max(week, key=lambda r: r[1])
                picks = sorted({id(lo): lo, id(hi): hi}.values(), key=lambda r: r[0])
            else:
                picks = [max(week, key=lambda r: abs(r[1] - last)) if last is not None else week[0]]
            out.extend(picks)
            last = picks[-1][1]
    for r in old:
        if r[1] is None:
            continue
        k = date.fromisoformat(r[0]).isocalendar()[:2]
        if week and date.fromisoformat(week[0][0]).isocalendar()[:2] != k:
            flush()
            week = []
        week.append(r)
    flush()
    return out + new


def pack(rows: list[list]) -> dict:
    """Kompakt: Startdatum einmal, danach [Tage seit Start, Wert, (Schnitt)]."""
    rows = [r for r in rows if r[1] is not None]
    if not rows:
        return {}
    d0 = date.fromisoformat(rows[0][0])
    return {"from": rows[0][0], "r": [[(date.fromisoformat(r[0]) - d0).days, *r[1:]] for r in rows]}


def long_rows(rows: list[tuple[str, float]], avg_days: int | None = None, digits: int = 2, both: bool = False, second: int | None = None) -> list[list]:
    """Letzte 10 Jahre (Schnitt mit Vorlauf berechnet), verdichtet."""
    start = (date.fromisoformat(rows[-1][0]) - timedelta(days=round(LONG_YEARS * 365.25) + 7)).isoformat()
    full = chart_rows(rows, avg_days, digits, len(rows), second)
    return thin([r for r in full if r[0] >= start], both=both)


def world_long() -> list[tuple[str, float]]:
    """VWRA in CHF über 10 Jahre (26.12.2026). VWRA hat bei Yahoo erst ab April 2025 Kurse an der SIX. Davor: VWRL,
    derselbe Fonds mit Ausschüttung. Dividenden eingerechnet, mit dem mittleren Kursverhältnis angeschlossen."""
    own = yahoo_closes(ETFS["world"]["ticker"], "10y")
    url = "https://query1.finance.yahoo.com/v8/finance/chart/VWRL.SW?range=15y&interval=1d&events=div"
    try:
        res = json.loads(get(url))["chart"]["result"][0]
        sister = {datetime.fromtimestamp(ts, timezone.utc).date().isoformat(): float(c)
                  for ts, c in zip(res["timestamp"], res["indicators"]["adjclose"][0]["adjclose"]) if c}
        ratios = sorted(v / sister[d] for d, v in own if sister.get(d))
        if len(ratios) < 100:
            return own
        k = ratios[len(ratios) // 2]
        own = [(d, v) for d, v in own if not sister.get(d) or abs(v / (sister[d] * k) - 1) < 0.03]   # falsche Kurse bei Yahoo
        return [(d, v * k) for d, v in sorted(sister.items()) if d < own[0][0]] + own
    except Exception:
        return own   # ohne VWRL bleibt der kurze Verlauf


def etf_phase(rows: list[tuple[str, float]]) -> dict:
    """Trendphase des ETF in CHF (27.12.2026), gleiche 8-%-Regel wie beim S&P 500. turn = letzter Wendepunkt [Datum, Kurs]."""
    series, st = phase_series(rows)
    rising = ("aufwaerts", "erholung")
    i = len(series) - 1
    while i > 0 and (series[i - 1][1] in rising) == st["up"]:
        i -= 1
    level = st["low"] if st["up"] else st["high"]
    turn = next(([d, rnd(v)] for d, v in reversed(rows[:i]) if v == level), None)
    hist = []
    for d, c in series:   # nur Wechsel: [Startdatum, Phase]
        if not hist or hist[-1][1] != c:
            hist.append([d, c])
    code = series[-1][1]
    return {"code": code, "since": hist[-1][0], "date": rows[-1][0], "turn": turn, "history": hist,
            "peak": rnd(phase_peak(code, st)), "low": rnd(st["low"])}


def etf_moves(hist: list[tuple[str, float]], fx: list[tuple[str, float]], turn: list | None = None, up: bool = True) -> list[list]:
    """Bewegung des ETF in CHF, aufgeteilt in Börse (Kurs in Dollar) und Dollar (USD/CHF): [Zeitraum, ETF, Börse, Dollar] in %.
    Letzter Tag ohne Aufteilung: SIX und Devisen schliessen nicht gleichzeitig, das verfälscht einen einzelnen Tag."""
    end = date.fromisoformat(hist[-1][0])
    at = lambda rows, d: [v for x, v in rows if x <= d][-1]
    short = lambda d: f"{d[8:]}.{d[5:7]}."
    out = [[f"Tag {short(hist[-1][0])}", rnd((hist[-1][1] / hist[-2][1] - 1) * 100, 1), None, None]]
    spans = [("1 Woche", (end - timedelta(days=7)).isoformat())]
    if turn:
        spans.append((f"seit {'Tief' if up else 'Hoch'} {short(turn[0])}", turn[0]))
    spans.append((str(end.year), f"{end.year - 1}-12-31"))
    for label, start in spans:
        etf, usd = hist[-1][1] / at(hist, start), at(fx, end.isoformat()) / at(fx, start)
        out.append([label, rnd((etf - 1) * 100, 1), rnd((etf / usd - 1) * 100, 1), rnd((usd - 1) * 100, 1)])
    return out


def load_charts(errors: list) -> dict:
    """Lange Verläufe für alle grossen Charts. Fällt eine Quelle aus, bleibt ihr alter Verlauf (siehe main)."""
    out = {}
    def add(key, fn):
        rows = safe(fn, f"Chart {key}", errors)
        if rows:
            out[key] = pack(rows)
    # "10y" statt "max": bei "max" liefert Yahoo nur Monatswerte (22.12.2026)
    add("sp500", lambda: long_rows(yahoo_closes(QUOTES["sp500"], "10y"), TREND_DAYS, 0, both=True, second=SMA_DAYS))
    add("world", lambda: long_rows(world_long(), TREND_DAYS, 3, both=True, second=SMA_DAYS))
    add("vix", lambda: long_rows(yahoo_closes("^VIX", "10y"), None, 2))
    def vix_curve():
        v3 = dict(yahoo_closes("^VIX3M", "10y"))
        return long_rows([(d, v / v3[d]) for d, v in yahoo_closes("^VIX", "10y") if v3.get(d)], None, 3)
    add("vixCurve", vix_curve)
    def fear():
        data = json.loads(get("https://production.dataviz.cnn.io/index/fearandgreed/graphdata/2021-01-01", CNN_HEADERS))   # CNN hat erst ab 2021, früheres Startdatum gibt Fehler 500
        days = {datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date().isoformat(): p["y"] for p in data["fear_and_greed_historical"]["data"]}
        return thin([[d, rnd(v, 1)] for d, v in sorted(days.items())])
    add("fearGreed", fear)
    add("credit", lambda: long_rows(fred_series("BAMLH0A0HYM2", 5000), SMA_DAYS, 2))   # FRED gibt nur rund 3 Jahre heraus
    add("bitcoin", lambda: long_rows(yahoo_closes("BTC-USD", "10y"), BTC_SMA_DAYS, 0))
    add("stress", lambda: [[d, rnd(v, 3)] for d, v in fred_series("STLFSI4", 540)])       # wöchentlich, rund 10 Jahre
    add("sahm", lambda: [[d, rnd(v, 2)] for d, v in fred_series("SAHMREALTIME", 122)])    # monatlich, rund 10 Jahre
    add("us10y", lambda: long_rows(fred_series("DGS10", 2700), None, 2))                   # US-Rendite 10 J
    return out


# ── Datenquellen ──────────────────────────────────────────────
def six_quote(isin: str, currency: str) -> dict | None:
    """Schlusskurs direkt von der SIX (Börse Zürich, 15 Min. verzögert, ohne Key). None, wenn nichts Brauchbares kommt."""
    url = ("https://www.six-group.com/fqs/snap.json?select=ValorId,ClosingPrice,ClosingPerformance,"
           f"PreviousClosingPrice,MarketDate&where=ValorId={isin}{currency}4")
    row = dict(zip(*(lambda j: (j["colNames"], j["rowData"][0]))(json.loads(get(url)))))
    last, prev, d = row.get("ClosingPrice"), row.get("PreviousClosingPrice"), str(row.get("MarketDate") or "")
    if not last or not re.fullmatch(r"\d{8}", d):
        return None
    return {"value": rnd(float(last), 3), "prev": rnd(float(prev), 3) if prev else None,
            "changePct": rnd((last / prev - 1) * 100, 2) if prev else None, "date": f"{d[:4]}-{d[4:6]}-{d[6:]}"}


def easter(y: int) -> date:
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    n = h + l - 7 * m + 114
    return date(y, n // 31, n % 31 + 1)


def six_holidays(y: int) -> set[date]:
    """Tage ohne Handel an der SIX."""
    e = easter(y)
    return {date(y, 1, 1), date(y, 1, 2), e - timedelta(2), e + timedelta(1), date(y, 5, 1), e + timedelta(39),
            e + timedelta(50), date(y, 8, 1), date(y, 12, 24), date(y, 12, 25), date(y, 12, 26), date(y, 12, 31)}


def six_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in six_holidays(d.year)


def last_six_close(now: datetime | None = None) -> str:
    """Letzter SIX-Handelstag mit Schlusskurs (Schluss 17:30, mit Verzögerung ab 18:00 Zürcher Zeit)."""
    now = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo("Europe/Zurich"))
    d = now.date() if now.hour >= 18 else now.date() - timedelta(1)
    while not six_trading_day(d):
        d -= timedelta(1)
    return d.isoformat()


def etf_quote(cfg: dict) -> dict:
    """Kurs und Vortag: SIX zuerst, Yahoo als Ersatz. Gewinnt der neuere Tag, bei Gleichstand die SIX."""
    six = yahoo = None
    try:
        six = six_quote(cfg["isin"], cfg["currency"])
    except Exception:
        pass
    try:
        yahoo = last_prev(cfg["ticker"], 3)
    except Exception:
        if not six:
            raise
    q = max((x for x in (six, yahoo) if x), key=lambda x: (x["date"], x is six))
    q["source"] = "SIX" if q is six else "Yahoo"
    return q


def load_etfs() -> dict:
    out, expected = {}, last_six_close()
    for key, cfg in ETFS.items():
        q = etf_quote(cfg)
        out[key] = {"name": cfg["name"], "currency": cfg["currency"],
                    "price": q["value"], "prevClose": q["prev"], "changePct": q["changePct"],
                    "date": q["date"], "ticker": cfg["ticker"], "weight": cfg["weight"], "source": q["source"],
                    "expected": expected, "stale": q["date"] < expected}
        # 200-Tage-Linie und Abstand zum Allzeithoch (Schlusskurse seit Auflage).
        # Fällt das aus, bleibt der Kurs erhalten.
        try:
            hist = yahoo_closes(cfg["ticker"], "max")
            if hist and hist[-1][0] < q["date"]:
                hist.append((q["date"], q["value"]))   # Yahoo hinkt nach: aktuellen Kurs anhängen
            closes = [v for _, v in hist]
            last = closes[-1]
            if len(closes) >= TREND_DAYS:
                avg = sma(closes, TREND_DAYS)
                out[key]["sma200"] = rnd(avg, 3)
                out[key]["trendPct"] = rnd((last / avg - 1) * 100, 2)
            high_date, high = max(hist, key=lambda r: r[1])
            out[key]["high"] = rnd(high, 3)
            out[key]["highDate"] = high_date
            out[key]["drawdownPct"] = rnd((last / high - 1) * 100, 2)
            out[key]["chart"] = chart_rows(hist, TREND_DAYS)   # [Datum, Schluss, 200-Tage-Schnitt]
            long = [r for r in world_long() if r[0] < hist[0][0]] + hist   # Trend nur auf fertige Schlusskurse
            out[key]["chart"] = chart_rows(long, TREND_DAYS, second=SMA_DAYS)   # 200-Tage-Linie ab dem ersten Tag
            ph = out[key]["phase"] = etf_phase([r for r in long if r[0] <= expected])
            out[key]["crosses"] = crosses([r for r in long if r[0] <= expected])
            out[key]["moves"] = etf_moves(long, yahoo_closes("CHF=X", "5y"), ph["turn"], ph["code"] in ("aufwaerts", "erholung"))
        except Exception:
            pass
    return out


def load_quotes(errors: list) -> dict:
    # Fällt ein Kurs aus, bleiben die übrigen erhalten
    out = {}
    for key, ticker in QUOTES.items():
        q = safe(lambda: last_prev(ticker), f"Kurs {key}", errors)
        if q:
            out[key] = q
    # S&P 500 gegen die 200-Tage-Linie (Gesamt höchstens gelb, wenn darunter)
    try:
        c = [v for _, v in yahoo_closes(QUOTES["sp500"], "2y")]
        avg = sma(c, TREND_DAYS)
        out["sp500"].update({"sma200": rnd(avg), "below200": c[-1] < avg})
    except Exception as e:
        errors.append(f"S&P 500 200-Tage-Linie: {e}")
    # Gold zusätzlich gegen den 50-Tage-Schnitt (Trend statt Tagesrauschen)
    try:
        c = [v for _, v in yahoo_closes(QUOTES["gold"])]
        avg = sma(c, SMA_DAYS)
        out["gold"]["sma50"] = rnd(avg)
        out["gold"]["diffPct"] = rnd((c[-1] / avg - 1) * 100, 2)
    except Exception:
        pass   # Kurs bleibt erhalten, nur die Gold-Ampel fehlt dann
    # Gold-Öl-Ratio: Durchschnitt der letzten 12 Monate als Massstab (eine fixe Grenze wäre dauerrot)
    try:
        gold, oil = dict(yahoo_closes(QUOTES["gold"], "1y")), dict(yahoo_closes(QUOTES["oil"], "1y"))
        ratios = [gold[d] / oil[d] for d in gold if oil.get(d, 0) > 0]
        out["oil"]["avg1y"] = rnd(sum(oil.values()) / len(oil))
        out["goldOil"] = {"avg1y": rnd(sum(ratios) / len(ratios))}
    except Exception:
        pass   # nur die Ampeln von Öl und Gold-Öl-Ratio fehlen dann
    # Bitcoin zusätzlich über 7 und 30 Kalendertage (Absturz statt Tagesrauschen)
    try:
        rows = yahoo_closes(QUOTES["bitcoin"], "3mo")
        last_day, last = date.fromisoformat(rows[-1][0]), rows[-1][1]
        pct = {}
        for days in (7, 30):
            target = (last_day - timedelta(days=days)).isoformat()
            base = [v for d, v in rows if d <= target][-1]
            pct[f"pct{days}d"] = rnd((last / base - 1) * 100, 2)
        out["bitcoin"].update(pct)
    except Exception:
        pass   # Kurs bleibt erhalten, nur die Bitcoin-Ampel fehlt dann
    return out


def load_rates() -> dict:
    zk = fred_series("T10Y2Y", 10)
    hy = fred_series("BAMLH0A0HYM2", CHART_DAYS + SMA_DAYS)   # 1 Jahr plus Vorlauf für den 50-Tage-Schnitt
    us = fred_series("DGS10", CHART_DAYS + 5)                 # Rendite 10-jährige US-Staatsanleihen (22.12.2026, nur Anzeige)
    return {
        "us10y": {"value": us[-1][1], "prev": us[-2][1], "date": us[-1][0], "chart": chart_rows(us, None, 2)},
        "yieldCurve": {"value": zk[-1][1], "prev": zk[-2][1], "date": zk[-1][0]},
        "hySpread": {"value": hy[-1][1], "prev": hy[-2][1], "date": hy[-1][0],
                     "sma50": rnd(sma([v for _, v in hy], SMA_DAYS), 3),
                     "chart": chart_rows(hy, SMA_DAYS)},   # [Datum, Aufschlag, 50-Tage-Schnitt]
    }


def btc_signal(below: bool, vix, vix_prev, fear) -> dict:
    """Bitcoin unter dem 20-Tage-Schnitt zählt erst, wenn VIX oder Angst & Gier es bestätigen (sonst Krypto-eigener Grund)."""
    vix_ok = vix is not None and vix_prev is not None and vix > BTC_VIX and vix > vix_prev
    fear_ok = fear is not None and fear < BTC_FEAR
    n = int(vix_ok) + int(fear_ok)
    return {"below": below, "vixConfirm": vix_ok, "fearConfirm": fear_ok, "confirms": n if below else 0, "red": below and n >= 1}


def load_fruehwarner(rates: dict | None, sentiment: dict | None = None) -> dict:
    """Frühwarner: fallen Small Caps und der breite Markt UNTER ihren 50-Tage-Schnitt?
    Absolut gemessen (nicht im Vergleich zum S&P 500), damit ein breiter Absturz sicher erkannt wird."""
    def trend_signal(ticker: str) -> dict:
        c = [v for _, v in yahoo_closes(ticker)]
        avg = sma(c, SMA_DAYS)
        return {"price": rnd(c[-1]), "sma50": rnd(avg), "diffPct": rnd((c[-1] / avg - 1) * 100, 2), "red": c[-1] < avg}

    out = {"smallCaps": trend_signal("IWM"),   # Russell 2000
           "breadth": trend_signal("RSP")}     # S&P 500 gleichgewichtet = breiter Markt
    if rates:
        hy = rates["hySpread"]
        out["credit"] = {"value": hy["value"], "sma50": hy["sma50"], "red": hy["value"] > hy["sma50"]}
    if sentiment:   # Bitcoin als 4. Signal; fällt es aus, bleiben die drei anderen gültig
        try:
            rows = yahoo_closes("BTC-USD", "2y")
            c = [v for _, v in rows]
            avg = sma(c, BTC_SMA_DAYS)
            out["bitcoin"] = {"price": rnd(c[-1]), "sma20": rnd(avg), "diffPct": rnd((c[-1] / avg - 1) * 100, 2),
                              **btc_signal(c[-1] < avg, sentiment["vix"]["value"], sentiment["vix"]["prev"],
                                           sentiment["fearGreed"]["value"]),
                              "chart": chart_rows(rows, BTC_SMA_DAYS, 0, 365)}   # Bitcoin handelt täglich: 365 Tage = 1 Jahr
        except Exception:
            pass
    return out


def load_cnn() -> dict:
    data = json.loads(get("https://production.dataviz.cnn.io/index/fearandgreed/graphdata", CNN_HEADERS))

    def last_and_prev_day(key):
        """Aktueller Wert und Wert des vorherigen Handelstags (Intraday-Duplikate überspringen)."""
        pts = data[key]["data"]
        day = lambda p: datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date()
        prev = next((p for p in reversed(pts[:-1]) if day(p) < day(pts[-1])), pts[-2])
        return pts[-1]["y"], prev["y"]

    def daily(key):
        """[[Datum, Wert]] je Tag (letzter Wert des Tages), ganzer Verlauf von CNN (rund 1 Jahr)."""
        days = {datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date().isoformat(): p["y"] for p in data[key]["data"]}
        return [[d, rnd(v, 2)] for d, v in sorted(days.items())]

    def by_day(key):
        """Letzter Wert je Tag, letzte 10 Tage."""
        days = {datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date().isoformat(): rnd(p["y"], 3) for p in data[key]["data"]}
        return dict(sorted(days.items())[-10:])

    def year_avg(key):
        """Schnitt des letzten Jahres ohne den aktuellen Tag; None bei zu wenig Werten (18.12.2026)."""
        days = {datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date(): p["y"] for p in data[key]["data"] if p.get("y") is not None}
        vals = [days[d] for d in sorted(days)][:-1][-252:]
        return rnd(statistics.fmean(vals), 4) if len(vals) >= 200 else None

    fg = data["fear_and_greed"]
    per_day = {}   # ein Wert pro Tag (Intraday-Duplikate zusammenfassen)
    for p in data["fear_and_greed_historical"]["data"]:
        per_day[datetime.fromtimestamp(p["x"] / 1000, timezone.utc).date()] = p["y"]
    hist = [per_day[d] for d in sorted(per_day)]
    vix, vix_prev = last_and_prev_day("market_volatility_vix")
    pc, pc_prev = last_and_prev_day("put_call_options")
    return {
        "fearGreed": {"value": rnd(fg["score"], 1), "prev": rnd(fg["previous_close"], 1),
                      "week": rnd(fg["previous_1_week"], 1), "rating": fg["rating"]},
        "vix": {"value": rnd(vix), "prev": rnd(vix_prev)},
        "putCall": {"value": rnd(pc, 3), "prev": rnd(pc_prev, 3), "avg1y": year_avg("put_call_options")},   # avg1y: Grenze für Smiley Schutz
        "days": {"fearGreed": {d.isoformat(): rnd(v, 1) for d, v in sorted(per_day.items())[-10:]},
                 "vix": by_day("market_volatility_vix"), "putCall": by_day("put_call_options")},   # für load_history
        "parts": {k: {"score": rnd(data[k]["score"], 1), "rating": data[k]["rating"]} for k in CNN_PARTS},
        "fearGreedHistory": [rnd(v, 1) for v in hist[-15:]],   # für den Erholungs-Radar
        "chart": {"vix": daily("market_volatility_vix")[-CHART_DAYS:],             # für die Chart-Fenster
                  "fearGreed": [[d.isoformat(), rnd(v, 1)] for d, v in sorted(per_day.items())][-CHART_DAYS:]},
    }


def bands(closes: list[float]) -> tuple[float, float, float]:
    win = closes[-BB_DAYS:]
    mid, sd = statistics.fmean(win), statistics.pstdev(win)
    return mid + BB_STD * sd, mid, mid - BB_STD * sd


def load_bollinger() -> dict:
    closes = [c for _, c in yahoo_closes(BOLLINGER_TICKER, "5y")]
    upper, mid, lower = bands(closes)
    last = closes[-1]
    # Übliche Schwankung = Median der Bandbreite über die verfügbare Historie
    widths = []
    for i in range(BB_DAYS, len(closes) + 1):
        u, m, lo = bands(closes[i - BB_DAYS:i])
        widths.append((u - lo) / m * 100)
    # Lag der Kurs in den letzten 5 Tagen unter dem unteren Band und ist jetzt wieder darüber?
    was_below = any(closes[-i] < bands(closes[:len(closes) - i + 1])[2] for i in range(2, 7))
    return {"ticker": BOLLINGER_TICKER, "price": rnd(last), "upper": rnd(upper), "middle": rnd(mid),
            "lower": rnd(lower), "percentB": rnd((last - lower) / (upper - lower), 3) if upper != lower else 0.5,
            "bandwidthPct": rnd((upper - lower) / mid * 100), "usualPct": rnd(statistics.median(widths)),
            "returnedIntoBand": was_below and last > lower}


def load_erholung(sentiment: dict | None, rates: dict | None) -> dict:
    """Erholungs-Radar: drei Anzeichen, dass die Panik nachlässt (Gegenstück zum Frühwarner)."""
    out = {}
    if sentiment:
        hist = sentiment["fearGreedHistory"]
        now, prev, min10 = hist[-1], hist[-2], min(hist[-11:-1])
        out["fearTurn"] = {"value": now, "min10": min10, "green": min10 < 25 and now > 25 and now > prev}
    vix, vix3m = last_prev("^VIX")["value"], last_prev("^VIX3M")["value"]
    limit = vix3m * VIX_CALM
    out["vixCurve"] = {"vix": vix, "vix3m": vix3m, "limit": rnd(limit), "green": vix <= limit}
    # Verlauf VIX ÷ VIX3M fürs Chart-Fenster (nur Tage, an denen beide einen Schlusskurs haben)
    v3 = dict(yahoo_closes("^VIX3M", "2y"))
    out["vixCurve"]["chart"] = chart_rows([(d, v / v3[d]) for d, v in yahoo_closes("^VIX", "2y") if v3.get(d)], digits=3)
    if rates:
        hy = fred_series("BAMLH0A0HYM2", 15)
        vals = [v for _, v in hy]
        out["credit"] = {"value": vals[-1], "sma10": rnd(sma(vals, 10), 3), "green": vals[-1] < sma(vals, 10)}
    return out


def load_macro() -> dict:
    """Konjunktur und Finanzstress (FRED): Sahm-Regel monatlich, Finanzstress-Index wöchentlich."""
    sahm = fred_series("SAHMREALTIME", 36)       # 3 Jahre
    stress = fred_series("STLFSI4", 104)         # 2 Jahre
    return {
        "sahm":   {"value": sahm[-1][1], "prev": sahm[-2][1], "date": sahm[-1][0], "chart": [[d, rnd(v, 2)] for d, v in sahm]},
        "stress": {"value": stress[-1][1], "prev": stress[-2][1], "date": stress[-1][0], "chart": [[d, rnd(v, 3)] for d, v in stress]},
    }


def load_history(sentiment: dict, old: dict) -> list[dict]:
    """Werte der letzten Börsentage vor dem aktuellen, damit das Cockpit deren Gesamtfarbe berechnen kann."""
    spx = yahoo_closes(QUOTES["sp500"], "2y")
    hy = fred_series("BAMLH0A0HYM2", 80)
    funds = {"smallCaps": yahoo_closes("IWM"), "breadth": yahoo_closes("RSP")}
    try:
        btc = yahoo_closes("BTC-USD", "3mo")
    except Exception:
        btc = []
    old_breadth = {d.get("date"): d.get("breadth") for d in [*(old.get("history") or []), old.get("today") or {}]}
    out = []
    for day in [d for d, _ in spx[:-1]][-HISTORY_DAYS:]:
        fw = {}
        for key, rows in funds.items():
            c = [v for d, v in rows if d <= day]
            fw[key] = {"red": c[-1] < sma(c, SMA_DAYS)}
        h = [v for d, v in hy if d < day]   # FRED meldet mit einem Tag Verzögerung
        if len(h) >= SMA_DAYS:
            fw["credit"] = {"red": h[-1] > sma(h, SMA_DAYS)}
        s = [v for d, v in spx if d <= day]
        days = sentiment["days"]
        b = [v for d, v in btc if d <= day]
        vix_days = sorted(d for d in days["vix"] if d <= day)
        if len(b) >= BTC_SMA_DAYS and len(vix_days) >= 2 and vix_days[-1] == day:
            fw["bitcoin"] = btc_signal(b[-1] < sma(b, BTC_SMA_DAYS), days["vix"][day], days["vix"][vix_days[-2]],
                                       days["fearGreed"].get(day))
        out.append({"date": day, "fearGreed": days["fearGreed"].get(day), "vix": days["vix"].get(day),
                    "putCall": days["putCall"].get(day), "breadth": old_breadth.get(day),
                    "fruehwarner": fw, "below200": s[-1] < sma(s, TREND_DAYS)})
    return out


def phase_of(price: float, high: float, avg: float) -> str:
    """HOCH: höchstens 5 % unter Höchststand. ERHOLUNG: tiefer, aber 1 % über der 200-Tage-Linie.
    CRASH: ab 20 % darunter ohne Aufwärtstrend. ABSTIEG: alles dazwischen."""
    if price > high * 0.95:
        return "HOCH"
    if price >= avg * 1.01:
        return "ERHOLUNG"
    return "CRASH" if price <= high * 0.8 else "ABSTIEG"


def extra_signal(rows: list[tuple[str, float]]) -> str | None:
    """Datum des letzten Zusatzsignals: CRASH oder ERHOLUNG hält CONFIRM_DAYS Schlusskurse und ist neu."""
    high, total, confirmed, run, last, signal = 0.0, 0.0, None, 0, None, None
    for i, (day, price) in enumerate(rows):
        high = max(high, price)
        total += price - (rows[i - TREND_DAYS][1] if i >= TREND_DAYS else 0)
        if i < TREND_DAYS - 1:
            continue
        phase = phase_of(price, high, total / TREND_DAYS)
        run = run + 1 if phase == last else 1
        last = phase
        if run >= CONFIRM_DAYS and phase != confirmed:
            confirmed = phase
            signal = day if phase in ("CRASH", "ERHOLUNG") else signal
    return signal


def load_action() -> dict:
    """Marktphase des S&P 500 für den Tab Action."""
    rows = yahoo_closes(QUOTES["sp500"], "10y")
    high_date, high = max(rows, key=lambda r: r[1])
    avg = sma([v for _, v in rows], TREND_DAYS)
    day, price = rows[-1]
    ny = datetime.now(ZoneInfo("America/New_York"))
    closed = rows if day != ny.date().isoformat() or ny.hour >= 17 else rows[:-1]   # nur fertige Schlusskurse zählen
    return {"phase": phase_of(price, high, avg), "date": day, "price": rnd(price), "high": rnd(high), "highDate": high_date,
            "drawdownPct": rnd((price / high - 1) * 100), "sma200": rnd(avg), "extra": extra_signal(closed),
            "chart": chart_rows(rows, TREND_DAYS, 0, second=SMA_DAYS)}   # [Datum, Schluss, 200-Tage-Schnitt]


# ── Marktphase (17.12.2026, ersetzt die Wellen-Anzeige) ───────
# Vier Phasen des S&P 500 nach Hochs und Tiefs mit 8 % Mindestbewegung (Zickzack / Dow-Theorie; vgl. Lunde & Timmermann 2004,
# Maheu/McCurdy/Song: bull market, bull correction, bear market, bear rally). Getestet 2000–2026: rund 4 Wechsel pro Jahr.
#   aufwaerts:   steigt, über dem letzten bestätigten Hoch     ruecksetzer: fällt, aber über dem letzten Tief
#   abwaerts:    fällt, unter dem letzten Tief                 erholung:    steigt, aber unter dem letzten Hoch
# Einmal über dem Hoch (bzw. unter dem Tief) bleibt die Phase, bis eine Gegenbewegung von 8 % kommt.
# Wetter (17.12.2026, Phase + Frühindikatoren): Abwärtstrend immer Gewitter; Rücksetzer/Erholung Wolke, ab 3 Signalen Gewitter;
# Aufwärtstrend Sonne (0 Signale), Wolke (1–2), Gewitter (3+ oder 2 und mindestens 5 % unter dem Hoch).
# Test 2003–2026: Rückgang ≥ 10 % in 3 Monaten bei Sonne 3 %, Wolke 16 %, Gewitter 18 % der Tage.
PHASE_MOVE = 8.0
PHASE_BLITZ = 5.0
PHASE_HISTORY_DAYS = 2530  # Verlauf für die 10-Jahres-Ansicht (22.12.2026, vorher 800 für 3 J)


def phase_series(rows: list[tuple[str, float]], move: float = PHASE_MOVE) -> tuple[list[tuple[str, str]], dict]:
    """Phase je Tag ohne Blick in die Zukunft. Gibt [(Datum, Phase)] und den Zustand am letzten Tag zurück."""
    up, ext, hi, lo, sticky = True, rows[0][1], None, None, False
    out = []
    for d, s in rows:
        if up:
            if s > ext:
                ext = s
            elif s <= ext * (1 - move / 100):
                hi, up, ext, sticky = ext, False, s, False
        else:
            if s < ext:
                ext = s
            elif s >= ext * (1 + move / 100):
                lo, up, ext, sticky = ext, True, s, False
        if up:
            sticky = sticky or hi is None or s > hi
            out.append((d, "aufwaerts" if sticky else "erholung"))
        else:
            sticky = sticky or (lo is not None and s < lo)
            out.append((d, "abwaerts" if sticky else "ruecksetzer"))
    return out, {"up": up, "extreme": ext, "high": hi, "low": lo}


def phase_peak(code: str, st: dict) -> float | None:
    """Letztes Hoch: im Aufwärtstrend das laufende, sonst das bestätigte (27.12.2026: in der Erholung stand hier das Zwischenhoch)."""
    return st["extreme"] if code == "aufwaerts" else st["high"]


# Kursschub (18.12.2026): S&P 500 steigt im Rücksetzer um 6 % in 10 Handelstagen (nur Schlusskurse).
# Test ab 1991, 41 Fälle: Tief hielt 3 Monate in 80 %, danach im Schnitt +4,0 % (2008 und 2022 Fehlalarme).
# Bestätigt eine Wende, kündigt sie nicht an. Zählt nicht für den Erholungs-Radar.
THRUST_DAYS, THRUST_PCT = 10, 6.0
THRUST_DIP = 8.0           # Rücksetzer: mindestens 8 % unter dem Hoch, bis das Hoch wieder erreicht ist
THRUST_PAUSE = 40          # neues Signal erst nach 40 Handelstagen oder nach einem neuen Tief


def thrust_signal(rows: list[tuple[str, float]]) -> dict | None:
    if len(rows) <= THRUST_DAYS:
        return None
    high, low, low_i, dip, was, last, signal = rows[0][1], None, 0, False, False, None, None
    for i, (day, price) in enumerate(rows):
        if price >= high:
            high, low, dip = price, None, False
        else:
            if low is None or price < low:
                low, low_i = price, i
            dip = dip or price <= high * (1 - THRUST_DIP / 100)
        now = dip and i >= THRUST_DAYS and price >= rows[i - THRUST_DAYS][1] * (1 + THRUST_PCT / 100)
        if now and not was and (last is None or i - last > THRUST_PAUSE or low_i > last):
            last, signal = i, day
        was = now
    base = rows[-1 - THRUST_DAYS][1]
    return {"date": rows[-1][0], "pct": rnd((rows[-1][1] / base - 1) * 100), "target": rnd(rows[-THRUST_DAYS][1] * (1 + THRUST_PCT / 100), 0),
            "active": now, "signalDate": signal}


def phase_signals(rates: dict | None, sentiment: dict | None) -> list[str]:
    """Frühindikatoren wie im Test 17.12.2026. Gibt die Namen der anschlagenden zurück."""
    names = []
    vix = (sentiment or {}).get("chart", {}).get("vix") or []
    if len(vix) >= 20 and vix[-1][1] > 20 and vix[-1][1] > sum(v for _, v in vix[-20:]) / 20:
        names.append("VIX steigt")
    spy = dict(yahoo_closes("SPY"))
    for ticker, name in (("RSP", "Durchschnittsaktie schwächer"), ("IWM", "kleine Firmen schwächer")):
        ratio = [v / spy[d] for d, v in yahoo_closes(ticker) if d in spy]
        if len(ratio) >= SMA_DAYS and ratio[-1] < sma(ratio, SMA_DAYS):
            names.append(name)
    hy = (rates or {}).get("hySpread") or {}
    if hy.get("value") is not None and hy.get("sma50") is not None and hy["value"] > hy["sma50"]:
        names.append("Credit Spreads steigen")
    return names


def load_phase(rates: dict | None, sentiment: dict | None) -> dict:
    rows = yahoo_closes(QUOTES["sp500"], "10y")   # "max" liefert bei Yahoo nur Monatswerte (22.12.2026)
    ny = datetime.now(ZoneInfo("America/New_York"))
    if rows[-1][0] == ny.date().isoformat() and ny.hour < 17:   # nur fertige Schlusskurse: kein Phasenwechsel während des Handels
        rows = rows[:-1]
    series, st = phase_series(rows)
    code, day, price = series[-1][1], rows[-1][0], rows[-1][1]
    i = len(series) - 1
    while i > 0 and series[i - 1][1] == code:
        i -= 1
    since = series[i][0]                        # erster Tag der aktuellen Phase
    peak = phase_peak(code, st)
    signals = safe(lambda: phase_signals(rates, sentiment), "Phase-Signale", []) or []
    k = len(signals)
    if code == "abwaerts":
        symbol = "gewitter"
    elif code in ("ruecksetzer", "erholung"):
        symbol = "gewitter" if k >= 3 else "wolke"
    else:
        symbol = "gewitter" if k >= 3 or (k >= 2 and price <= peak * (1 - PHASE_BLITZ / 100)) else "wolke" if k >= 1 else "sonne"
    hist, last = [], None
    for d, c in series[-PHASE_HISTORY_DAYS:]:   # nur Wechsel speichern: [Startdatum, Phase]
        if c != last:
            hist.append([d, c])
            last = c
    return {"code": code, "since": since, "date": day, "price": rnd(price), "peak": rnd(peak),
            "low": rnd(st["low"]), "fromPeakPct": rnd((price / peak - 1) * 100) if peak else None,
            "symbol": symbol, "signals": signals, "history": hist, "thrust": thrust_signal(rows), "crosses": crosses(rows),
            "historyFrom": series[-PHASE_HISTORY_DAYS:][0][0],
            "chart": thin([[d, *(None if v is None else round(v) for v in x)] for d, *x in chart_rows(rows, TREND_DAYS, 0, PHASE_HISTORY_DAYS, SMA_DAYS)], both=True)}   # [Datum, Schluss, 200 Tage, 50 Tage]   # älter als 400 Tage: Hoch und Tief pro Woche   # Kurs für das Phasen-Fenster (bis 10 J), 22.12.2026


def news_age(published: str, now: datetime) -> int:
    """Alter in Tagen; "27.12. 13:00" hat kein Jahr, deshalb das jüngste passende."""
    day, month = (int(x) for x in published.split(".")[:2])
    d = date(now.year, month, day) if (month, day) <= (now.month, now.day) else date(now.year - 1, month, day)
    return (now.date() - d).days


def load_news(errors: list, old: list | None = None) -> list[dict]:
    """Neuste Schlagzeilen bekannter Medien je Thema (Google News RSS), ohne Doppel.
    Fällt ein Thema aus, bleiben seine letzten Schlagzeilen bis MAX_AGE_DAYS stehen (27.12.2026)."""
    out, seen = [], set()
    for topic, query in NEWS_QUERIES.items():
        url = "https://news.google.com/rss/search?" + urlencode({"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"})
        feed = safe(lambda: list(ET.fromstring(get(url)).iter("item")), f"News {topic}", errors)
        if feed is None:
            now = datetime.now(ZoneInfo("Europe/Zurich"))
            out += [n for n in old or [] if n["topic"] == topic and news_age(n["published"], now) <= MAX_AGE_DAYS]
            continue
        items = []
        for i in feed:
            source, title = i.findtext("source") or "", (i.findtext("title") or "").rsplit(" - ", 1)[0].strip()
            if NEWS_SOURCES.search(source) and title and not NEWS_JUNK.search(title):
                items.append((parsedate_to_datetime(i.findtext("pubDate")), source, title[:200], i.findtext("link") or ""))
        count = 0
        for when, source, title, link in sorted(items, reverse=True):
            key = re.sub(r"\W+", "", title).lower()
            if key in seen or count == NEWS_PER_TOPIC:
                continue
            seen.add(key)
            count += 1
            local = when.astimezone(ZoneInfo("Europe/Zurich"))
            out.append({"topic": topic, "published": local.strftime("%d.%m. %H:%M"), "source": source, "title": title, "link": link})
    return out


# ── Wochencheck (24.12.2026) ── nur Information, zählt für keine Ampel und keine Kaufregel
def yahoo_adjusted(ticker: str, rng: str = "2y") -> list[tuple[str, float]]:
    """Schlusskurse inkl. Ausschüttungen. Nötig für TIP: Ohne sie wäre das Momentum zu tief."""
    res = json.loads(get(f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range={rng}&interval=1d&events=div"))["chart"]["result"][0]
    return [(datetime.fromtimestamp(ts, timezone.utc).date().isoformat(), float(c))
            for ts, c in zip(res["timestamp"], res["indicators"]["adjclose"][0]["adjclose"]) if c is not None]


def month_momentum(rows: list[tuple[str, float]]) -> list[tuple[str, float]]:
    """[(letzter Handelstag des Monats, Schnitt der Renditen über 1, 3, 6 und 12 Monate)], nur fertige Monate."""
    ends: dict[str, tuple[str, float]] = {}
    for d, v in rows:
        ends[d[:7]] = (d, v)
    m = [ends[k] for k in sorted(ends)]
    if m:   # laufender Monat zählt erst an seinem letzten Werktag
        nxt = date.fromisoformat(m[-1][0]) + timedelta(days=1)
        while nxt.weekday() > 4:
            nxt += timedelta(days=1)
        if nxt.isoformat()[:7] == m[-1][0][:7]:
            m.pop()
    return [(m[i][0], sum(m[i][1] / m[i - n][1] - 1 for n in (1, 3, 6, 12)) / 4) for i in range(12, len(m))]


def week_check(sp: list, vix: list, vix3m: list, tip: list, now: datetime) -> dict:
    """Wochenschluss: Trend (S&P 500 über 200-Tage-Schnitt), VIX-Kurve (VIX unter VIX3M), Zinsumfeld (TIP-Momentum über 0).
    Eine Woche zählt erst ab Freitag 16:20 New York, auch wenn der Freitag ein Feiertag ist."""
    ny = now.astimezone(ZoneInfo("America/New_York"))
    friday = ny.date() - timedelta(days=(ny.weekday() - 4) % 7)
    if friday == ny.date() and (ny.hour, ny.minute) < (16, 20):
        friday -= timedelta(days=7)
    week = lambda d: date.fromisoformat(d).isocalendar()[:2]
    v3, mom = dict(vix3m), month_momentum(tip)
    prices, trend, curve = [], {}, {}
    for d, p in sp:
        prices.append(p)
        if len(prices) >= TREND_DAYS and d <= friday.isoformat():
            trend[week(d)] = (d, p > sma(prices, TREND_DAYS))
    for d, v in vix:
        if v3.get(d) and d <= friday.isoformat():
            curve[week(d)] = v < v3[d]
    weeks, last = [], None
    for k in sorted(trend)[-WEEKS:]:
        d, up = trend[k]
        rate = next((x > 0 for e, x in reversed(mom) if e <= d), None)
        parts = {"trend": up, "curve": curve.get(k), "rates": rate}
        score = None if None in parts.values() else sum(parts.values())
        weeks.append([d, score])
        last = {"date": d, "score": score, **parts}
    if not last or last["score"] is None:
        raise ValueError("Werte der letzten Woche fehlen")
    return {**last, "weeks": weeks}


def load_week_check() -> dict:
    return week_check(yahoo_closes(QUOTES["sp500"], "2y"), yahoo_closes("^VIX", "2y"), yahoo_closes("^VIX3M", "2y"),
                      yahoo_adjusted("TIP"), datetime.now(timezone.utc))


# ── Shiller-KGV (24.12.2026) ── nur Information, 1-mal pro Tag, Quelle: Datei von Robert Shiller
SHILLER_PAGE = "https://shillerdata.com/"


def parse_shiller(rows: list[list]) -> dict:
    """Letzte Zeile mit Wert. Datum steht als 2026.1 für Oktober, 2026.01 für Januar; Spalte 13 = CAPE."""
    good = [r for r in rows if isinstance(r[0], float) and isinstance(r[12], float)]
    year, month = f"{good[-1][0]:.2f}".split(".")
    value = good[-1][12]
    if not 5 < value < 80 or not 1 <= int(month) <= 12:
        raise ValueError(f"unplausibel: {good[-1][0]} / {value}")
    return {"value": rnd(value), "prev": rnd(good[-2][12]) if len(good) > 1 else None, "date": f"{year}-{month}-01"}


def load_valuation(old: dict | None) -> dict:
    today = datetime.now(timezone.utc).date().isoformat()
    if old and old.get("checked") == today and "prev" in old:
        return old
    import xlrd   # nur hier nötig, installiert im Workflow
    page = get(SHILLER_PAGE).decode("utf-8", "ignore")
    link = re.search(r'(?:https?:)?//[^"\s]+/ie_data\.xls[^"\s]*', page)
    if not link:
        raise ValueError("Link zur Datei fehlt")
    url = link.group(0).replace("&amp;", "&")
    sheet = xlrd.open_workbook(file_contents=get(url if url.startswith("http") else "https:" + url)).sheet_by_name("Data")
    return {**parse_shiller([sheet.row_values(i) for i in range(sheet.nrows)]), "checked": today}


# ── Tagesauszug (24.12.2026) ── gleicher Aufbau wie market.json, nur die Zahlen für die Tendenzpfeile
DAILY_KEEP = {
    "sentiment": {"fearGreed": ["value"], "vix": ["value"], "putCall": ["value", "avg1y"], "parts": None},
    "quotes": {"sp500": ["value"], "move": ["value"], "gold": ["value", "diffPct"], "oil": ["value", "avg1y"], "bitcoin": ["value", "pct30d"]},
    "rates": {"hySpread": ["value"], "yieldCurve": ["value"], "us10y": ["value"]},
    "fruehwarner": {"smallCaps": ["diffPct"], "breadth": ["diffPct"], "credit": ["value", "sma50"], "bitcoin": ["price", "diffPct"]},
    "erholung": {"fearTurn": ["value"], "vixCurve": ["vix", "vix3m"], "credit": ["value", "sma10"]},
    "action": ["drawdownPct"], "macro": {"sahm": ["value"], "stress": ["value"]}, "valuation": ["value"],
}


def daily_extract(m: dict) -> dict:
    def pick(src, keep):
        if not isinstance(src, dict):
            return None
        if isinstance(keep, list):
            return {k: src[k] for k in keep if src.get(k) is not None}
        if keep is None:   # CNN-Teile: nur der Score
            return {k: {"score": v.get("score")} for k, v in src.items() if isinstance(v, dict)}
        return {k: x for k, v in keep.items() if (x := pick(src.get(k), v))}
    out = pick(m, DAILY_KEEP)
    thrust = ((m.get("phase") or {}).get("thrust") or {}).get("pct")
    return {**out, **({"phase": {"thrust": {"pct": thrust}}} if thrust is not None else {})}


def week_ago(days: dict, today: str) -> dict | None:
    """Letzter Handelstag, der mindestens 7 Tage zurückliegt (höchstens 12, sonst lieber kein Pfeil)."""
    gap = lambda d: (date.fromisoformat(today) - date.fromisoformat(d)).days
    good = [d for d in days if 7 <= gap(d) <= 12]
    return {"date": max(good), **days[max(good)]} if good else None


def update_daily(result: dict) -> dict | None:
    day = ((result.get("quotes") or {}).get("sp500") or {}).get("date")
    if not day:
        return None
    try:
        days = json.loads(DAILY_FILE.read_text(encoding="utf-8"))
    except Exception:
        days = {}
    days[day] = daily_extract(result)
    DAILY_FILE.write_text(json.dumps(dict(sorted(days.items())), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return week_ago(days, day)


def check_data(result: dict) -> list[str]:
    """Meldet veraltete Werte und auffällige Sprünge. Der Text vor dem Doppelpunkt erscheint im Cockpit."""
    today, found = datetime.now(timezone.utc).date(), []
    age = lambda iso: (today - date.fromisoformat(iso)).days
    for key, q in (result["quotes"] or {}).items():
        if q.get("date") and age(q["date"]) > MAX_AGE_DAYS:
            found.append(f"{key} veraltet: {q['date']}")
        if abs(q.get("changePct") or 0) > MAX_JUMP.get(key, 999):
            found.append(f"{key} auffälliger Sprung: {q['changePct']} %")
    for key, q in (result["rates"] or {}).items():
        if age(q["date"]) > MAX_AGE_DAYS + 2:
            found.append(f"{key} veraltet: {q['date']}")
    for key, q in (result["etfs"] or {}).items():
        if q.get("stale") or age(q["date"]) > MAX_AGE_DAYS:
            found.append(f"ETF {key} veraltet: {q['date']}")
    if result.get("valuation") and age(result["valuation"]["date"]) > 100:
        found.append(f"Shiller-KGV veraltet: {result['valuation']['date']}")
    if result["sentiment"] and age(max(result["sentiment"]["days"]["vix"])) > MAX_AGE_DAYS:
        found.append("CNN veraltet: " + max(result["sentiment"]["days"]["vix"]))
    return found


# ── Hauptprogramm ─────────────────────────────────────────────
def main() -> int:
    errors: list[str] = []
    try:
        old = json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except Exception:
        old = {}
    rates = safe(load_rates, "FRED", errors)
    sentiment = safe(load_cnn, "CNN", errors)
    result = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "sentiment": sentiment,
        "quotes": safe(lambda: load_quotes(errors), "Kurse", errors),
        "rates": rates,
        "etfs": safe(load_etfs, "ETFs", errors),
        "fruehwarner": safe(lambda: load_fruehwarner(rates, sentiment), "Frühwarner", errors),
        "bollinger": safe(load_bollinger, "Bollinger", errors),
        "erholung": safe(lambda: load_erholung(sentiment, rates), "Erholung", errors),
        "history": safe(lambda: load_history(sentiment, old), "Vortage", errors) if sentiment else None,
        "action": safe(load_action, "Action", errors),
        "phase": safe(lambda: load_phase(rates, sentiment), "Marktphase", errors),
        "macro": safe(load_macro, "Konjunktur", errors),
        "weekcheck": safe(load_week_check, "Wochencheck", errors) or old.get("weekcheck"),   # bei Ausfall letzter Stand
        "valuation": safe(lambda: load_valuation(old.get("valuation")), "Shiller-KGV", errors) or old.get("valuation"),
        "news": safe(lambda: load_news(errors, old.get("news")), "News", errors),
        "errors": errors,
    }
    if sentiment and (result["quotes"] or {}).get("sp500"):   # Marktbreite von heute, morgen ein Vortag
        result["today"] = {"date": result["quotes"]["sp500"]["date"], "breadth": sentiment["parts"]["stock_price_breadth"]["score"]}
    result["week"] = safe(lambda: update_daily(result), "Tagesauszug", errors) or old.get("week")
    errors.extend(safe(lambda: check_data(result), "Datenprüfung", errors) or [])
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    # Lange Verläufe (22.12.2026): ausgefallene Quellen behalten ihren alten Verlauf, Fehler nur in charts.json
    chart_errors: list[str] = []
    try:
        old_charts = json.loads(CHARTS_FILE.read_text(encoding="utf-8")).get("series", {})
    except Exception:
        old_charts = {}
    series = {**old_charts, **(safe(lambda: load_charts(chart_errors), "Charts", chart_errors) or {})}
    CHARTS_FILE.write_text(json.dumps({"updated": result["updated"], "series": series, "errors": chart_errors},
                                      ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("charts.json:", {k: len(v.get("r", [])) for k, v in series.items()}, chart_errors)
    sections = ("sentiment", "quotes", "rates", "etfs", "fruehwarner", "bollinger", "erholung")
    return 1 if all(result[k] is None for k in sections) else 0


if __name__ == "__main__":
    sys.exit(main())