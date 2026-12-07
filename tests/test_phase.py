"""Tests für Marktphase und Zusatzsignal. Start: python3 tests/test_phase.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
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
print("Phasen-Tests bestanden")
