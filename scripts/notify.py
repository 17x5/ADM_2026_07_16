"""Push-Meldungen fürs Markt-Cockpit über ntfy (17.12.2026).

Läuft nach update_market.py, liest data/market.json und meldet nur Wechsel:
  1. Marktphase wechselt (S&P 500, 8 % Mindestbewegung); Gewitter erscheint / verschwindet
  2. Frühwarner wird rot / ist nicht mehr rot
  3. Erholungs-Radar wird grün / ist nicht mehr grün
  4. Grosse Tagesbewegung: VWRA und S&P 500 je ±2 % zum Vortag, danach bei ±4 %, ±6 % … (jede Stufe 1× pro Tag und Richtung)
  5. Serie: VWRA ±5 % innert 5 Handelstagen (erst wieder, wenn die Bedingung einmal weg war)
  6. Zukauf-Stufen: VWRA alle 5 % unter dem Hoch, ohne Untergrenze (jede Stufe 1×, bis zum neuen Hoch); 1, 2, 3, dann je 4 Tranchen (30.12.2026)
  7. Neues Hoch nach einer Korrektur von mindestens 10 %
  8. 200-Tage-Linie: Seitenwechsel, bestätigt durch 2 Schlusskurse
  9. Kursschub: S&P 500 +6 % in 10 Handelstagen nach einem Rücksetzer (1× pro Signal, nur Schlusskurse)
 10. Kauftag: Monatstranche, 1× pro Monat am Morgen (27.12.2026)
 11. Goldenes Kreuz / Todeskreuz: Abstand der 50- zur 200-Tage-Linie unter 5, 3 und 1 %, dann das Kreuz selbst,
     für S&P 500 und VWRA, nur Schlusskurse. Jede Stufe 1× pro Annäherung (01.01.2027)

Gegen Flattern: Ein neuer Zustand zählt erst, wenn er 2 Läufe hintereinander hält (Regel 8: 2 Schlusskurse).
Alle Ereignisse eines Laufs kommen gebündelt in EINER Meldung.
Stumm schalten: in der ntfy-App. Ein Schalter im Cockpit geht nicht, ntfy sperrt seit 16.12.2026 Nachrichten von Webseiten.
Kanal: GitHub-Secret NTFY_TOPIC. Fehlt es, werden die Meldungen nur ausgegeben.
Start: python scripts/notify.py
"""
import json
import os
import sys
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from update_market import six_trading_day

MARKET_FILE = Path("data/market.json")
STATE_FILE = Path("data/notify.json")
COCKPIT_URL = "https://17x5.github.io/ADM_2026_07_16/"
NTFY_URL = "https://ntfy.sh/"
TZ = ZoneInfo("Europe/Zurich")

CONFIRM_RUNS = 2            # so viele Läufe muss ein neuer Zustand halten
MOVE_PCT = 2.0              # Regel 4: Stufen in Prozent pro Tag
BUY_DAY, BUY_FIRST, BUY_FIRST_DAY = 24, "2027-01", "2027-01-05"   # Regel 10: wie BUY.day, firstMonth und firstDay im Cockpit
BUY_HOUR, BUY_LATE = 8, 3    # ab 8 Uhr; fiel der Lauf aus, bis 3 Tage später
SERIE_PCT = 5.0             # Regel 5
SERIE_DAYS = 5              # Regel 5: Handelstage
DD_STEP = 5                 # Regel 6: Stufen in Prozent unter dem Hoch, wie BUY.stepPct im Cockpit
DD_MAX = 4                  # Regel 6: höchstens so viele Tranchen pro Stufe, wie BUY.stepMax im Cockpit
CORRECTION_PCT = 10         # Regel 7: ab dann gilt es als Korrektur
CROSS_STAGES = (5, 3, 1)    # Regel 11: Abstand der beiden Linien in Prozent
CROSS_REARM = 1             # Regel 11: Stufe meldet erst wieder, wenn der Abstand so viele Punkte darüber lag
NY, NY_CLOSE = ZoneInfo("America/New_York"), (16, 15)   # Regel 11: Schlusskurs der US-Börse
SIX_CLOSE = (17, 35)        # ab dann gilt der heutige Kurs als Schlusskurs (Regel 8)

PHASE_NAMES = {"aufwaerts": "Aufwärtstrend", "ruecksetzer": "Rücksetzer", "abwaerts": "Abwärtstrend", "erholung": "Erholung"}
PHASE_ICON = {"aufwaerts": "🟢", "ruecksetzer": "🟡", "abwaerts": "🔴", "erholung": "🟡"}   # wie im Cockpit


