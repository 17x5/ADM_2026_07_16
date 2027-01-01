"""Tests für Marktphase und Zusatzsignal. Start: python3 tests/test_phase.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import json  # noqa: E402
import update_market as um  # noqa: E402
from update_market import extra_signal, phase_of  # noqa: E402

assert phase_of(96, 100, 90) == "HOCH"
assert phase_of(92, 100, 95) == "ABSTIEG"          # 07.12.2026: 8 % unter Hoch, unter der Linie
assert phase_of(94, 100, 93.5) == "ABSTIEG"        # weniger als 1 % über der Linie zählt nicht
assert phase_of(94, 100, 93) == "ERHOLUNG"
assert phase_of(79, 100, 90) == "CRASH"
assert phase_of(79, 100, 75) == "ERHOLUNG"


def rows(*prices):
    return [(f"t{i}", p) for i, p in enumerate([100.0] * 250 + list(prices))]


assert extra_signal(rows()) is None
assert extra_signal(rows(*[90] * 20)) is None       # Abstieg ist kein Kaufsignal
assert extra_signal(rows(*[75] * 4)) is None        # Crash erst 4 Tage alt
assert extra_signal(rows(*[75] * 5)) == "t254"
assert extra_signal(rows(*[75] * 9)) == "t254"      # meldet sich nicht jeden Tag neu
assert extra_signal(rows(75, 75, 75, 85, 75, 75)) is None   # unterbrochen

# 01.01.2027: goldenes Kreuz und Todeskreuz, je genau ein Eintrag am Tag der Kreuzung
_x = [(f"d{i:04d}", v) for i, v in enumerate([100.0 + i for i in range(260)] + [360.0 - 3 * i for i in range(90)] + [90.0 + 4 * i for i in range(120)])]
_k = um.crosses(_x)
assert [k for _, k in _k] == ["tod", "gold"], _k
_i = int(_k[0][0][1:])
_v = [v for _, v in _x]
assert um.sma(_v[: _i + 1], 50) < um.sma(_v[: _i + 1], 200) and um.sma(_v[:_i], 50) >= um.sma(_v[:_i], 200)
assert um.crosses(_x[:150]) == []          # zu kurzer Verlauf

# 08.12.2026: Yahoo ohne Schlusskurs vom Montag, All-World zeigte −0,5 % statt +0,7 %
def fake_yahoo(previous_close):
    days = [1796371200, 1796630400, 1796716800]   # Fr 04.12., Mo 07.12., Di 08.12.
    def get(url, *_, **__):
        res = {"meta": {"regularMarketTime": days[-1] + 3600, "previousClose": previous_close}} if "60m" in url else \
            {"timestamp": days, "indicators": {"quote": [{"close": [155.82, None, 155.04]}]}}
        return json.dumps({"chart": {"result": [res]}})
    return get


um.get = fake_yahoo(153.9)
assert um.last_prev("X")["changePct"] == 0.74, um.last_prev("X")
um.get = fake_yahoo(None)
assert um.last_prev("X")["changePct"] is None and um.last_prev("X")["value"] == 155.04
assert len(um.yahoo_closes("X")) == 2
print("Phasen- und Kurs-Tests bestanden")

# 14.12.2026: Bitcoin im Frühwarner zählt nur mit Bestätigung durch VIX oder Angst & Gier
assert um.btc_signal(False, 30, 25, 20)["red"] is False                       # über dem Schnitt: nie rot
assert um.btc_signal(True, 15, 14, 60)["red"] is False                        # unter dem Schnitt, unbestätigt
assert um.btc_signal(True, 22, 21, 60) == {"below": True, "vixConfirm": True, "fearConfirm": False, "confirms": 1, "red": True}
assert um.btc_signal(True, 22, 23, 60)["red"] is False                        # VIX über 20, aber fallend
assert um.btc_signal(True, 15, 14, 40)["confirms"] == 1
assert um.btc_signal(True, 22, 21, 40)["confirms"] == 2
assert um.btc_signal(True, None, None, None)["red"] is False                   # fehlende Werte bestätigen nicht
print("Bitcoin-Signal ok")

# SIX-Handelstage und ETF-Quelle (15.12.2026: Yahoo lieferte den Montag nicht)
from datetime import date, datetime  # noqa: E402
at = lambda s: um.last_six_close(datetime.fromisoformat(s + "+00:00"))
assert um.easter(2027) == date(2027, 3, 28)
assert at("2026-12-15T05:30") == "2026-12-14"      # Dienstag früh → Montag
assert at("2026-12-15T17:30") == "2026-12-15"      # 18:30 Zürich → heute
assert at("2026-12-14T06:00") == "2026-12-11"      # Montag früh → Freitag
assert at("2026-12-28T08:00") == "2026-12-23"      # 24.–26.12. kein Handel
assert at("2027-01-04T08:00") == "2026-12-30"      # 31.12., 1./2.1. kein Handel
six = {"value": 153.14, "prev": 153.02, "changePct": 0.08, "date": "2026-12-14"}
yah = {"value": 153.02, "prev": 154.06, "changePct": -0.68, "date": "2026-12-11"}
um.six_quote, um.last_prev = (lambda *a: dict(six)), (lambda *a: dict(yah))
assert um.etf_quote({"isin": "X", "currency": "CHF", "ticker": "T"})["source"] == "SIX"    # neuerer Tag gewinnt
um.six_quote = lambda *a: None
assert um.etf_quote({"isin": "X", "currency": "CHF", "ticker": "T"})["source"] == "Yahoo"  # SIX fällt aus
print("SIX-Handelstage und ETF-Quelle ok")

# ── Marktphase (17.12.2026): 8 % Mindestbewegung, Phase bleibt bis zur Gegenbewegung ──
def ps(prices):
    rows = [(f"d{i:03d}", p) for i, p in enumerate(prices)]
    return [c for _, c in um.phase_series(rows)[0]]
seq = ps([100, 110, 120, 113, 109, 104, 112, 118, 125, 113, 109, 98, 95, 104, 110, 130])
# 120 → 109 (mehr als −8 %): Rücksetzer; 112 ist noch keine +8 % vom Tief 104, 118 schon → Erholung;
# über altem Hoch 120 → Aufwärtstrend; −8 % von 125 → Rücksetzer; unter letztem Tief 104 → Abwärtstrend; +8 % → Erholung
assert seq[:4] == ["aufwaerts"] * 4 and seq[4] == "ruecksetzer" and seq[6] == "ruecksetzer" and seq[7] == "erholung", seq
assert seq[8] == "aufwaerts" and seq[9] == "ruecksetzer" and seq[11] == "abwaerts" and seq[13] == "erholung", seq
assert seq[15] == "aufwaerts", seq
assert ps([100, 101, 99, 102, 98, 103]) == ["aufwaerts"] * 6                 # Rauschen unter 8 %: kein Wechsel
print("Marktphase ok")

# Kursschub (18.12.2026): +6 % in 10 Tagen, nur im Rücksetzer ab 8 %
T = lambda *p: um.thrust_signal([(f"t{i}", float(v)) for i, v in enumerate(p)])
assert T(*[100] * 5) is None
assert T(*[100] * 12, 90, *[90] * 10, 95, 96)["active"] is True
assert T(*[100] * 12, 90, *[90] * 10, 95, 96)["signalDate"] == "t24"
assert T(*[100] * 12, 90, *[90] * 10, 95)["active"] is False      # erst +5,6 %
assert T(*[100] * 12, 110)["active"] is False                     # neues Hoch statt Rücksetzer
print("Kursschub ok")

# 24.12.2026: Wochencheck
from datetime import date, datetime, timedelta, timezone  # noqa: E402


def weekdays(first, last, price):
    d, out = date.fromisoformat(first), []
    while d.isoformat() <= last:
        if d.weekday() < 5 and d.isoformat() != "2026-12-25":
            out.append((d.isoformat(), price(len(out))))
        d += timedelta(days=1)
    return out


def wc(last, now, sp=lambda i: 100 + i, vix=lambda i: 15, tip=lambda i: 100 + i / 10):
    a = "2025-01-01"
    return um.week_check(weekdays(a, last, sp), weekdays(a, last, vix), weekdays(a, last, lambda i: 18), weekdays(a, last, tip),
                         datetime.fromisoformat(now).replace(tzinfo=timezone.utc))


w = wc("2026-12-24", "2026-12-24T18:00")
assert (w["date"], w["score"], len(w["weeks"])) == ("2026-12-18", 3, 26), w          # laufende Woche zählt noch nicht
assert wc("2026-12-24", "2026-12-26T08:00")["date"] == "2026-12-24"                    # Freitag Feiertag: Donnerstag ist Wochenschluss
assert wc("2026-12-18", "2026-12-18T21:00")["date"] == "2026-12-11"                    # Freitag 16:00 New York: noch nicht
assert wc("2026-12-18", "2026-12-18T21:25")["date"] == "2026-12-18"
assert wc("2026-12-18", "2026-12-19T08:00", lambda i: 900 - i, lambda i: 30, lambda i: 200 - i / 10)["score"] == 0
assert um.month_momentum(weekdays("2025-01-01", "2026-12-24", lambda i: 100 + i))[-1][0] == "2026-11-30"   # Dezember läuft noch
assert um.month_momentum(weekdays("2025-01-01", "2026-12-31", lambda i: 100 + i))[-1][0] == "2026-12-31"
print("Wochencheck: alle Tests bestanden")

# 24.12.2026: Shiller-KGV
pad = lambda d, v: [d] + [""] * 11 + [v]
assert um.parse_shiller([["Date"] + [""] * 12, pad(2026.09, 40.3), pad(2026.1, 40.27)]) == {"value": 40.27, "prev": 40.3, "date": "2026-10-01"}
assert um.parse_shiller([pad(2026.01, 39.0), pad(2026.02, "NA")])["date"] == "2026-01-01"
try:
    um.parse_shiller([pad(2026.12, 383.0)])
    raise SystemExit("unplausibler Wert nicht erkannt")
except ValueError:
    print("Shiller-KGV ok")

# 24.12.2026: Tagesauszug für die Tendenzpfeile
import tempfile  # noqa: E402
dd = {"2026-12-16": {"a": 1}, "2026-12-17": {"a": 2}, "2026-12-18": {"a": 3}}
assert um.week_ago(dd, "2026-12-24") == {"date": "2026-12-17", "a": 2}
assert um.week_ago(dd, "2026-12-30") == {"date": "2026-12-18", "a": 3}
assert um.week_ago(dd, "2027-01-15") is None                       # zu alt: lieber kein Pfeil
m = {"quotes": {"sp500": {"value": 7431, "date": "2026-12-24", "chart": [1]}}, "sentiment": {"parts": {"x": {"score": 18, "rating": "f"}}}, "rates": None}
x = um.daily_extract(m)
assert x["quotes"]["sp500"] == {"value": 7431} and x["sentiment"]["parts"] == {"x": {"score": 18}} and "rates" not in x, x
um.DAILY_FILE = Path(tempfile.mkdtemp()) / "daily.json"
um.DAILY_FILE.write_text(json.dumps(dd), encoding="utf-8")
assert um.update_daily(m)["a"] == 2 and list(json.loads(um.DAILY_FILE.read_text(encoding="utf-8")))[-1] == "2026-12-24"
assert um.update_daily({"quotes": None}) is None
print("Tagesauszug ok")

# 27.12.2026: In der Erholung ist das letzte Hoch das bestätigte, nicht das Zwischenhoch
def last_high(*prices):
    s, st = um.phase_series([(str(i), float(p)) for i, p in enumerate(prices)])
    return s[-1][1], um.phase_peak(s[-1][1], st)


assert last_high(95, 100, 90, 98.1) == ("erholung", 100.0)
assert last_high(95, 100, 90, 98.1, 103) == ("aufwaerts", 103.0)
assert last_high(95, 100, 91) == ("ruecksetzer", 100.0)
print("Letztes Hoch ok")

# 27.12.2026: Google News lehnt ab (429/503) → letzte Schlagzeilen bleiben, zu alte fallen weg
def fail(*_, **__):
    raise OSError("HTTP Error 429")


now = um.datetime.now(um.ZoneInfo("Europe/Zurich"))
stamp = lambda days: (now - um.timedelta(days=days)).strftime("%d.%m. %H:%M")
old_news = [{"topic": "aktien", "published": stamp(1), "source": "Reuters", "title": "neu", "link": ""},
            {"topic": "kredit", "published": stamp(9), "source": "Reuters", "title": "alt", "link": ""}]
um.get, errs = fail, []
assert [n["title"] for n in um.load_news(errs, old_news)] == ["neu"] and len(errs) == len(um.NEWS_QUERIES)
assert um.load_news([], None) == []
assert um.news_age("28.12. 09:00", um.datetime(2027, 1, 2)) == 5
print("Schlagzeilen bei Ausfall ok")
