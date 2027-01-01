"""Tests für die Push-Meldungen. Start: python3 tests/test_notify.py"""
import copy
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from notify import TZ, buy_day, erholung_level, evaluate, fruehwarner_level  # noqa: E402

DAY = datetime(2026, 12, 17, 10, 7, tzinfo=TZ)
EVENING = datetime(2026, 12, 17, 18, 7, tzinfo=TZ)


def chart(closes, sma=100.0, last_day=17):
    """Schlusskurse bis zum 17.12.; die letzte Zeile ist 'heute'."""
    n = len(closes)
    return [[f"2026-12-{last_day - n + 1 + i:02d}" if last_day - n + 1 + i > 0 else f"2026-11-{30 + last_day - n + 1 + i:02d}",
             c, sma] for i, c in enumerate(closes)]


def market(phase="aufwaerts", symbol=None, fw_reds=1, er_greens=1, price=101.0, prev=100.0, dd=-3.0, closes=None, sma=100.0):
    fw = {k: {"red": i < fw_reds} for i, k in enumerate(["smallCaps", "breadth", "credit", "bitcoin"])}
    er = {k: {"green": i < er_greens} for i, k in enumerate(["fearTurn", "vixCurve", "credit"])}
    closes = closes or [100.0] * 8 + [prev, price]
    return {"phase": {"code": phase, "symbol": symbol, "signals": ["VIX steigt", "Credit Spreads steigen"] if symbol else []},
            "fruehwarner": fw, "erholung": er,
            "etfs": {"world": {"price": price, "prevClose": prev, "changePct": round((price / prev - 1) * 100, 2),
                               "date": "2026-12-17", "stale": False, "sma200": sma, "drawdownPct": dd,
                               "chart": chart(closes, sma)}}}


def run(m, state, now=DAY):
    return [t for t, _ in evaluate(copy.deepcopy(m), state, now)]


# ── Ampeln exakt wie im Cockpit ───────────────────────────────
assert fruehwarner_level(None) == "none"
assert fruehwarner_level({"smallCaps": {"red": True}, "breadth": {"red": True}}) == "none"   # Kernsignal fehlt
assert fruehwarner_level(market(fw_reds=1)["fruehwarner"]) == "green"
assert fruehwarner_level(market(fw_reds=2)["fruehwarner"]) == "yellow"
assert fruehwarner_level(market(fw_reds=3)["fruehwarner"]) == "red"
assert fruehwarner_level(market(fw_reds=4)["fruehwarner"]) == "red"
assert erholung_level(market(er_greens=1)["erholung"]) == "red"
assert erholung_level(market(er_greens=2)["erholung"]) == "yellow"
assert erholung_level(market(er_greens=3)["erholung"]) == "green"

# ── Erster Lauf: nur Ausgangslage merken, keine Meldung ───────
s = {}
assert run(market(fw_reds=4, er_greens=3, phase="abwaerts"), s) == []

# ── Frühwarner: braucht 2 Läufe, flattern meldet nichts ───────
s = {}
run(market(fw_reds=2), s)
assert run(market(fw_reds=3), s) == []                   # 1. Lauf rot: noch nicht
assert run(market(fw_reds=2), s) == []                   # zurück: nichts
assert run(market(fw_reds=3), s) == []
out = run(market(fw_reds=3), s)
assert len(out) == 1 and "ROT" in out[0], out
assert run(market(fw_reds=4), s) == []                   # bleibt rot: keine Wiederholung
assert run(market(fw_reds=1), s) == []
assert "nicht mehr rot" in run(market(fw_reds=1), s)[0]
assert run(market(fw_reds=2), s) == []                   # grün ↔ gelb ist kein Ereignis
assert run(market(fw_reds=2), s) == []

# ── Erholungs-Radar ───────────────────────────────────────────
s = {}
run(market(er_greens=2), s)
run(market(er_greens=3), s)
assert "GRÜN" in run(market(er_greens=3), s)[0]