# ── Ampeln wie im Cockpit (js/logik.js: fruehwarnerLevel, erholungLevel) ──
def fruehwarner_level(fw: dict | None) -> str:
    if not fw or not all(fw.get(k) for k in ("smallCaps", "breadth", "credit")):
        return "none"
    reds = sum(1 for k in ("smallCaps", "breadth", "credit", "bitcoin") if (fw.get(k) or {}).get("red"))
    return "red" if reds >= 3 else "yellow" if reds == 2 else "green"


def erholung_level(er: dict | None) -> str:
    if not er:
        return "none"
    greens = sum(1 for k in ("fearTurn", "vixCurve", "credit") if (er.get(k) or {}).get("green"))
    return "green" if greens >= 3 else "yellow" if greens == 2 else "red"


def fmt(x: float, n: int = 1) -> str:
    return f"{x:.{n}f}"


def pct(x: float) -> str:
    return ("+" if x > 0 else "−" if x < 0 else "") + fmt(abs(x)) + " %"


# ── Beobachtung: was zeigt market.json jetzt? ─────────────────
def observe(m: dict, now: datetime) -> dict:
    """Gibt die aktuellen Zustände zurück. Fehlt etwas, fehlt der Schlüssel (dann keine Meldung)."""
    obs = {}
    ph = m.get("phase") or {}
    if ph.get("code") in PHASE_NAMES:
        obs["phase"] = ph["code"]
        obs["gewitter"] = "on" if ph.get("symbol") == "gewitter" else "off"   # Sonne und Wolke melden bewusst nichts (zu häufig)
        obs["phaseSignals"] = ph.get("signals") or []
    th = ph.get("thrust") or {}
    if th.get("pct") is not None:
        obs["thrust"], obs["thrustPct"] = th.get("signalDate") if th.get("active") else None, th["pct"]
    ny = now.astimezone(NY)                                # Regel 11: heutiger Tag erst nach Börsenschluss
    obs["spGaps"] = line_gaps(ph.get("chart"), lambda d: d < ny.strftime("%Y-%m-%d") or (ny.hour, ny.minute) >= NY_CLOSE)
    obs["spCrosses"] = ph.get("crosses")
    fw = fruehwarner_level(m.get("fruehwarner"))
    if fw != "none":
        obs["fw"] = "red" if fw == "red" else "ok"
    er = erholung_level(m.get("erholung"))
    if er != "none":
        obs["er"] = "green" if er == "green" else "no"

    us = (m.get("rates") or {}).get("us10y") or {}
    if us.get("value") is not None:                        # US-Rendite 10 J über/unter 5 % (22.12.2026)
        obs["us10y"], obs["us10yVal"] = "above" if us["value"] >= 5 else "below", us["value"]

    sp = (m.get("quotes") or {}).get("sp500") or {}
    if sp.get("changePct") is not None and sp.get("date") and sp.get("value"):
        obs["spMove"] = (sp["changePct"], sp["date"], f"{sp['value']:,.0f}".replace(",", "'"))

    w = (m.get("etfs") or {}).get("world") or {}
    if w.get("price") is None or w.get("stale"):
        return obs
    price, day = w["price"], w.get("date")
    obs["price"], obs["day"] = price, day

    chg = w.get("changePct")
    if chg is not None:
        obs["etfMove"] = (chg, day, f"{fmt(price, 2)} CHF")

    chart = w.get("chart") or []
    past = [r for r in chart if r[0] < day and r[1] is not None]
    if len(past) >= SERIE_DAYS:
        base = past[-SERIE_DAYS][1]                        # Schluss vor 5 Handelstagen
        s = (price / base - 1) * 100
        obs["serie"] = "up" if s >= SERIE_PCT else "down" if s <= -SERIE_PCT else "no"
        obs["seriePct"] = s

    high, dd = w.get("high"), w.get("drawdownPct")
    if high:                                               # ungerundet rechnen, gleich wie das Cockpit
        dd, obs["high"] = (price / high - 1) * 100, high
    if dd is not None:
        obs["dd"] = dd
        obs["ddStage"] = int((-dd) / DD_STEP + 1e-9) * DD_STEP if dd < 0 else 0

    # Regel 8: nur Schlusskurse. Der heutige Kurs zählt erst nach Börsenschluss SIX.
    closed = day < now.strftime("%Y-%m-%d") or (now.hour, now.minute) >= SIX_CLOSE
    obs["etfGaps"] = line_gaps(chart, lambda d: d < day or closed)
    obs["etfCrosses"] = w.get("crosses")
    rows = [r for r in chart if r[1] is not None and r[2] is not None and (r[0] < day or closed)]
    if len(rows) >= 2:
        sides = ["above" if r[1] >= r[2] else "below" for r in rows[-2:]]
        if sides[0] == sides[1]:
            obs["trend"] = sides[0]
    if w.get("sma200") is not None:
        obs["sma200"] = w["sma200"]
    return obs


