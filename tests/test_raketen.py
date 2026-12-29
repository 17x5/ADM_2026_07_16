"""Test für den Basisindex der Kursraketen. Start: python3 tests/test_raketen.py"""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "scripts"))
import update_raketen as ur

old = {"2026-12-22": 156.54, "2026-12-23": 157.5}
# Feiertag, laufender Tag und leerer Kurs fallen weg
new = {"2026-12-23": 157.5, "2026-12-24": 157.5, "2026-12-28": 158.26, "2026-12-29": 159.0, "2026-12-30": None}
assert ur.merge(old, new, "2026-12-28") == {**old, "2026-12-28": 158.26}
try:
    ur.merge(old, {"2026-12-28": 15.8}, "2026-12-28")
    raise SystemExit("Falscher Kurs wurde übernommen")
except ValueError:
    pass
# Ausgabe ist gültig und nach Jahren getrennt
j = json.loads(ur.dump({"2025-12-30": 135.36, **old}))["basisindex"]
assert list(j["schlusskurse"]) == ["2025", "2026"] and j["stand"] == "2026-12-23" and j["isin"] == "IE00BK5BQT80"
# Gespeicherte Datei: lückenlos bis zu ihrem Stand, keine Stückzahlen oder Beträge
f = json.loads((root / "data/raketen.json").read_text(encoding="utf-8"))["basisindex"]
closes = {d: c for y in f["schlusskurse"].values() for d, c in y.items()}
assert ur.missing(closes, f["stand"]) == [], ur.missing(closes, f["stand"])
assert set(f) == {"name", "isin", "ticker", "boerse", "waehrung", "stand", "schlusskurse"}
print("Kursraketen: alle Tests bestanden")