# ── Marktphase und Blitz (17.12.2026) ─────────────────────────
s = {}
run(market(phase="aufwaerts"), s)
assert run(market(phase="ruecksetzer"), s) == []
out = run(market(phase="ruecksetzer"), s)
assert out == ["🟡 Marktphase: Aufwärtstrend → RÜCKSETZER"], out
s = {}
run(market(), s)
assert run(market(symbol="wolke"), s) == [] and run(market(symbol="sonne"), s) == []   # Sonne und Wolke melden nie
run(market(symbol="gewitter"), s)
out = run(market(symbol="gewitter"), s)
assert out == ["⛈ Gewitter: VIX steigt, Credit Spreads steigen"], out

# ── Kursschub (18.12.2026): 1× pro Signal ─────────────────────
def thrust(active, date, pct=6.4):
    m = market(phase="ruecksetzer")
    m["phase"]["thrust"] = {"pct": pct, "active": active, "signalDate": date}
    return m


s = {}
assert run(thrust(False, "2026-04-13", -2.8), s) == []   # altes Signal, nicht aktiv: nichts
out = run(thrust(True, "2026-12-21"), s)
assert len(out) == 1 and "Kursschub: S&P 500 +6.4 %" in out[0], out
assert run(thrust(True, "2026-12-21"), s) == [] and run(thrust(False, "2026-12-21"), s) == []   # keine Wiederholung
assert run(thrust(True, "2026-12-21"), s) == []
assert len(run(thrust(True, "2027-03-01"), s)) == 1      # neues Signal

# ── Grosse Tagesbewegung: ETF und S&P 500 in 2-%-Stufen, je 2 Läufe ──
s = {}
run(market(), s)
assert run(market(price=97.5, prev=100.0), s) == []
out = run(market(price=97.5, prev=100.0), s)
assert out == ["📉 Mein ETF −2.5 % heute (97.50 CHF)"], out
assert run(market(price=96.5, prev=100.0), s) == run(market(price=96.5, prev=100.0), s) == []   # gleiche Stufe
assert run(market(price=95.8, prev=100.0), s) == []
assert "−4.2 %" in run(market(price=95.8, prev=100.0), s)[0]                                   # nächste Stufe
assert run(market(price=97.0, prev=100.0), s) == run(market(price=97.0, prev=100.0), s) == []   # zurück: still
s = {"sent": {"shock": "2026-12-17"}, "pending": {}}                                           # alter Zustand stört nicht
run(market(price=98.5, prev=100.0), s)
assert run(market(price=98.1, prev=100.0), s) == []                                            # −1.9 %: nichts


def sp(chg, day="2026-12-17"):
    return {**market(), "quotes": {"sp500": {"value": 7275.4, "changePct": chg, "date": day}}}


s = {}
run(sp(0.5), s)
assert run(sp(-2.1), s) == []
assert run(sp(-2.1), s) == ["📉 S&P 500 −2.1 % heute (7'275)"]
assert run(sp(2.2, "2026-12-16"), s) == []
assert run(sp(2.2, "2026-12-16"), s) == ["📈 S&P 500 +2.2 % am 16.12. (7'275)"]

# ── Kauftag: 1× pro Monat am Morgen ───────────────────────────
at = lambda *a: datetime(*a, tzinfo=TZ)
s = {}
run(market(), s)
assert run(market(), s, at(2026, 12, 7, 9, 0)) == []                    # Start erst im Januar 2027
assert run(market(), s, at(2027, 1, 4, 9, 0)) == []
assert run(market(), s, at(2027, 1, 5, 6, 30)) == []                    # zu früh am Morgen
assert run(market(), s, at(2027, 1, 5, 8, 5)) == ["🛒 Heute ist Kauftag: 1 Tranche kaufen (letzter Kurs 101.00 CHF)"]
assert run(market(), s, at(2027, 1, 5, 8, 35)) == run(market(), s, at(2027, 1, 6, 8, 5)) == []   # nur einmal
assert run(market(), s, at(2027, 1, 27, 8, 5)) == ["🛒 Kauftag war am 25.01.: 1 Tranche kaufen (letzter Kurs 101.00 CHF)"]   # Lauf ausgefallen
assert run(market(), s, at(2027, 2, 5, 8, 5)) == []                     # der 5. gilt nicht mehr
assert run(market(), s, at(2027, 3, 20, 8, 5)) == []                    # zu spät: still
assert run(market(), s, at(2027, 12, 27, 8, 5)) == ["🛒 Heute ist Kauftag: 1 Tranche kaufen (letzter Kurs 101.00 CHF)"]   # Weihnachten verschiebt, Jahreswechsel
assert [f"{buy_day(x)}" for x in ("2027-01", "2027-02", "2027-03", "2027-05", "2028-01", "2030-06")] == ["2027-01-05", "2027-01-25", "2027-02-24", "2027-04-26", "2027-12-27", "2030-05-24"]   # wie im Cockpit

