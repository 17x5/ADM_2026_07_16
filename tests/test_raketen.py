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
# US-Feiertage wie von der NYSE publiziert
from datetime import date, datetime, timezone
days = lambda y: ",".join(sorted(d.isoformat()[5:] for d in ur.us_holidays(y)))
assert days(2026) == "01-01,01-19,02-16,04-03,05-25,06-19,07-03,09-07,11-26,12-25", days(2026)
assert days(2027) == "01-01,01-18,02-15,03-26,05-31,06-18,07-05,09-06,11-25,12-24", days(2027)
assert days(2028) == "01-17,02-21,04-14,05-29,06-19,07-04,09-04,11-23,12-25", days(2028)
# Laufender US-Tag zählt erst nach Börsenschluss
assert ur.last_us_close(datetime(2026, 12, 29, 20, 0, tzinfo=timezone.utc)) == "2026-12-28"
assert ur.last_us_close(datetime(2026, 12, 29, 21, 45, tzinfo=timezone.utc)) == "2026-12-29"
assert ur.last_us_close(datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)) == "2026-12-24"
# Ausgabe ist gültig und nach Börse und Jahr getrennt
j = json.loads(ur.dump({"basisindex": ({"2025-12-30": 135.36, **old}, {}), "us": ({"2026-12-23": 150.0}, {"2026-12-23": 0.5})}))
assert list(j["basisindex"]["schlusskurse"]) == ["2025", "2026"] and j["basisindex"]["stand"] == "2026-12-23" and j["us"]["ausschuettungen"] == {"2026-12-23": 0.5}
# Meldung: neuste mit Firmennamen im Titel, nichts Fremdes, Altes oder Unsicheres
now = datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc)
n = lambda title, days, tick="U", link="https://x.y/z": {"title": title, "publisher": "P", "link": link, "relatedTickers": [tick], "providerPublishTime": int(now.timestamp()) - days * 86400}
got = ur.pick_news([n("Unity  jumps", 3), n("AT&T community news", 1), n("Unity falls", 1, "XX"), n("Unity old", 40), n("Unity bad", 0, link="javascript:1")], "Unity", "U", now)
assert got == {"datum": "2026-12-26", "titel": "Unity jumps", "quelle": "P", "link": "https://x.y/z"}, got
assert ur.pick_news([], "Unity", "U", now) is None
assert json.loads(ur.dump({"us": ({"2026-12-23": 150.0}, {})}, {"us": got}))["us"]["meldung"] == got
# Gespeicherte Datei: lückenlos bis zu ihrem Stand, keine Stückzahlen oder Beträge
f = json.loads((root / "data/raketen.json").read_text(encoding="utf-8"))
assert set(f) == {"basisindex", "us", *ur.STOCKS}
for key, (_, _, trading_day) in ur.SOURCES.items():
    closes = {d: c for y in f[key]["schlusskurse"].values() for d, c in y.items()}
    assert ur.missing(closes, f[key]["stand"], trading_day) == [], (key, ur.missing(closes, f[key]["stand"], trading_day))
    assert set(f[key]) - {"ausschuettungen", "isin", "meldung"} == {"name", "ticker", "boerse", "waehrung", "stand", "schlusskurse"}
print("Kursraketen: alle Tests bestanden")