# ── Bestätigung über 2 Läufe ──────────────────────────────────
def confirm(state: dict, key: str, value) -> tuple[bool, object]:
    """Gibt (gewechselt, alter Wert) zurück. Beim allerersten Mal: übernehmen ohne Meldung."""
    conf, pend = state.setdefault("confirmed", {}), state.setdefault("pending", {})
    if key not in conf:
        conf[key] = value
        return False, None
    if value == conf[key]:
        pend.pop(key, None)
        return False, None
    p = pend.get(key)
    runs = p["runs"] + 1 if p and p["value"] == value else 1
    if runs < CONFIRM_RUNS:
        pend[key] = {"value": value, "runs": runs}
        return False, None
    pend.pop(key, None)
    old, conf[key] = conf[key], value
    return True, old


# ── Regel 4: grosse Tagesbewegung in 2-%-Stufen ───────────────
def big_move(state: dict, key: str, name: str, move: tuple, now: datetime) -> tuple[str, int] | None:
    chg, day, price = move
    pend, sent = state.setdefault("pending", {}), state.setdefault("sent", {})
    stage, side = int(abs(chg) / MOVE_PCT + 1e-9) * int(MOVE_PCT), "up" if chg > 0 else "down"
    done = sent.get(key) if isinstance(sent.get(key), dict) and sent[key].get("day") == day else {"day": day}
    if stage <= done.get(side, 0):
        pend.pop(key, None)
        return None
    p = pend.get(key) or {}
    runs = p["runs"] + 1 if p.get("day") == day and p.get("side") == side else 1
    if runs < CONFIRM_RUNS:
        pend[key] = {"side": side, "runs": runs, "day": day}
        return None
    pend.pop(key, None)
    sent[key] = {**done, side: stage}
    when = "heute" if day == now.strftime("%Y-%m-%d") else f"am {day[8:]}.{day[5:7]}."
    return f"{'📈' if side == 'up' else '📉'} {name} {pct(chg)} {when} ({price})", (5 if side == "down" else 4) if stage >= 4 else 3


# ── Regel 11: goldenes Kreuz und Todeskreuz ───────────────────
def line_gaps(chart: list | None, closed) -> list[tuple[str, float]]:
    """[(Datum, Abstand der 50- zur 200-Tage-Linie in %)], nur fertige Handelstage. Zeile: [Datum, Schluss, 200, 50]"""
    return [(r[0], (r[3] / r[2] - 1) * 100) for r in chart or [] if len(r) > 3 and r[2] and r[3] and closed(r[0])]


def cross_line(state: dict, key: str, name: str, gaps: list[tuple[str, float]], crosses: list | None) -> tuple[str, int] | None:
    day, gap = gaps[-1]
    last = next((list(c) for c in reversed(crosses or []) if c[0] <= day), None)
    box, old = state.setdefault("kreuz", {}), state.get("kreuz", {}).get(key)
    done = {s for s in (old["done"] if old else []) if abs(gap) <= s + CROSS_REARM}
    hit = {s for s in CROSS_STAGES if abs(gap) < s} - done
    crossed = bool(old and last and old.get("cross") and last[1] != old["cross"][1])
    box[key] = {"done": sorted(CROSS_STAGES if crossed else done | hit), "cross": last}
    if not old:                                            # erster Lauf: Stand übernehmen ohne Meldung
        return None
    if crossed:
        return (f"❌ {name}: TODESKREUZ am {last[0][8:]}.{last[0][5:7]}. – 50-Tage-Linie unter die 200-Tage-Linie gefallen", 4) if last[1] == "tod" \
            else (f"✨ {name}: GOLDENES KREUZ am {last[0][8:]}.{last[0][5:7]}. – 50-Tage-Linie über die 200-Tage-Linie gestiegen", 4)
    if not hit:
        return None
    week = (date.fromisoformat(day) - timedelta(days=7)).isoformat()
    before = next((g for d, g in reversed(gaps) if d <= week), None)
    ago = f", vor einer Woche {fmt(abs(before))} %" if before is not None and (before > 0) == (gap > 0) else ""
    what = "Todeskreuz" if gap > 0 else "Goldenes Kreuz"
    return f"{'⚠️' if gap > 0 else '🌤'} {name}: Abstand 50/200 Tage noch {fmt(abs(gap))} %{ago}. {what} {'steht kurz bevor' if min(hit) == 1 else 'möglich'}", 4 if min(hit) == 1 else 3