# ── Serie ±5 % in 5 Handelstagen ──────────────────────────────
s = {}
calm = [100.0] * 10
slide = [100.0] * 5 + [99, 98, 97, 96, 94.5]            # −5,5 % ohne einen Schocktag
run(market(price=100.0, prev=100.0, closes=calm), s)
run(market(price=94.5, prev=96.0, closes=slide), s)
out = run(market(price=94.5, prev=96.0, closes=slide), s)
assert len(out) == 1 and "5 Handelstagen" in out[0], out
assert run(market(price=94.5, prev=96.0, closes=slide), s) == []   # bleibt: keine Wiederholung

# ── Verlust vom Hoch und neues Hoch ───────────────────────────
s = {}
run(market(dd=-4), s)
assert run(market(dd=-10.5), s) == []
assert "Stufe −10 % erreicht, 3 Tranchen kaufen:" in run(market(dd=-10.5), s)[0]   # −5 % übersprungen: 1 + 2
assert run(market(dd=-12), s) == []                       # Stufe 10 schon gemeldet
assert run(market(dd=-16), s) == []
assert "Stufe −15 % erreicht, 3 Tranchen kaufen:" in run(market(dd=-16), s)[0]
assert run(market(dd=-11), s) == []                       # Erholung innerhalb: nichts
assert "neuem Hoch" in run(market(dd=0), s)[0]
assert run(market(dd=-10.5), s) == []                     # nach neuem Hoch wieder scharf
assert "Stufe −10 %" in run(market(dd=-10.5), s)[0]
s = {}
run(market(dd=-5), s)
assert "Stufe −5 % erreicht, 1 Tranche kaufen:" in run(market(dd=-5), s)[0]            # 23.12.2026: ab −5 %, alle 5 %, ohne Untergrenze
assert run(market(dd=-4), s) == [] and run(market(dd=-5.5), s) == [] and run(market(dd=-5.5), s) == []   # jede Stufe 1×
assert run(market(dd=-41), s) == []
assert "Stufe −40 %" in run(market(dd=-41), s)[0]
m = market(price=154.26, prev=154.0, closes=[154.0] * 10, sma=150.0)
m["etfs"]["world"].update(high=162.38, drawdownPct=-5.0)
s = {}
assert run(m, s) == []
assert "Kaufgrenze 154.26 CHF" in run(m, s)[0]
m["etfs"]["world"]["price"] = 154.27                       # ein Rappen darüber: keine Stufe
s = {}
assert run(m, s) == [] and not any("Stufe" in t for t in run(m, s))
s = {}
run(market(dd=-5), s)
run(market(dd=-5), s)
assert run(market(dd=0), s) == []                          # neues Hoch ohne Korrektur: keine Meldung

# ── 200-Tage-Linie: 2 Schlusskurse, heute erst nach Börsenschluss ─
s = {}
above = [102.0] * 10
run(market(price=102, prev=102, closes=above), s, EVENING)
one_below = [102.0] * 8 + [102.0, 99.0]
assert run(market(price=99, prev=102, closes=one_below), s, EVENING) == []   # erst 1 Schluss darunter
two_below = [102.0] * 8 + [99.0, 98.5]
assert run(market(price=98.5, prev=99, closes=two_below), s, DAY) == []      # heute zählt tagsüber noch nicht
out = run(market(price=98.5, prev=99, closes=two_below), s, EVENING)
assert len(out) == 1 and "UNTER die 200-Tage-Linie" in out[0], out
assert run(market(price=98.5, prev=99, closes=two_below), s, EVENING) == []  # gleicher Schluss: nicht doppelt

