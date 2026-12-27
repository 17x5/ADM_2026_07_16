"""Test für die Aufteilung Börse/Dollar und den 10-Jahres-Verlauf des ETF. Start: python3 tests/test_etf.py"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_market as um

# Aufteilung: ETF +10 %, Dollar −5 % → Börse +15,8 %. 31. März → 28. Februar
hist = [("2025-12-31", 100.0), ("2026-02-27", 100.0), ("2026-03-24", 100.0), ("2026-03-31", 110.0)]
fx = [("2025-12-31", 1.0), ("2026-03-31", 0.95)]
assert um.etf_moves(hist, fx, ["2026-02-27", 100.0], True) == [["Tag 31.03.", 10.0, None, None], ["1 Woche", 10.0, 15.8, -5.0],
                                                              ["seit Tief 27.02.", 10.0, 15.8, -5.0], ["2026", 10.0, 15.8, -5.0]]
assert um.etf_moves(hist, fx)[-2][0] == "1 Woche"   # ohne Wendepunkt keine Zeile

# Trendphase: Hoch 100, Tief 90, danach +9 % → Erholung seit dem Tief; über 100 → Aufwärtstrend; neues Tief → Abwärtstrend
ph = lambda *p: um.etf_phase([(f"2026-01-{i + 1:02d}", float(v)) for i, v in enumerate(p)])
a = ph(95, 100, 95, 90, 94, 98.1)
assert (a["code"], a["turn"], a["peak"], a["low"]) == ("erholung", ["2026-01-04", 90.0], 100.0, 90.0), a
assert ph(95, 100, 95, 90, 94, 98.1, 101)["code"] == "aufwaerts"
b = ph(95, 100, 91)
assert (b["code"], b["turn"]) == ("ruecksetzer", ["2026-01-02", 100.0]), b
assert ph(95, 100, 90, 98.1, 89)["code"] == "abwaerts"
assert ph(95, 96)["turn"] is None

# Anschluss an den Schwesterfonds: Verhältnis 2, ein falscher Kurs fliegt raus
from datetime import date, datetime, timedelta, timezone
days = [date(2025, 1, 1) + timedelta(days=i) for i in range(300)]
um.yahoo_closes = lambda *a: [(d.isoformat(), 260.0 if i == 0 else 200.0) for i, d in enumerate(days[150:])]
ts = [int(datetime(d.year, d.month, d.day, 12, tzinfo=timezone.utc).timestamp()) for d in days]
um.get = lambda *a, **k: json.dumps({"chart": {"result": [{"timestamp": ts, "indicators": {"adjclose": [{"adjclose": [100.0] * 300}]}}]}})
rows = um.world_long()
assert len(rows) == 300 and {v for _, v in rows} == {200.0}, rows[:3]
def boom(*a, **k): raise OSError
um.get = boom
assert len(um.world_long()) == 150   # Schwesterfonds fällt aus: kurzer Verlauf bleibt
print("test_etf: alle Tests bestanden")