# ── Regel 10: Kauftag ─────────────────────────────────────────
def shift_month(month: str, n: int) -> str:
    k = int(month[:4]) * 12 + int(month[5:7]) - 1 + n
    return f"{k // 12}-{k % 12 + 1:02d}"


def buy_day(month: str) -> date:
    """Kauftag der Tranche "JJJJ-MM": der 24. des Vormonats, sonst der nächste Börsentag."""
    if month == BUY_FIRST:
        return date.fromisoformat(BUY_FIRST_DAY)
    d = date.fromisoformat(f"{shift_month(month, -1)}-{BUY_DAY:02d}")
    while not six_trading_day(d):
        d = date.fromordinal(d.toordinal() + 1)
    return d


def buy_line(state: dict, now: datetime, price: float | None) -> tuple[str, int] | None:
    month, sent = shift_month(now.strftime("%Y-%m"), 1), state.setdefault("sent", {})
    while buy_day(month) > now.date():
        month = shift_month(month, -1)
    if month < BUY_FIRST or sent.get("buy") == month or now.hour < BUY_HOUR:
        return None
    late = (now.date() - buy_day(month)).days
    if not 0 <= late <= BUY_LATE:
        return None
    sent["buy"] = month
    when = "Heute ist Kauftag" if late == 0 else f"Kauftag war am {buy_day(month):%d.%m.}"
    return f"🛒 {when}: 1 Tranche kaufen" + (f" (letzter Kurs {fmt(price, 2)} CHF)" if price else ""), 4