# ── Gebündelt: mehrere Ereignisse in einem Lauf ───────────────
s = {}
run(market(phase="aufwaerts", fw_reds=2), s)
run(market(phase="ruecksetzer", fw_reds=3, price=96, prev=100), s)
out = run(market(phase="ruecksetzer", fw_reds=3, price=96, prev=100), s)
assert len(out) == 3, out

# ── Fehlende oder veraltete Daten: keine Meldung, kein Absturz ─
s = {}
run(market(), s)
m = market(price=90, prev=100)
m["etfs"]["world"]["stale"] = True
assert run(m, s) == [] and run(m, s) == []
assert run({}, s) == []

# ── Kreuze: Abstand 50/200 in Stufen, dann das Kreuz ──────────
def lines(gaps, crosses=(), etf=False, m=None):
    """Ein Wert pro Kalendertag bis zum 17.12.; Abstand in Prozent."""
    first = date(2026, 12, 17) - timedelta(days=len(gaps) - 1)
    rows = [[(first + timedelta(days=i)).isoformat(), 100.0, 100.0, 100.0 + g] for i, g in enumerate(gaps)]
    m = m or market()
    box = m["etfs"]["world"] if etf else m["phase"]
    box["chart"], box["crosses"] = rows, [list(c) for c in crosses]
    return m


NIGHT = datetime(2026, 12, 17, 22, 35, tzinfo=TZ)
OLD = ("2026-07-01", "gold")
kreuz = lambda m, s, now=NIGHT: [t for t in run(m, s, now) if "50" in t and "Tage" in t and "VWRA" not in t]  # noqa: E731
s = {}
assert kreuz(lines([6.5] * 9, [OLD]), s) == []                                      # erster Lauf still
assert kreuz(lines([5.4] + [5.0] * 7 + [4.9], [OLD]), s, datetime(2026, 12, 17, 20, 0, tzinfo=TZ)) == []   # US-Börse noch offen
out = kreuz(lines([6.0, 5.4] + [5.0] * 6 + [4.9], [OLD]), s)
assert out == ["⚠️ S&P 500: Abstand 50/200 Tage noch 4.9 %, vor einer Woche 5.4 %. Todeskreuz möglich"], out
assert kreuz(lines([5.4] * 8 + [4.9], [OLD]), s) == []                              # nicht doppelt
assert kreuz(lines([5.4] * 8 + [5.3], [OLD]), s) == [] and kreuz(lines([5.4] * 8 + [4.8], [OLD]), s) == []   # Flattern um 5 %
assert "noch 2.9 %" in kreuz(lines([3.5] * 8 + [2.9], [OLD]), s)[0]
assert "steht kurz bevor" in kreuz(lines([1.5] * 8 + [0.9], [OLD]), s)[0]
TOD = ("2026-12-17", "tod")
assert kreuz(lines([0.5] * 8 + [-0.1], [OLD, TOD]), s, datetime(2026, 12, 17, 20, 0, tzinfo=TZ)) == []      # Kreuz zählt erst mit Schlusskurs
out = kreuz(lines([0.5] * 8 + [-0.1], [OLD, TOD]), s)
assert out == ["❌ S&P 500: TODESKREUZ am 17.12. – 50-Tage-Linie unter die 200-Tage-Linie gefallen"], out
assert kreuz(lines([0.5] * 8 + [-0.2], [OLD, TOD]), s) == []
assert kreuz(lines([-5] * 8 + [-6.5], [OLD, TOD]), s) == []                         # weit weg: Stufen wieder scharf
out = kreuz(lines([-6] * 8 + [-2.5], [OLD, TOD]), s)
assert len(out) == 1 and "Goldenes Kreuz möglich" in out[0], out                    # zwei Stufen auf einmal: eine Meldung
assert "GOLDENES KREUZ" in kreuz(lines([-0.5] * 8 + [0.1], [OLD, TOD, ("2026-12-17", "gold")]), s)[0]
s = {}
kreuz(lines([4.0] * 9, [OLD], etf=True), s)
assert "Mein ETF: Abstand" in kreuz(lines([3.2] * 8 + [2.8], [OLD], etf=True), s)[0]

print("test_notify: alle Tests bestanden")
