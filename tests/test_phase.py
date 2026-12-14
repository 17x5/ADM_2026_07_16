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