# ── Regeln ────────────────────────────────────────────────────
def evaluate(m: dict, state: dict, now: datetime) -> list[tuple[str, int]]:
    """Gibt die Meldungszeilen zurück: (Text, Priorität 3–5). Ändert state."""
    obs, lines = observe(m, now), []
    buy = buy_line(state, now, obs.get("price"))
    if buy:
        lines.append(buy)

    if "phase" in obs:
        changed, old = confirm(state, "phase", obs["phase"])
        if changed:
            new = obs["phase"]
            lines.append((f"{PHASE_ICON[new]} Marktphase: {PHASE_NAMES[old]} → {PHASE_NAMES[new].upper()}", 5 if new == "abwaerts" else 4))
        changed, _ = confirm(state, "gewitter", obs["gewitter"])
        if changed:
            why = ", ".join(obs["phaseSignals"]) or "Abwärtstrend"
            lines.append((f"⛈ Gewitter: {why}", 4) if obs["gewitter"] == "on" else ("🌥 Gewitter vorbei", 3))

    if "fw" in obs:
        changed, _ = confirm(state, "fw", obs["fw"])
        if changed:
            lines.append(("🔴 Frühwarner: jetzt ROT – Risiko steigt", 5) if obs["fw"] == "red"
                         else ("🟡 Frühwarner: nicht mehr rot – Entwarnung", 4))

    if "er" in obs:
        changed, _ = confirm(state, "er", obs["er"])
        if changed:
            lines.append(("🟢 Erholungs-Radar: jetzt GRÜN – Panik lässt nach", 4) if obs["er"] == "green"
                         else ("🟡 Erholungs-Radar: nicht mehr grün", 3))

    if "us10y" in obs:
        changed, _ = confirm(state, "us10y", obs["us10y"])
        if changed:
            lines.append((f"🏦 US-Rendite 10 J über 5 % ({fmt(obs['us10yVal'], 2)} %) – Anleihen werden zur Alternative", 4) if obs["us10y"] == "above"
                         else (f"🏦 US-Rendite 10 J wieder unter 5 % ({fmt(obs['us10yVal'], 2)} %)", 3))

    if obs.get("thrust"):                                 # Schlusskurse stehen fest: keine Bestätigung über 2 Läufe nötig
        sent = state.setdefault("sent", {})
        if sent.get("thrust") != obs["thrust"]:
            sent["thrust"] = obs["thrust"]
            lines.append((f"🚀 Kursschub: S&P 500 {pct(obs['thrustPct'])} in 10 Handelstagen – es geht vorwärts (Wende noch nicht sicher)", 4))

    for key, name in (("etfMove", "Mein ETF"), ("spMove", "S&P 500")):
        line = big_move(state, key, name, obs[key], now) if key in obs else None
        if line:
            lines.append(line)

    for key, name in (("etf", "Mein ETF"), ("sp", "S&P 500")):
        line = cross_line(state, key, name, obs[f"{key}Gaps"], obs[f"{key}Crosses"]) if obs.get(f"{key}Gaps") else None
        if line:
            lines.append(line)

    if "serie" in obs:
        changed, _ = confirm(state, "serie", obs["serie"])
        if changed and obs["serie"] != "no":
            up = obs["serie"] == "up"
            lines.append((f"{'📈' if up else '📉'} VWRA {pct(obs['seriePct'])} in {SERIE_DAYS} Handelstagen", 4))

    if "ddStage" in obs:
        stage, done = obs["ddStage"], state.get("ddDone", 0)
        if obs["dd"] >= -0.01:                             # neues Hoch
            if state.get("correction"):
                lines.append((f"🏔️ VWRA auf neuem Hoch ({fmt(obs['price'], 2)} CHF) – Korrektur vorbei", 4))
            state["ddDone"], state["correction"] = 0, False
            state.get("pending", {}).pop("dd", None)
        elif stage > done:
            p = state.setdefault("pending", {}).get("dd")
            runs = p["runs"] + 1 if p and p["value"] == stage else 1
            if runs >= CONFIRM_RUNS:
                state["pending"].pop("dd", None)
                n = sum(min(k, DD_MAX) for k in range(done // DD_STEP + 1, stage // DD_STEP + 1))   # übersprungene Stufen zählen mit
                state["ddDone"] = stage
                state["correction"] = bool(state.get("correction")) or stage >= CORRECTION_PCT
                limit = f", Kaufgrenze {fmt(int(obs['high'] * (100 - stage) + 1e-6) / 100, 2)} CHF" if "high" in obs else ""
                lines.append((f"🛒 Zukauf-Stufe −{stage} % erreicht, {n} {'Tranche' if n == 1 else 'Tranchen'} kaufen: VWRA {fmt(-obs['dd'])} % unter dem Hoch ({fmt(obs['price'], 2)} CHF{limit})", 5 if stage >= 15 else 4))
            else:
                state["pending"]["dd"] = {"value": stage, "runs": runs}
        else:
            state.get("pending", {}).pop("dd", None)

    if "trend" in obs:                                    # beide letzten Schlusskurse auf derselben Seite
        conf = state.setdefault("confirmed", {})
        if "trend" not in conf:
            conf["trend"] = obs["trend"]
        elif conf["trend"] != obs["trend"]:
            conf["trend"] = obs["trend"]
            sma = f" ({fmt(obs['sma200'], 2)})" if "sma200" in obs else ""
            lines.append(("📈 VWRA wieder ÜBER der 200-Tage-Linie" + sma, 4) if obs["trend"] == "above"
                         else ("📉 VWRA UNTER die 200-Tage-Linie gefallen" + sma, 5))
    return lines


# ── Versand ───────────────────────────────────────────────────
def send(topic: str, lines: list[tuple[str, int]]) -> None:
    body = {
        "topic": topic,
        "title": "Markt-Cockpit",
        "message": "\n".join(t for t, _ in lines),
        "priority": max(p for _, p in lines),
        "click": COCKPIT_URL,
        "tags": ["chart_with_upwards_trend"],
    }
    req = urllib.request.Request(NTFY_URL, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        r.read()


def main() -> int:
    m = json.loads(MARKET_FILE.read_text(encoding="utf-8"))
    try:
        state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        state = {}
    lines = evaluate(m, state, datetime.now(TZ))
    topic = os.environ.get("NTFY_TOPIC", "").strip()
    if lines:
        print("Meldung:\n" + "\n".join(t for t, _ in lines))
        if topic:
            try:
                send(topic, lines)
            except Exception as e:                        # Zustand nicht speichern: nächster Lauf versucht es erneut
                print(f"Versand fehlgeschlagen: {e}", file=sys.stderr)
                return 0
        else:
            print("NTFY_TOPIC fehlt: nichts verschickt.")
    else:
        print("Keine Meldung.")
    STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
