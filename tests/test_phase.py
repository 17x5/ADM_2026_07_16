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

# 15.12.2026: Welle mit Gedächtnis – alle 8 Wellen erreichbar
nw = lambda prev, fg, breadth=50, vix=20, peak=None: um.next_wave(prev, peak, fg, breadth, vix)[0]
assert nw(None, 40) == "A" and nw(None, 50) == "W3"                     # ohne Vortag wie bisher
assert nw("W3", 25, 50, 35) == "C"                                       # Panik aus jeder Welle
assert nw("C", 32, 40, 27) == "W1"                                       # Panik vorbei: Aufbruch statt A
assert um.next_wave("C", None, 32, 40, 27) == ("W1", 32)
assert nw("W1", 36, 40, 25, peak=40) == "W1" and nw("W1", 35, 40, 25, peak=40) == "W2"
assert nw("W1", 50, 50, 18, peak=40) == "W3" and nw("W2", 50) == "W3" and nw("W2", 40) == "W2"
assert nw("W3", 40) == "W4" and nw("W4", 50) == "W3" and nw("W4", 28, 50, 25) == "A"
assert nw("W3", 80) == "W5" and nw("W5", 65) == "W5" and nw("W5", 58) == "A"
assert nw("A", 48) == "B" and nw("B", 48) == "B" and nw("B", 56, 52) == "W3" and nw("B", 40) == "A"
assert nw("W3", 50, 30) == "B"                                           # dünne Basis bleibt
reached = {nw(p, f, b, v, k) for p, f, b, v, k in [(None, 50, 50, 20, None), ("C", 32, 40, 27, None), ("W1", 30, 40, 25, 40),
           ("W3", 40, 50, 20, None), ("W3", 80, 50, 20, None), ("W5", 50, 50, 20, None), ("A", 48, 50, 20, None), ("A", 20, 50, 35, None)]}
assert reached == {"W1", "W2", "W3", "W4", "W5", "A", "B", "C"}, reached
base = {"wave": {"date": "2026-12-14", "code": "C", "peak": None, "log": {"2026-12-14": "C"}}}
sen = {"days": {"vix": {"2026-12-15": 26}}, "fearGreed": {"value": 33}, "vix": {"value": 26}, "parts": {"stock_price_breadth": {"score": 40}}}
w = um.load_wave(sen, base)
assert w["code"] == "W1" and w["base"]["code"] == "C" and w["log"] == {"2026-12-14": "C", "2026-12-15": "W1"}
assert um.load_wave(sen, {"wave": w})["code"] == "W1"                    # zweiter Lauf am selben Tag rechnet wieder vom Vortag
print("Wellen-Gedächtnis ok")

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
