// Regeln und Berechnung: Ampeln, Lagebild, Phasen, Kaufplan. Zeichnet nichts.
"use strict";

/* ════════════════════════════════════════════════════════════
   KONFIGURATION
   ════════════════════════════════════════════════════════════ */

const CONFIG = {
  retryPauseMs: 20e3,          // Pause vor einer Wiederholung, sonst lehnt Google ab
  dataUrl: "data/market.json",          // erzeugt von .github/workflows/update-market.yml
  workerUrl: "https://adm-dashboard-proxy-google-api.siciliano-735.workers.dev",
  refreshUrl: "https://cockpit-refresh.siciliano-735.workers.dev",   // URL des Workers "cockpit-refresh"
  refreshMinutes: 5,
  staleMinutes: 90,                     // ältere Daten werden gelb markiert (bei offener Börse)
  maxAgeHours: 24,                      // älter als das: immer gelb und "veraltet"
  bottomFinderUrl: "https://de.tradingview.com/script/9iof2PC9/",
  tradingViewUrl: "https://www.tradingview.com/chart/NQ4ANQk2/?symbol=SIX%3AVWRA",
  storage: { style: "analyseStyleLevel", aiMode: "cockpit.gemini.mode", buy: "cockpit.buy", analysis: "cockpit.fazit.v1" },
};

// Kaufplan: Kauftag ist der 24., sonst der nächste Börsentag der SIX (30.12.2026, vorher der 5.: vor dem Monatswechsel ist es meist etwas günstiger).
// Die Tranche eines Monats wird am 24. des Vormonats gekauft. Einmalige Ausnahme: Tranche Januar 2027 am 5. Januar.
const BUY = { day: 24, firstMonth: "2027-01", firstDay: "2027-01-05", countdownDays: 3, stepPct: 5, stepMax: 4, reserve: 3, reserveFrom: 20, reserveStep: 10, maxDataAgeDays: 5 };

// Gemini-Tasten: off = Stop, nie automatisch, once = einmal abfragen und danach aus, on = bei jeden neuen Marktdaten
const AI_MODES = ["off", "once", "on"];
const AI_MODE_TEXT = { off: "Stop", once: "Play", on: "Wiederholen" };
const AI_MODE_ICON = {
  off:  '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  once: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  on:   '<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
};

// Ampel-Schwellen. level() liest: ab "yellow" gelb, ab "red" rot; lowerIsWorse kehrt die Richtung um.
const T = {
  vix:          { yellow: 20,  red: 25 },
  putCall:      { yellow: 0.6, red: 0.8 },                // nur Ersatz, falls der 1-Jahres-Schnitt fehlt (siehe putCallLimits)
  fearGreed:    { greenLow: 45, greenHigh: 55, redLow: 25 },   // unter 25 rot, 45–55 grün, sonst gelb (auch extreme Gier)
  momentum:     { yellow: 75, red: 35, lowerIsWorse: true },
  breadth:      { yellow: 50, red: 35, lowerIsWorse: true },
  strength:     { yellow: 75, red: 35, lowerIsWorse: true },
  hySpread:     { yellow: 3.5, red: 5 },                  // High-Yield-Aufschlag in Prozentpunkten
  move:         { yellow: 90,  red: 120 },               // 24.12.2026: Mittelwert seit 2011 ist 73, ab 90 liegen 28 % der Tage, ab 120 noch 8 %
  cape:         { yellow: 30, red: 35 },
  us10y:        { yellow: 4.75, red: 5 },   // US-Rendite 10 J (22.12.2026): nur Anzeige, zählt nicht
  yieldCurve:   { yellow: 0.5, red: 0, lowerIsWorse: true },
  oil:          { yellow: 20,  red: 35 },                 // Abstand zum 1-Jahres-Schnitt in %, beidseitig
  gold:         { yellow: 3,   red: 7 },                  // Abstand zum 50-Tage-Schnitt in %, beidseitig (Flucht in Sicherheit ODER Notverkäufe)
  bitcoin7d:    { yellow: -5,  red: -10, lowerIsWorse: true },   // Veränderung in %, der schlechtere der beiden Werte zählt
  bitcoin30d:   { yellow: -10, red: -20, lowerIsWorse: true },
  drawdown:     { yellow: -10, red: -20, lowerIsWorse: true },   // Abstand zum Allzeithoch in %: ab −10 % Korrektur, ab −20 % Bärenmarkt
  vixCurve:     { yellow: 0.95, red: 1 },                // VIX ÷ VIX3M: bis 0,95 entspannt (wie Erholungs-Radar), über 1 Panik
  stress:       { yellow: 0,   red: 1 },                  // Finanzstress-Index St. Louis Fed: 0 = Durchschnitt
  sahm:         { yellow: 0.3, red: 0.5 },                // Sahm-Regel: ab 0,5 Rezessionssignal
  // Stimmung fürs Lagebild (23.12.2026, ersetzt die Elliott-Wellen): nur der aktuelle Wert zählt
  mood: { panicFear: 30, panicVix: 28, overheated: 76, thinBreadth: 35, thinFear: 35 },
};

// Ersetzt die Elliott-Wellen: Deren Zählung ist nicht eindeutig (Test 2021–2026: ~30 Wechsel pro Jahr, Ergebnis abhängig vom Startpunkt).
const MPHASE = {
  // level = Ampel fürs Scoring; color = Anzeige nach Risiko im Test (Grün 9 %, Gelb 26 %, Orange 33 %, Rot 35 %), 18.12.2026
  aufwaerts:   { label: "Aufwärtstrend", short: "Aufwärts", level: "green",  color: "#3FA34D", past: "#8EC398", ink: "#fff" },
  ruecksetzer: { label: "Rücksetzer",    short: "Rücks.",   level: "yellow", color: "#F08A24", past: "#EDB27E", ink: "#0B0E13" },
  abwaerts:    { label: "Abwärtstrend",  short: "Abwärts",  level: "red",    color: "#E5533D", past: "#E49A90", ink: "#fff" },
  erholung:    { label: "Erholung",      short: "Erhol.",   level: "yellow", color: "#F2C230", past: "#EBD389", ink: "#0B0E13" },
};
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const longDate = (iso) => iso ? `${Number(iso.slice(8, 10))}. ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "–";
const daysSince = (iso, today) => Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${iso}T12:00:00Z`)) / 864e5);
// Phase an einem Datum aus dem gespeicherten Verlauf [[Start, Phase], ...]
function phaseAt(ph, date) {
  const h = ph?.history;
  if (!h?.length || !date || date < h[0][0]) return null;
  let c = null;
  for (const [d, code] of h) { if (d > date) break; c = code; }
  return c;
}
// Anzeige im Nachhinein (18.12.2026): Eine neue Richtung beginnt am Wendepunkt (Hoch bzw. Tief), nicht erst bei der 8-%-Bestätigung.
// Nur für Kachel und Fenster; Score, Lagebild und Push bleiben bei der Bestätigung.
const PHASE_UP = { aufwaerts: true, erholung: true };
function phaseView(mp) {
  const h = (mp.history || []).map((x) => [...x]), c = mp.chart || [];
  let legStart = c[0]?.[0];
  for (let i = 1; i < h.length && c.length; i++) {
    const [d, code] = h[i], prev = h[i - 1][1];
    if (!!PHASE_UP[code] === !!PHASE_UP[prev]) continue;          // gleiche Richtung: Wechsel bei der Schwelle, keine Verschiebung
    const span = c.filter((r) => r[0] >= legStart && r[0] < d);
    if (span.length) {
      const ext = span.reduce((a, r) => (PHASE_UP[prev] ? r[1] > a[1] : r[1] < a[1]) ? r : a);
      const start = c[c.indexOf(ext) + 1]?.[0];                   // neue Phase ab dem Tag nach dem Wendepunkt
      if (start && start < d && start > h[i - 1][0]) h[i][0] = start;
    }
    legStart = h[i][0];
  }
  return { ...mp, history: h, since: h.at(-1)?.[0] || mp.since, confirmed: mp.since };
}
const PHASE_DESC = "Zeigt, in welcher Phase der S&P 500 steckt: Aufwärtstrend (über dem letzten Hoch), Rücksetzer (mindestens 8 % gefallen), "
  + "Abwärtstrend (unter das letzte Tief gefallen) oder Erholung (mindestens 8 % vom Tief gestiegen). "
  + "Das Wetter-Symbol zählt 4 eigene Signale (VIX, kleine Firmen, Durchschnittsaktie, Kredite): Sonne keines, Wolke einige, Gewitter viele. Es ist nicht dasselbe wie der Smiley Frühwarner. "
  + "Gewitter beschreibt die Lage und ist keine Verkaufsempfehlung.";

const TABS = [
  { id: "lage",   label: "Lage" },        // Lagebild, Gemini und Details (ersetzt Fazit und Diagnose, 14.12.2026)
  { id: "action", label: "Action" },
  { id: "ind",    label: "Indikatoren" },
  { id: "frage",  label: "Frage" },
];

// Welt-ETF. weight und ticker sind Fallbacks, falls market.json keine liefert.
// Der Ticker öffnet die Kursquelle (Yahoo Finance, gleiche Börse und Währung wie in data/market.json).
const ETF = { key: "world", icon: "globe", weight: 100, ticker: "VWRA.SW" };
const etfUrl = (ticker) => `https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}/`;

// key = Zeile in der Gemini-Antwort, ask = Vorgabe für den Tab Frage
const descText = (d, style) => Array.isArray(d) ? d[style] ?? d[1] : d;   // Text je Stufe oder ein Text für alle
const STYLE_LEVELS = [
  { key: "EINSTEIGER", label: "Einsteiger", ask: "Alltagssprache, kurze Sätze, jedes Fachwort zuerst einfach erklären" },
  { key: "ERFAHREN",   label: "Erfahren",   ask: "gängige Börsenbegriffe ohne Erklärung" },
  { key: "PROFI",      label: "Profi",      ask: "knapp, mit Kennzahlen und Fachbegriffen" },
];

/* ════════════════════════════════════════════════════════════
   HILFSFUNKTIONEN
   ════════════════════════════════════════════════════════════ */
const $ = (id) => document.getElementById(id);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const isNum = (n) => typeof n === "number" && Number.isFinite(n);

// Dezimalpunkt im ganzen Cockpit (27.12.2026), Tausenderstrich wie in der Schweiz üblich
const fmt = (n, digits = 2) => isNum(n)
  ? n.toLocaleString("de-CH", { minimumFractionDigits: digits, maximumFractionDigits: digits })
  : "–";

const fmtPct = (n, digits = 1) => isNum(n) ? (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n), digits) + " %" : "–";

async function fetchJSON(url, options = {}, timeoutMs = 15000, cancel = null) {
  const ctrl = new AbortController(), stop = () => ctrl.abort();
  if (cancel?.aborted) stop();
  cancel?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body: body.slice(0, 800) });
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", stop);
  }
}

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* voll oder gesperrt */ } },
};

/* ════════════════════════════════════════════════════════════
   DATEN
   ════════════════════════════════════════════════════════════ */
const loadMarket = () => fetchJSON(`${CONFIG.dataUrl}?t=${Date.now()}`);

/* ════════════════════════════════════════════════════════════
   LOGIK
   ════════════════════════════════════════════════════════════ */
function level(value, t) {
  if (!isNum(value)) return "none";
  if (t.lowerIsWorse) return value <= t.red ? "red" : value <= t.yellow ? "yellow" : "green";
  return value >= t.red ? "red" : value >= t.yellow ? "yellow" : "green";
}

// Angst & Gier: extreme Angst rot, extreme Gier gelb (Rückrechnung: danach selten Verluste)
function fearGreedLevel(v) {
  const t = T.fearGreed;
  if (!isNum(v)) return "none";
  if (v < t.redLow) return "red";
  return v >= t.greenLow && v <= t.greenHigh ? "green" : "yellow";
}

// Bitcoin: 7 und 30 Tage, die schlechtere Ampel zählt. Fehlt ein Wert, bleibt sie grau statt fälschlich grün.
function bitcoinLevel(b) {
  const lv = [level(rd(b?.pct7d, 1), T.bitcoin7d), level(rd(b?.pct30d, 1), T.bitcoin30d)];
  return ["none", "red", "yellow"].find((l) => lv.includes(l)) || "green";
}

// Auf die angezeigte Genauigkeit runden, damit Zahl und Ampelfarbe immer zusammenpassen
const rd = (v, digits = 0) => isNum(v) ? Number(v.toFixed(digits)) + 0 : null;

// Richtung ggü. Vortag aus Sicht des Marktes: worse | better | same
function trend(value, prev, lowerIsWorse = false, tolerancePct = 1) {
  if (!isNum(value) || !isNum(prev) || prev === 0) return null;   // kein Vergleich möglich: kein Pfeil
  const chg = ((value - prev) / Math.abs(prev)) * 100;
  if (Math.abs(chg) < tolerancePct) return "same";
  return (lowerIsWorse ? chg < 0 : chg > 0) ? "worse" : "better";
}

// Ampel einer Gruppe: 2+ rot = rot, 1 rot oder 2+ gelb = gelb, sonst grün
function groupLevel(levels) {
  const valid = levels.filter((l) => l !== "none");
  if (!valid.length) return "none";
  const reds = valid.filter((l) => l === "red").length;
  const yellows = valid.filter((l) => l === "yellow").length;
  return reds >= 2 ? "red" : reds === 1 || yellows >= 2 ? "yellow" : "green";
}

// Gesamt-Score: Punkte (grün 2, gelb 1, rot 0) × Gewicht, in % vom Maximum. Die angezeigte Prozentzahl ist stufenlos (SCORE_CURVES).
// Marktphase nur 0,5: bestätigt nur, was der Kurs schon getan hat (17.12.2026, ersetzt die Welle mit gleichem Gewicht).
// Erholung zählt nicht (Rückrechnung: kein verlässliches Signal).
const SCORE_WEIGHTS = { Puls: 1, Schutz: 1.5, Stimmung: 1, Fruehwarner: 2, Phase: 0.5 };
const VETO_KEYS = ["Puls", "Schutz", "Stimmung", "Fruehwarner"];   // unabhängige Risiko-Smileys
const SCORE_POINTS = { green: 2, yellow: 1, red: 0 };
const SCORE_CAP = { green: 100, yellow: 66, red: 33 };             // Prozent und Balken passen immer zur Farbe
const SCORE_FLOOR = { green: 67, yellow: 34, red: 0 };
// Prozentzahl stufenlos: Punkte 0–2 je nach Lage innerhalb der Farbe (rot 0–0,5 · gelb 0,5–1,5 · grün 1,5–2).
// Ankerpunkte [Wert, Punkte], dazwischen linear. Die Ampelfarbe rechnet weiter mit 0/1/2 (geprüfte Regel).
// Angst & Gier: bei 50 am besten, extreme Gier fällt wieder ab (Euphorie = Risiko).
const SCORE_CURVES = {
  Puls:     [[15, 2], [20, 1.5], [25, 0.5], [40, 0]],
  Schutz:   [[0.75, 2], [1, 1.5], [1.1, 0.5], [1.4, 0]],
  Stimmung: [[0, 0], [25, 0.5], [45, 1.5], [50, 2], [55, 1.5], [100, 0.5]],
};
const POINT_BAND = { red: [0, 0.5], yellow: [0.5, 1.5], green: [1.5, 2] };
function finePoints(key, lvl, value) {
  const c = SCORE_CURVES[key];
  if (!c || !isNum(value) || !POINT_BAND[lvl]) return SCORE_POINTS[lvl];
  let p = value <= c[0][0] ? c[0][1] : c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) {
    const [x0, y0] = c[i - 1], [x1, y1] = c[i];
    if (value >= x0 && value <= x1) { p = y0 + (y1 - y0) * (value - x0) / (x1 - x0); break; }
  }
  const [lo, hi] = POINT_BAND[lvl];
  return Math.min(hi, Math.max(lo, p));
}
const SEVERITY = ["green", "yellow", "red"];
const HOLD_DAYS = 3;                                               // Besserung zählt erst, wenn sie so viele Börsentage hält

// Schutz: Put/Call gegen den eigenen 1-Jahres-Schnitt (18.12.2026). Grün darunter, rot ab 10 % darüber.
// Feste Grenzen 0,6/0,8 passten seit 2022 nicht mehr: Test ab 2022 Schutz allein 0,574 → 0,699, ganzer Score 0,659 → 0,693.
function putCallLimits(avg) {
  return isNum(avg) && avg > 0 ? { yellow: rd(avg, 2), red: rd(avg * 1.1, 2) } : T.putCall;
}
// Put/Call auf die Skala von SCORE_CURVES.Schutz: 1 = Grenze gelb, 1,1 = Grenze rot
function putCallScale(v, lim) {
  if (!isNum(v)) return null;
  return v <= lim.yellow ? v / lim.yellow : v <= lim.red ? 1 + 0.1 * (v - lim.yellow) / (lim.red - lim.yellow) : 1.1 * v / lim.red;
}

// Farben der Risiko-Smileys für einen Tag (heute und Vortage nach derselben Regel)
function dayLevels(d) {
  const fg = rd(d.fearGreed), vix = rd(d.vix, 1);
  return { Puls: level(vix, T.vix), Schutz: level(rd(d.putCall, 2), putCallLimits(d.putCallAvg)), Stimmung: fearGreedLevel(fg),
    Fruehwarner: fruehwarnerLevel(d.fruehwarner), Phase: MPHASE[d.mphase]?.level || "none" };
}

// Gesamtfarbe eines einzelnen Tages. below200 = S&P 500 unter seiner 200-Tage-Linie
function dayScore(levels, below200, values) {
  let sum = 0, fine = 0, max = 0;
  Object.entries(SCORE_WEIGHTS).forEach(([k, w]) => {
    if (!(levels[k] in SCORE_POINTS)) return;
    sum += SCORE_POINTS[levels[k]] * w; fine += finePoints(k, levels[k], values?.[k]) * w; max += 2 * w;
  });
  if (!max) return { pct: null, level: "none", reason: "" };
  const pct = Math.round((sum / max) * 100), finePct = Math.round((fine / max) * 100);
  let lvl = pct >= 67 ? "green" : pct >= 34 ? "yellow" : "red", reason = "";
  if (lvl !== "red" && VETO_KEYS.filter((k) => levels[k] === "red").length >= 2) { lvl = "red"; reason = "Mindestens zwei der Ampeln Puls, Schutz, Stimmung und Frühwarner sind rot."; }
  if (lvl === "green") {
    reason = VETO_KEYS.some((k) => levels[k] === "none") || typeof below200 !== "boolean" ? "Es fehlen Daten, darum höchstens Gelb."
      : levels.Fruehwarner === "red" ? "Der Frühwarner ist rot, darum höchstens Gelb."
      : below200 ? "Der S&P 500 liegt unter seiner 200-Tage-Linie, darum höchstens Gelb." : "";
    if (reason) lvl = "yellow";
  }
  return { pct, finePct, level: lvl, reason };
}

// Gesamt = schlechteste Farbe der letzten 3 Börsentage: schlechter sofort, besser erst nach 3 Tagen
function overallScore(levels, below200, history, values) {
  const today = dayScore(levels, below200, values);
  if (today.level === "none") return today;
  const before = (history || []).slice(-(HOLD_DAYS - 1)).map((d) => dayScore(dayLevels(d), d.below200).level).filter((l) => l !== "none");
  let { level: lvl, reason } = today;
  const worst = before.reduce((a, b) => SEVERITY.indexOf(b) > SEVERITY.indexOf(a) ? b : a, lvl);
  if (worst !== lvl) { lvl = worst; reason = `Die Besserung muss ${HOLD_DAYS} Börsentage halten.`; }
  if (lvl === "green" && before.length < HOLD_DAYS - 1) { lvl = "yellow"; reason = "Es fehlen die Vortage, darum höchstens Gelb."; }
  // Angezeigt wird der stufenlose Wert, immer innerhalb des Bereichs der Farbe
  return { pct: Math.min(SCORE_CAP[lvl], Math.max(SCORE_FLOOR[lvl], today.finePct)), level: lvl, reason };
}

// Anzeige der Frühwarner-Punkte: innerhalb ±1 % um den 50-Tage-Schnitt gelb ("knapp").
// Die Frühwarner-Ampel zählt weiterhin nur Rot (geprüfte Regel).
const FW_BAND = 1;
const fwSig = (x) => !x ? "none" : x.red && !(isNum(x.diffPct) && x.diffPct > -FW_BAND) ? "red" : isNum(x.diffPct) && Math.abs(x.diffPct) <= FW_BAND ? "yellow" : x.red ? "red" : "green";
const redGreen = (x) => (x ? (x.red ? "red" : "green") : "none");   // Kredit-Signal: nur rot oder grün

// Bitcoin ist das 4. Signal: zählt nur, wenn er unter dem 20-Tage-Schnitt liegt UND VIX oder Angst & Gier es bestätigen.
// Fehlt Bitcoin, gelten die drei übrigen (0–1 rot = grün, 2 = gelb, 3+ = rot).
const FW_KEYS = ["smallCaps", "breadth", "credit", "bitcoin"];
function fruehwarnerLevel(fw) {
  if (!["smallCaps", "breadth", "credit"].every((k) => fw?.[k])) return "none";   // fehlt ein Kernsignal: grau, nie fälschlich grün
  const reds = FW_KEYS.filter((k) => fw[k]?.red).length;
  return reds >= 3 ? "red" : reds === 2 ? "yellow" : "green";
}
const fwCount = (fw) => FW_KEYS.filter((k) => fw?.[k]).length;
// Anzeige Bitcoin: über Schnitt oder unbestätigt grün, 1 Bestätigung gelb, 2 Bestätigungen rot
function btcLight(b) {
  if (!b) return "none";
  return !b.below || !b.confirms ? "green" : b.confirms >= 2 ? "red" : "yellow";
}
// Kurzform für die Smiley-Reihe: "46,9k", ab 100'000 ohne Nachkommastelle ("105k")
const btcK = (v) => isNum(v) && v > 0 ? `${fmt(v / 1000, v < 1e5 ? 1 : 0)}k` : "";

// Erholungs-Radar: 3 grün = Panik lässt nach (kein Kaufsignal), 2 = erste Zeichen, 0–1 = noch kein Boden (rot)
function erholungLevel(er) {
  if (!er) return "none";
  const greens = ["fearTurn", "vixCurve", "credit"].filter((k) => er[k]?.green).length;
  return greens >= 3 ? "green" : greens === 2 ? "yellow" : "red";
}
// Ampel je Erholungs-Signal: grün = erfüllt, gelb = noch nicht, aber auf dem Weg, rot = läuft vom Ziel weg
const ER_VIX_JUMP = 1.10, ER_VIX_PANIC = 30;   // VIX rot: > 10 % Anstieg zum Vortag oder über 30
function erLight(key, m) {
  if (key === "thrust") {   // Kursschub: nur Anzeige und Push, zählt nicht für den Smiley (18.12.2026)
    const t = m?.phase?.thrust;
    return !isNum(t?.pct) ? "none" : t.active ? "green" : rd(t.pct, 1) > 0 ? "yellow" : "red";
  }
  const x = m?.erholung?.[key];
  if (!x) return "none";
  if (x.green) return "green";
  const prev = { fearTurn: m.sentiment?.fearGreed?.prev, vixCurve: m.sentiment?.vix?.prev, credit: m.rates?.hySpread?.prev }[key];
  if (key === "fearTurn") return isNum(prev) && x.value > prev ? "yellow" : "red";
  if (key === "vixCurve") return x.vix > ER_VIX_PANIC || (isNum(prev) && x.vix > prev * ER_VIX_JUMP) ? "red" : "yellow";
  return isNum(prev) && x.value > prev ? "red" : "yellow";
}
// Ohne Rückschlag gibt es keinen Boden zu suchen (24.12.2026): Aufwärtstrend und weniger als 5 % unter dem Hoch
const noSetback = (mp) => mp?.code === "aufwaerts" && isNum(mp.fromPeakPct) && mp.fromPeakPct > -5;

// Lagebild (14.12.2026): Das Cockpit vergleicht und deutet die Werte selbst, in drei Fragen.
// Ersetzt die frühere Diagnose Welle × Frühwarner × Erholung. Nie Kauf-Wörter: das entscheidet der Tab Action.
const LAGE_Q = { boerse: "Wie nervös ist die Börse?", fundament: "Steckt der Stress das Finanzsystem an?", wirtschaft: "Hält die Wirtschaft?" };

function lageBoerse({ breadth, vix, vixRatio, fg, putCall, pcLim = T.putCall }) {
  if (!isNum(fg)) return null;
  const M = T.mood;
  const curve = isNum(vixRatio) ? ` VIX-Kurve ${fmt(vixRatio, 2)}${vixRatio > 1 ? " (über 1)" : " (unter 1: keine Panik)"}.` : "";
  if ((fg < M.panicFear && isNum(vix) && vix > M.panicVix) || (isNum(vixRatio) && vixRatio > 1 && vix >= T.vix.red))
    return { word: "Panik", level: "red", why: `VIX ${fmt(vix, 1)}, Angst & Gier ${Math.round(fg)}.${curve}` };
  if (fg >= M.overheated) return { word: "überhitzt", level: "yellow", why: `Angst & Gier ${Math.round(fg)}: extreme Gier.` };
  if (isNum(breadth) && breadth < M.thinBreadth && fg >= M.thinFear)
    return { word: "dünn getragen", level: "yellow", why: `Marktbreite ${Math.round(breadth)}: Nur wenige Aktien tragen den Markt.` };
  const hits = [vix >= T.vix.yellow && `VIX ${fmt(vix, 1)}`, fg < 30 && `Angst & Gier ${Math.round(fg)}`,
    isNum(putCall) && putCall >= pcLim.red && `Put/Call ${fmt(putCall, 2)}`].filter(Boolean);
  return hits.length ? { word: "nervös", level: "yellow", why: `${hits.join(", ")}.${curve}` }
    : { word: "ruhig", level: "green", why: "VIX unter 20, keine extreme Angst, wenig Absicherung." };
}

const CREDIT_TOL = 1.05;   // Credit Spreads: ab 5 % über dem 50-Tage-Schnitt deutlich erhöht
function lageFundament({ fwLevel, fw, stress, hy }) {
  if (fwLevel === "none") return null;
  const reds = FW_KEYS.filter((k) => fw?.[k]?.red).length;
  const why = [fwLevel !== "green" ? `Frühwarner ${reds} von ${fwCount(fw)} rot` : "Frühwarner grün",
    fw?.credit?.red ? "Credit Spreads über dem 50-Tage-Schnitt" : "",
    isNum(stress) ? `Finanzstress ${fmt(stress, 2)} (${stress > 0 ? "über" : "unter"} 0)` : ""].filter(Boolean).join(", ") + ".";
  if ((isNum(stress) && stress > T.stress.red) || (isNum(hy) && hy >= T.hySpread.red) || (fwLevel === "red" && isNum(stress) && stress > 0))
    return { word: "bricht", level: "red", why };
  // 24.12.2026: erst bei deutlichem Signal. Knapp erhöhte Kreditaufschläge oder schwache Small Caps allein sind keine Risse.
  const creditFar = fw?.credit?.red && !(fw.credit.value <= fw.credit.sma50 * CREDIT_TOL);
  if (fwLevel === "red" || creditFar || (isNum(stress) && stress > 0)) return { word: "wackelt", level: "yellow", why };
  return { word: "stabil", level: "green", why };
}

function lageWirtschaft({ sahm, yc }) {
  if (!isNum(sahm) && !isNum(yc)) return { word: "unbekannt", level: "none", why: "Keine Konjunkturdaten." };
  const why = [isNum(sahm) ? `Rezessionssignal ${fmt(sahm, 2)} (ab 0.5 Rezession)` : "", isNum(yc) ? `Zinskurve ${fmt(yc, 2)} pp${yc < 0 ? " (invertiert)" : ""}` : ""].filter(Boolean).join(", ") + ".";
  if (isNum(sahm) && sahm >= T.sahm.red) return { word: "Rezession", level: "red", why };
  if ((isNum(sahm) && sahm >= T.sahm.yellow) || (isNum(yc) && yc < 0)) return { word: "schwächelt", level: "yellow", why };
  return { word: "intakt", level: "green", why };
}

function diagnose(x) {
  const b = lageBoerse(x), f = lageFundament(x), w = lageWirtschaft(x);
  const parts = [["boerse", b], ["fundament", f], ["wirtschaft", w]].filter(([, p]) => p).map(([k, p]) => ({ q: LAGE_Q[k], ...p }));
  if (!b) return { level: "none", title: "Keine Diagnose", text: "Es fehlen Daten.", parts };
  if (!f) return { level: "none", title: "Keine Daten", text: "Dem Frühwarner fehlen Werte. Ohne ihn gibt es kein Lagebild.", parts };
  const warn = f.word === "wackelt" || w.word === "schwächelt";
  let d;
  if (f.word === "bricht" || w.word === "Rezession")
    d = { level: "red", title: "Bärenmarkt-Gefahr", text: f.word === "bricht" ? "Der Stress hat das Finanzsystem erfasst. Rückgänge können tief gehen und lange dauern. Tab Action beachten." : "Die Wirtschaft kippt in eine Rezession. Grosse Rückgänge dauern dann meist länger. Tab Action beachten." };
  else if (x.erLevel === "green" && b.word !== "ruhig")
    d = { level: "yellow", title: "Beruhigung", text: f.word === "stabil" ? "Die Panik lässt nach und das Fundament hält. Ein Boden ist wahrscheinlich, aber noch nicht bestätigt." : "Die Panik lässt nach, aber das Fundament wackelt noch. Nach solchen Phasen fielen die Kurse oft nochmals." };
  else if (b.word === "überhitzt")
    d = { level: "yellow", title: "Überhitzt", text: "Die Stimmung ist zu gut. Das Risiko für einen Rückschlag ist erhöht. Plan beibehalten." };
  else if (b.word === "dünn getragen")
    d = { level: "yellow", title: "Dünne Basis", text: "Nur wenige Aktien tragen den Markt. Eine Erholung kann schnell enden. Plan beibehalten." };
  else if (b.word === "ruhig")
    d = warn ? { level: "yellow", title: "Ruhe mit Rissen", text: `An der Börse ist es ruhig, aber ${f.word === "wackelt" ? "das Finanzsystem zeigt erste Risse" : "die Wirtschaft schwächelt"}. Genau hinschauen.` }
      : { level: "green", title: "Normal", text: "Ruhige Börse, stabiles Finanzsystem, intakte Wirtschaft. Nichts zu tun, der Plan läuft." };
  else
    d = warn ? { level: "yellow", title: "Nervosität mit Rissen", text: `${b.word === "Panik" ? "Panik" : "Nervosität"} an der Börse, dazu ${f.word === "wackelt" ? "erste Risse im Finanzsystem" : "eine schwächelnde Wirtschaft"}. Aussitzen, Plan beibehalten.` }
      : { level: "yellow", title: "Nervosität", text: `${b.word === "Panik" ? "Panik" : "Angst"} an der Börse, aber ohne Ansteckung: Finanzsystem und Wirtschaft halten. Aussitzen, Plan beibehalten.` };
  // Nie freundlicher oder strenger als die Gesamtampel
  if (d.level === "green" && x.overall !== "green") d = { ...d, level: "yellow", title: "Ruhig, aber wachsam", text: `Börse, Finanzsystem und Wirtschaft sind ruhig. Gesamt ist aber noch ${x.overall === "red" ? "rot" : "gelb"}. Plan beibehalten.` };
  if (d.level === "red" && x.overall === "green") d = { ...d, level: "yellow" };
  return { ...d, parts, facts: x };
}

// Tab Lage: nur Smileys, die auffallen (rot oder heute Farbe gewechselt), von links nach rechts; Erholung nur, wenn sie
// gelb oder grün wird (Hoffnungszeichen). Am Schluss immer der Hintergrund. style: 0 Einsteiger, 1 Erfahren, 2 Profi.
// Beschreibt nur die Lage, keine Handlung: was zu tun ist, sagt der Tab Action.
const LEVEL_WORD = { green: "grün", yellow: "gelb", red: "rot" };
const andList = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} und ${a.at(-1)}`;
function lageItems(model, style) {
  const m = model.raw, s = m.sentiment || {}, fw = m.fruehwarner || {}, er = m.erholung || {}, d = model.diag, x = d.facts || {};
  const S = (e, mid, pr) => [e, mid, pr][style] ?? mid;
  const vix = fmt(x.vix, 1), fg = Math.round(x.fg), pc = fmt(x.putCall, 2), pl = x.pcLim || T.putCall, pcY = fmt(pl.yellow, 2), pcR = fmt(pl.red, 2), ratio = fmt(x.vixRatio, 2);
  const yesterday = m.history?.length ? dayLevels(m.history.at(-1)) : {};
  const reds = FW_KEYS.filter((k) => fw[k]?.red), n = fwCount(fw);
  const FW_NAME = { smallCaps: "kleine Firmen", breadth: "der breite Markt", credit: "die Kredite", bitcoin: "Bitcoin" };
  const fwPro = [fw.smallCaps && `Small Caps ${fmtPct(fw.smallCaps.diffPct, 1)}`, fw.breadth && `breiter Markt ${fmtPct(fw.breadth.diffPct, 1)}`,
    fw.credit && `Credit Spreads ${fmt(fw.credit.value, 2)} vs. ${fmt(fw.credit.sma50, 2)}`, fw.bitcoin && `Bitcoin ${fmtPct(fw.bitcoin.diffPct, 1)} vs. 20 Tage`].filter(Boolean).join(", ");
  const mp = model.mphase, mpDays = mp ? daysSince(mp.since, zurichToday()) : null;
  const sig = andList(mp?.signals || []);
  const sym = mp?.symbol === "gewitter" ? S(" Wetter: Gewitter, es ist stürmisch.", ` Wetter: Gewitter${sig ? ` (${sig})` : ""}.`, ` Gewitter: ${sig || "Abwärtstrend"}, ${fmtPct(mp.fromPeakPct, 1)} vom Hoch.`)
    : mp?.symbol === "wolke" ? S(" Wetter: Wolke, das Bild ist getrübt.", ` Wetter: Wolke${sig ? ` (${sig})` : ""}.`, ` Wolke: ${sig || "Phase unter dem Hoch"}.`)
    : mp?.symbol === "sonne" ? S(" Wetter: Sonne, keine Warnsignale.", " Wetter: Sonne, kein Frühindikator schlägt an.", " Sonne: 0 Signale.") : "";
  const PH = mp ? {
    aufwaerts: S("Der S&P 500 ist im Aufwärtstrend.", `Aufwärtstrend seit ${longDate(mp.since)} (${mpDays} Tage): Der S&P 500 liegt über seinem letzten Hoch.`, `Aufwärtstrend seit ${longDate(mp.since)}, ${fmtPct(mp.fromPeakPct, 1)} vom Hoch ${fmt(mp.peak, 0)}.`),
    ruecksetzer: S("Der S&P 500 war deutlich gefallen und hat sein altes Hoch noch nicht wieder erreicht.", `Rücksetzer seit ${longDate(mp.since)} (${mpDays} Tage): Der S&P 500 war mindestens 8 % gefallen, aktuell liegt er ${fmt(Math.abs(mp.fromPeakPct), 1)} % unter dem Hoch.`, `Rücksetzer seit ${longDate(mp.since)}, ${fmtPct(mp.fromPeakPct, 1)} vom Hoch ${fmt(mp.peak, 0)}, letztes Tief ${fmt(mp.low, 0)}.`),
    abwaerts: S("Der S&P 500 ist unter sein letztes Tief gefallen.", `Abwärtstrend seit ${longDate(mp.since)} (${mpDays} Tage): Der S&P 500 hat das letzte Tief unterschritten.`, `Abwärtstrend seit ${longDate(mp.since)}, unter dem Tief ${fmt(mp.low, 0)}, ${fmtPct(mp.fromPeakPct, 1)} vom Hoch.`),
    erholung: S("Der S&P 500 erholt sich, liegt aber noch unter seinem letzten Hoch.", `Erholung seit ${longDate(mp.since)} (${mpDays} Tage): mindestens 8 % vom Tief gestiegen, aber unter dem Hoch.`, `Erholung seit ${longDate(mp.since)}, ${fmtPct(mp.fromPeakPct, 1)} vom Hoch ${fmt(mp.peak, 0)}.`),
  }[mp.code] + sym : "";
  const TEXT = {
    Puls: { red: S("Die Schwankungen sind stark, die Anleger erwarten unruhige Tage.", `Der VIX steht bei ${vix}: Die Anleger erwarten starke Schwankungen.`, `VIX ${vix} (über 25), VIX-Kurve ${ratio}${x.vixRatio > 1 ? ", über 1: akute Angst" : ""}.`),
      yellow: S("Die Börse ist unruhiger geworden.", `Der VIX steht bei ${vix}: erhöhte Nervosität, aber kein Stress.`, `VIX ${vix} (20 - 25), VIX-Kurve ${ratio}.`),
      green: S("Die Börse hat sich beruhigt.", `Der VIX ist auf ${vix} gesunken: Die Börse ist ruhig.`, `VIX ${vix} (unter 20).`) },
    Schutz: { red: S("Viele Anleger sichern sich gegen Verluste ab. Sie verkaufen nicht, sondern warten ab.", `Viele Anleger sichern sich gegen Verluste ab (Put/Call ${pc}). Sie verkaufen nicht, sondern warten ab.`, `Put/Call ${pc} (ab ${pcR} nervös): viel Absicherung statt Verkäufe.`),
      yellow: S("Die Anleger sichern sich etwas mehr ab.", `Put/Call ${pc}: Die Anleger sind vorsichtig.`, `Put/Call ${pc} (${pcY} - ${pcR}).`),
      green: S("Kaum jemand sichert sich noch ab.", `Put/Call ${pc}: wenig Absicherung, die Anleger sind entspannt.`, `Put/Call ${pc} (unter ${pcY}).`) },
    Stimmung: { red: S("Die Anleger haben grosse Angst. Das kommt oft in der Nähe von Tiefs vor, ist aber noch kein Zeichen für einen Boden.",
        `Angst & Gier ist auf ${fg} gefallen, das ist extreme Angst. Solche Werte kommen oft in der Nähe von Tiefs vor, bestätigen aber noch keinen Boden.`,
        `Angst & Gier ${fg} (unter 25: extreme Angst), Vortag ${fmt(s.fearGreed?.prev, 0)}.`),
      yellow: S(fg < 45 ? "Die Anleger sind vorsichtig." : "Die Anleger werden gierig.", `Angst & Gier ${fg}: ${fg < 45 ? "Angst" : "Gier"}, aber nicht extrem.`, `Angst & Gier ${fg}, Vortag ${fmt(s.fearGreed?.prev, 0)}.`),
      green: S("Die Stimmung ist ausgeglichen.", `Angst & Gier ${fg}: Die Stimmung ist neutral.`, `Angst & Gier ${fg} (45 - 55).`) },
    Fruehwarner: { red: S("Fast alle Warnlampen leuchten: Die Schwäche zieht sich durch den ganzen Markt.",
        `${reds.length} von ${n} sind rot. ${andList(reds.map((k) => FW_NAME[k])).replace(/^./, (c) => c.toUpperCase())} schwächeln gleichzeitig. Der Rückgang ist breit, nicht nur bei einzelnen Aktien.`,
        `${reds.length} von ${n} rot: ${fwPro}.`),
      yellow: S("Einige Warnlampen leuchten.", `${reds.length} von ${n} sind rot: ${andList(reds.map((k) => FW_NAME[k]))}. Kippt ein weiterer, wird es ernst.`, `${reds.length} von ${n} rot: ${fwPro}.`),
      green: S("Die Warnlampen sind wieder aus.", "Die Frühwarner sind wieder grün: Der Markt ist breit abgestützt.", `${reds.length} von ${n} rot: ${fwPro}.`) },
    Phase: { red: PH, yellow: PH, green: PH },
  };
  const NAME = { Puls: "Puls", Schutz: "Schutz", Stimmung: "Stimmung", Fruehwarner: "Frühwarner", Phase: "Marktphase" };
  const items = model.signals.filter((g) => g.key !== "Erholung" && g.level !== "none").flatMap((g) => {
    const prev = yesterday[g.key], changed = prev && prev !== "none" && prev !== g.level;
    if (g.level !== "red" && !changed) return [];
    const head = `${NAME[g.key]}${changed ? (g.level === "red" ? ", heute neu rot" : `, heute ${LEVEL_WORD[g.level]}`) : ""}`;
    return TEXT[g.key]?.[g.level] ? [{ head, text: TEXT[g.key][g.level] }] : [];
  });
  // Erholung: nur Hoffnungszeichen erwähnen
  if (["yellow", "green"].includes(model.erLevel) && !noSetback(model.mphase)) {
    const ok = [er.fearTurn?.green && "die Angst dreht", er.vixCurve?.green && "der VIX entspannt sich", er.credit?.green && "der Kredit beruhigt sich"].filter(Boolean);
    items.push({ head: "Erholung", text: model.erLevel === "green"
      ? S("Die Panik lässt nach, ein Boden wird wahrscheinlicher.", `Alle drei Erholungszeichen sind erfüllt: ${andList(ok)}. Ein Boden wird wahrscheinlicher.`, `Erholungs-Radar 3 von 3: ${andList(ok)}.`)
      : S("Erste Zeichen, dass die Angst nachlässt.", `Erste Erholungszeichen: ${andList(ok) || "auf dem Weg"}. Ein Boden ist noch nicht bestätigt.`, `Erholungs-Radar 2 von 3: ${andList(ok)}.`) });
  }
  if (!items.length) items.push({ head: "Smileys", text: S("Keine besonderen Signale.", "Keine besonderen Signale, alle Smileys im normalen Bereich.", "Kein Smiley rot, keiner hat seit gestern die Farbe gewechselt.") });
  // Hintergrund: Wirtschaft und Finanzsystem (Finanzstress, Credit Spreads), entscheidet Nervosität oder Bärenmarkt
  const wirt = (d.parts || []).find((p) => p.q === LAGE_Q.wirtschaft)?.word;
  const fin = (isNum(x.stress) && x.stress > T.stress.red) || (isNum(x.hy) && x.hy >= T.hySpread.red) ? "bricht" : isNum(x.stress) && x.stress > 0 ? "angespannt" : isNum(x.stress) ? "ruhig" : null;
  const wirtE = { intakt: "Die Wirtschaft hält", schwächelt: "Die Wirtschaft schwächelt", Rezession: "Die Wirtschaft rutscht in eine Rezession" }[wirt];
  const finE = { ruhig: "das Finanzsystem ist ruhig", angespannt: "im Finanzsystem steigt der Stress", bricht: "der Stress hat das Finanzsystem erfasst" }[fin];
  const sense = { "Nervosität": "Deshalb bleibt es vorerst bei Nervosität, ohne Ansteckung.", "Nervosität mit Rissen": "Deshalb bleibt es vorerst bei Nervosität.",
    "Bärenmarkt-Gefahr": "Damit droht ein längerer Rückgang.", "Beruhigung": "Gute Voraussetzungen, dass die Beruhigung hält." }[d.title] || "";
  if (wirtE || finE) items.push({ head: "Hintergrund", text: S(
    `${[wirtE, finE].filter(Boolean).join(", ")}. ${sense}`,
    `${[wirtE && `${wirtE}${isNum(x.sahm) ? ` (Rezessionssignal ${fmt(x.sahm, 2)})` : ""}`, finE && `${finE}${isNum(x.stress) ? ` (Finanzstress ${fmt(x.stress, 2)})` : ""}`].filter(Boolean).join(", ")}. ${sense}`,
    `Rezessionssignal ${fmt(x.sahm, 2)}, Zinskurve ${fmt(x.yc, 2)} pp, Finanzstress ${fmt(x.stress, 2)}, Credit Spreads ${fmt(x.hy, 2)} %. ${sense}`).trim() });
  return items;
}

// Zürcher Zeit: shortDate "01.12.", dayDate "Mo 23.11.", hhmm "14:05"
function shortDate(d, weekday = false) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", day: "2-digit", month: "2-digit", ...(weekday && { weekday: "short" }) })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${weekday ? `${p.weekday.replace(".", "")} ` : ""}${p.day}.${p.month}.`;
}
const dayDate = (d) => shortDate(d, true);
const hhmm = (d) => d.toLocaleTimeString("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" });

// "2026-11-20" → "20.11."
const isoToDayMonth = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : "");

function marketClock(updatedIso, now = new Date()) {
  const ny = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = ny.getDay();
  const mins = ny.getHours() * 60 + ny.getMinutes();
  const open = day >= 1 && day <= 5 && mins >= 570 && mins < 960;          // 9:30–16:00 New York
  const updated = updatedIso ? new Date(updatedIso) : null;
  const ageMin = updated ? (now - updated) / 60000 : Infinity;
  const tooOld = ageMin > CONFIG.maxAgeHours * 60;
  return {
    open,
    stale: (open && ageMin > CONFIG.staleMinutes) || tooOld,
    label: updated ? `${shortDate(updated)} ${hhmm(updated)}` : "Keine Daten",   // ohne Wochentag, spart Platz
  };
}

/* ── Kaufplan ── alle Daten als "JJJJ-MM-TT" in Zürcher Zeit */
const zurichToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const k = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), l = (32 + 2 * e + 2 * i - k - (c % 4)) % 7;
  const m = Math.floor((a + 11 * k + 22 * l) / 451), s = k + l - 7 * m + 114;
  return `${y}-${String(Math.floor(s / 31)).padStart(2, "0")}-${String((s % 31) + 1).padStart(2, "0")}`;
}

// Börsentag der SIX: kein Wochenende, kein Feiertag
function isTradingDay(iso) {
  const wd = new Date(iso).getUTCDay(), easter = easterSunday(Number(iso.slice(0, 4)));
  if (wd === 0 || wd === 6 || ["01-01", "01-02", "05-01", "08-01", "12-24", "12-25", "12-26", "12-31"].includes(iso.slice(5))) return false;
  return ![-2, 1, 39, 50].some((n) => addDays(easter, n) === iso);   // Karfreitag, Ostermontag, Auffahrt, Pfingstmontag
}

// Kauftag der Tranche "JJJJ-MM"
function buyDay(month) {
  if (month === BUY.firstMonth) return BUY.firstDay;
  let d = `${shiftMonth(month, -1)}-${String(BUY.day).padStart(2, "0")}`;
  while (!isTradingDay(d)) d = addDays(d, 1);
  return d;
}
const shiftMonth = (month, n) => { const d = new Date(`${month}-15`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

const MARKET_PHASES = {
  HOCH:     { label: "Hoch",     color: "var(--blue)" },
  ABSTIEG:  { label: "Abstieg",  color: "var(--yellow)" },
  CRASH:    { label: "Crash",    color: "#E58A3D" },
  ERHOLUNG: { label: "Erholung", color: "var(--green)" },
};

// Zusatztranchen (23.12.2026): alle 5 % unter dem Hoch von VWRA (CHF) eine Stufe, ohne Untergrenze. Ein neues Hoch setzt alles zurück.
// Seit 30.12.2026 wachsen die Käufe mit: −5 % 1 Tranche, −10 % 2, −15 % 3, ab −20 % je 4 pro Stufe.
// ack.steps = { high: Datum des Hochs, bought: gekaufte Stufen, skip: Stufe mit "Nicht gekauft", skipDate }
// "Nicht gekauft" macht still, bis der Kurs tiefer fällt oder über die Stufe steigt und sie erneut erreicht.
const stepOf = (price, high) => Math.max(0, Math.floor((1 - price / high) * 100 / BUY.stepPct + 1e-9));
// Reserve (01.01.2027): Sind nur noch 3 Tranchen übrig, ruht der Monatsplan. Diese 3 gibt es einzeln, je 10 % Rückgang eine, frühestens ab −20 %.
// left = übrige Tranchen (ack.left, nur auf dem Gerät gespeichert), null = nicht eingetragen, dann gelten nur die normalen Stufen
// Ergebnis: Summe der Stufen nach "from" bis "to", res = davon aus der Reserve
function stepTranches(from, to, left = null) {
  let free = left === null ? Infinity : Math.max(0, left - BUY.reserve), locked = left === null ? 0 : Math.min(left, BUY.reserve), n = 0, res = 0;
  for (let k = from + 1; k <= to; k++) {
    const drop = k * BUY.stepPct, x = Math.min(k, BUY.stepMax, free);
    free -= x; n += x;
    if (!x && locked && drop >= BUY.reserveFrom && drop % BUY.reserveStep === 0) { locked--; n++; res++; }
  }
  return { n, res };
}
const ackLeft = (ack) => Number.isInteger(ack?.left) && ack.left >= 0 ? ack.left : null;
function dipState(etf, steps, today, left = null) {
  if (!etf || etf.stale || !(etf.price > 0) || !(etf.high > 0) || !etf.date || daysBetween(etf.date, today) > BUY.maxDataAgeDays) return null;
  const mine = steps?.high === etf.highDate ? steps : null;
  const stage = stepOf(etf.price, etf.high), bought = mine?.bought || 0;
  let skip = mine?.skip || 0;
  if (skip) skip = Math.min(skip, stage, ...(etf.chart || []).filter((x) => x[0] > mine.skipDate && x[1] > 0).map((x) => stepOf(x[1], etf.high)));
  const sum = stepTranches(bought, stage, left), rest = left === null ? null : left - sum.n;
  let next = Math.max(stage, bought) + 1;
  while (next < 20 && !stepTranches(next - 1, next, rest).n) next++;      // Stufen ohne Kauf überspringen (Reserve gesperrt)
  if (next >= 20) next = null;
  return { stage, bought, skip, count: sum.n, res: sum.res, open: stage > skip ? sum.n : 0, silent: sum.n > 0 && stage <= skip,
    dropPct: Math.max(0, (1 - etf.price / etf.high) * 100), next, nextPrice: next && etf.high * (1 - next * BUY.stepPct / 100), nextCount: next ? stepTranches(next - 1, next, rest).n : 0, highDate: etf.highDate };
}

// a = market.json "action", ack = { month, steps, undo } (quittiert), today = "JJJJ-MM-TT", ctx.etf = VWRA aus market.json
function buyPlan(a, ack, today, ctx = {}) {
  let latest = shiftMonth(today.slice(0, 7), 1);                                   // Tranche des letzten erreichten Kauftags
  while (buyDay(latest) > today) latest = shiftMonth(latest, -1);
  const left = ackLeft(ack), locked = left !== null && left <= BUY.reserve;          // nur noch Reserve: keine Monatstranche mehr
  const due = !locked && latest >= BUY.firstMonth && (ack?.month || "") < latest;
  const upcoming = shiftMonth(latest, 1) < BUY.firstMonth ? BUY.firstMonth : shiftMonth(latest, 1);
  const next = buyDay(upcoming), inDays = daysBetween(today, next);
  const valid = Boolean(a && a.phase in MARKET_PHASES && a.date && daysBetween(a.date, today) <= BUY.maxDataAgeDays);
  const base = { due, left, locked, dueMonth: latest, next, inDays, phase: valid ? a.phase : null, ctx };
  if (!valid) return { ...base, kind: "none", title: "KEINE DATEN", amount: "", words: null, pulse: false };

  // Pyramide (15.12.2026): Fundament → Stimmung → Kurs. Seit 22.12.2026 setzt die Monatstranche nie aus.
  // 22.12.2026: Monatstranche läuft immer, auch in der Krise (buy the dip, kein Market-Timing). Begriffe solide · angespannt · Krise.
  const dip = dipState(ctx.etf, ack?.steps, today, left === null ? null : left - (due ? 1 : 0)), extra = dip?.open || 0;   // Anzahl Zusatztranchen
  const hold = false;                // HALTEN gibt es nicht mehr (22.12.2026)
  const crisis = ctx.basis === "Krise";
  const count = (due && !hold ? 1 : 0) + extra, tr = (n) => `${n} ${n === 1 ? "Tranche" : "Tranchen"}`;
  const when = buyDay(latest) === today ? "HEUTE" : "JETZT";
  return {
    ...base, extra, dip,
    kind: crisis && !due && !extra ? "hold" : "buy",   // Krise ohne Kauf heute: gelber Rahmen
    // 15.12.2026: Handlung immer mit Zeitpunkt. Ohne fälligen Kauf kein "KAUFEN", sondern die Lage + "Heute: nichts tun"
    title: hold ? "HALTEN" : extra ? (isTradingDay(today) ? "HEUTE ZUKAUFEN" : "ZUKAUFEN") : due ? `${when} KAUFEN`
      : left === 0 ? "INVESTIERT" : locked ? "RESERVE HALTEN" : ctx.basis === "solide" ? "KAUFLAGE GUT" : "PLAN LÄUFT",
    amount: hold ? "0 Tranchen" : extra ? (due ? tr(count) : `${tr(extra)} extra`) : due ? "1 Tranche" : "Heute: nichts tun",
    // Meldung im Logo: [Zeile gross, Zeile klein]
    words: extra ? ["ZUKAUFEN", due ? tr(count) : `${tr(extra)} extra`] : due ? [`${when} ${hold ? "HALTEN" : "KAUFEN"}`, "1 Tranche"]
      : !locked && inDays <= BUY.countdownDays ? ["NÄCHSTER KAUF", inDays === 1 ? "in 1 Tag" : `in ${inDays} Tagen`] : null,
    wordKind: due && hold ? "hold" : "buy",
    pulse: due || Boolean(extra),
  };
}

// Quittung. "Gekauft" und "Nicht gekauft" gelten für alles, was gerade offen ist (Monats- und Zusatztranche).
// Danach bleibt am selben Tag der andere Knopf sichtbar, falls man sich vertippt hat.
function buyAnswer(p, ack, bought, today) {
  const { undo, ...prev } = ack || {}, n = (p.due ? 1 : 0) + (p.extra || 0);
  const pay = (x) => p.left === null || p.left === undefined ? {} : { left: Math.max(0, p.left - x) };   // gekaufte Tranchen abziehen
  if (p.due || p.extra) {
    const next = { ...prev };
    if (p.due) next.month = p.dueMonth;
    if (p.extra) next.steps = bought ? { high: p.dip.highDate, bought: p.dip.stage, skip: 0 }
      : { high: p.dip.highDate, bought: p.dip.bought, skip: p.dip.stage, skipDate: today };
    if (bought) Object.assign(next, pay(n));
    return { ...next, undo: { date: today, bought, n, prev, stage: p.extra ? p.dip.stage : 0, high: p.dip?.highDate } };
  }
  if (!bought) return undo?.date === today && undo.bought ? undo.prev : ack;          // doch nicht gekauft: Meldung kommt wieder
  if (undo?.date === today && !undo.bought)                                           // doch gekauft
    return { ...prev, ...(undo.stage ? { steps: { high: undo.high, bought: undo.stage, skip: 0 } } : {}), ...pay(undo.n || 0), undo: { ...undo, bought: true } };
  if (p.dip?.silent) return { ...prev, ...pay(p.dip.count), steps: { high: p.dip.highDate, bought: p.dip.stage, skip: 0 }, undo: { date: today, bought: true, prev, stage: p.dip.stage, high: p.dip.highDate } };
  return ack;
}
// Welche Knöpfe sind sichtbar?
function buyButtons(p, ack, today) {
  if (p.kind === "none") return [];
  if (p.due || p.extra) return ["yes", "no"];
  const u = ack?.undo?.date === today ? ack.undo : null;
  return u?.bought ? ["no"] : u || p.dip?.silent ? ["yes"] : [];
}

// Grundlage für den Tab Action: Fundament (solide · angespannt · Krise), Stimmung (Lagebild Börse), Kurs (Bollinger VWRA)
function actionContext(model) {
  const d = model.diag, x = d.facts || {}, b = model.raw.bollinger;
  const wirt = (d.parts || []).find((p) => p.q === LAGE_Q.wirtschaft)?.word;
  const fund = (d.parts || []).find((p) => p.q === LAGE_Q.fundament)?.word;   // gleiche Antwort wie im Tab Lage (24.12.2026)
  const basis = d.level === "none" ? null : d.title === "Bärenmarkt-Gefahr" ? "Krise"
    : fund === "wackelt" || wirt === "schwächelt" ? "angespannt" : "solide";
  const mood = (d.parts || []).find((p) => p.q === LAGE_Q.boerse)?.word || null;
  const pb = b?.ticker === "VWRA.SW" ? b.percentB : null, w = model.raw.weekcheck;
  return { basis, mood, er: model.erLevel, price: !isNum(pb) ? null : pb < 0 ? "günstig" : pb > 1 ? "teuer" : "normal", turn: Boolean(b?.returnedIntoBand),
    etf: model.raw.etfs?.world || null, weekRed: w?.score === 0 && Boolean(w.date) && daysBetween(w.date, zurichToday()) <= 10 };
}
// Begründung in einem Satz, passend zur Entscheidung
function actionReason(p, ctx) {
  if (!p.phase) return "Die Börsendaten fehlen oder sind veraltet. Heute nicht nach dem Cockpit richten.";
  const plan = p.locked && ctx.basis === "Krise" ? "Fundament: Krise – Gefahr eines Bärenmarkts, die Kurse können weiter fallen. Nicht verkaufen."
    : ctx.basis === "Krise" ? "Fundament: Krise – Gefahr eines Bärenmarkts, die Kurse können weiter fallen. Monatstranche trotzdem kaufen. Nicht verkaufen."
    : ctx.basis === "solide" ? "Das Fundament hält, der Plan läuft." : "Das Fundament ist angespannt: Der Plan läuft weiter.";
  const d = p.dip, pc = (k) => `−${k * BUY.stepPct} %`;
  if (!d) return `${plan} Der ETF-Kurs fehlt oder ist veraltet: Zusatztranchen nicht geprüft.`;
  const next = !d.next ? "Keine weitere Stufe offen." : `Nächste Stufe: ${fmt(Math.floor(d.nextPrice * 100 + 1e-6) / 100)} CHF (${pc(d.next)}, ${d.nextCount} ${d.nextCount === 1 ? "Tranche" : "Tranchen"}).`;
  const now = `ETF ${fmt(d.dropPct, 1)} % unter dem Hoch`;
  const extra = p.left === 0 ? `${now}. Alle Tranchen sind gekauft, jetzt nur noch halten.`
    : p.extra && d.res === p.extra ? `Reserve: ${now}, ${p.extra} ${p.extra === 1 ? "Tranche" : "Tranchen"} frei. ${next}`
    : p.locked && !d.silent ? `Reserve gesperrt: ${now}. Die letzten ${p.left === 1 ? "Tranche" : `${p.left} Tranchen`} erst ab −${BUY.reserveFrom} %, je 10 % Rückgang eine. ${next}`.replace("Die letzten Tranche", "Die letzte Tranche")
    : p.extra ? `Zusatztranche: ${now}, ${d.stage === d.bought + 1 ? `Stufe ${pc(d.stage)}` : `Stufen ${pc(d.bought + 1)} bis ${pc(d.stage)}`} offen. ${next}`
    : d.silent ? `${now}. Stufe ${pc(d.stage)} nicht gekauft, sie bleibt offen. ${next}`
    : d.bought ? `${now}. Bis Stufe ${pc(d.bought)} gekauft. ${next}`
    : `Keine Zusatztranche: ${now}. ${next}`;
  // Test seit Juli 2008 (01.01.2027): Zusatztranchen bei Rot aufzuschieben war im Schnitt teurer (S&P 500 1.4 %, VT in CHF 0.5 %)
  const red = p.extra && ctx.weekRed ? " Wochencheck rot: trotzdem kaufen, Warten war bisher nicht günstiger." : "";
  return `${plan} ${extra}${red}`;
}

function buyReason(a) {
  const pct = Math.round(Math.abs(a.drawdownPct));
  return {
    HOCH: `US-Börse ${pct ? `${pct} % unter` : "am"} Höchststand. Nicht verkaufen.`,
    ABSTIEG: `US-Börse ${pct} % unter Höchststand, kein Aufwärtstrend. Nicht verkaufen.`,
    CRASH: `US-Börse ${pct} % unter Höchststand. Risiko hoch: Die Kurse können weiter fallen. Nicht verkaufen.`,
    ERHOLUNG: `US-Börse ${pct} % unter Höchststand, Trend aufwärts. Nicht verkaufen.`,
  }[a.phase];
}

// Alle Anzeigewerte an einem Ort aus den Rohdaten berechnen
function buildModel(m) {
  const s = m.sentiment || {};
  const parts = s.parts || {};
  const q = m.quotes || {};
  const r = m.rates || {};
  const score = (k) => rd(parts[k]?.score);

  const fg = rd(s.fearGreed?.value);
  const vix = rd(s.vix?.value, 1);
  const putCall = rd(s.putCall?.value, 2), pcAvg = s.putCall?.avg1y, pcLim = putCallLimits(pcAvg);
  (m.history || []).forEach((h) => { h.putCallAvg ??= pcAvg; });    // Vortage mit demselben Schnitt messen
  const breadth = rd(score("stock_price_breadth"));
  const mp = m.phase?.code in MPHASE ? m.phase : null;              // Marktphase S&P 500 (Anzeige, Score)
  (m.history || []).forEach((h) => { h.mphase = phaseAt(m.phase, h.date); });
  const fwLevel = fruehwarnerLevel(m.fruehwarner);
  const erLevel = erholungLevel(m.erholung);
  const oilDiff = isNum(q.oil?.value) && isNum(q.oil?.avg1y) ? rd((q.oil.value / q.oil.avg1y - 1) * 100, 1) : null;
  const goldDiff = rd(q.gold?.diffPct, 1);   // Abstand zum 50-Tage-Schnitt in %
  const vixRatio = isNum(m.erholung?.vixCurve?.vix) && m.erholung.vixCurve.vix3m > 0 ? rd(m.erholung.vixCurve.vix / m.erholung.vixCurve.vix3m, 2) : null;
  const macro = m.macro || {};

  // Einzelindikatoren je Kachel
  const row = (name, value, lvl, desc, tr = null, chart = null) => ({ name, value, level: lvl, desc, trend: tr, chart });
  // Gruppen nach den drei Fragen des Lagebilds; "Weitere" zählen nicht fürs Lagebild
  const fw = m.fruehwarner || {};
  const groups = [
    { id: "boerse", name: "Börse: Wie nervös?", rows: [
      row("VIX", fmt(vix, 1), level(vix, T.vix), "Angst-Index: erwartete Schwankung des S&P 500. Unter 20 ruhig, über 25 Stress.", trend(vix, s.vix?.prev), "vix"),
      row("VIX-Kurve", fmt(vixRatio, 2), level(vixRatio, T.vixCurve), "VIX geteilt durch den 3-Monats-VIX. Bis 0.95 entspannt, über 1 ist die kurzfristige Angst grösser als die längerfristige: typisch für Panik.", null, "vixCurve"),
      row("Angst & Gier", isNum(fg) ? `${Math.round(fg)} / 100` : "–", fearGreedLevel(fg), "CNN-Stimmungsbarometer aus sieben Faktoren. Grün von 45 bis 55, unter 25 rot, sonst gelb.", trend(fg, s.fearGreed?.prev, true), "fearGreed"),
      row("Put/Call", fmt(s.putCall?.value, 2), level(putCall, pcLim), `Absicherungen im Verhältnis zu Wetten auf steigende Kurse (5-Tage-Schnitt). ${isNum(pcAvg) ? `Verglichen mit dem Schnitt des letzten Jahres (${fmt(pcLim.yellow, 2)}): darunter` : `Unter ${fmt(pcLim.yellow, 2)}`} ruhig, ${fmt(pcLim.yellow, 2)} - ${fmt(pcLim.red, 2)} vorsichtig, ab ${fmt(pcLim.red, 2)}${isNum(pcAvg) ? " (10 % darüber)" : ""} nervös: Die Anleger rechnen mit Verlusten.`, trend(s.putCall?.value, s.putCall?.prev)),
      row("Marktphase", mp ? MPHASE[mp.code].label : "–", mp ? MPHASE[mp.code].level : "none", PHASE_DESC, null, m.action?.chart ? "sp500" : null),
    ]},
    { id: "finanz", name: "Finanzsystem: Steckt es sich an?", rows: [
      row("Credit Spreads", isNum(r.hySpread?.value) ? fmt(r.hySpread.value, 2) + " %" : "–", fw.credit?.red ? "red" : level(rd(r.hySpread?.value, 2), T.hySpread), "Rot über dem 50-Tage-Schnitt (wie im Frühwarner) oder ab 5 %. Aufschlag von Hochzinsanleihen gegenüber Staatsanleihen. Steigt er, wächst der Stress im Kreditmarkt.", trend(r.hySpread?.value, r.hySpread?.prev), "credit"),
      row("Finanzstress", fmt(macro.stress?.value, 2), level(rd(macro.stress?.value, 2), T.stress), "Index der St. Louis Fed aus 18 Werten (Zinsen, Kreditaufschläge, Volatilität). 0 = Durchschnitt. Minuswert = weniger Stress als normal: Kredite fliessen, Risikoaufschläge sind tief, das Finanzsystem ist ruhig (je tiefer, desto entspannter). Über 0 erhöht, über 1 deutlicher Stress. Ein sehr tiefer Wert ist kein Kaufsignal. Wöchentlich.", trend(macro.stress?.value, macro.stress?.prev), "stress"),
      row("Small Caps", fw.smallCaps ? fmtPct(fw.smallCaps.diffPct, 2) : "–", fwSig(fw.smallCaps), "Russell 2000 (kleine US-Firmen) gegen den 50-Tage-Schnitt. Darunter: Frühwarner rot, die Risikobereitschaft sinkt."),
      row("Breiter Markt", fw.breadth ? fmtPct(fw.breadth.diffPct, 2) : "–", fwSig(fw.breadth), "S&P 500 gleichgewichtet (RSP) gegen den 50-Tage-Schnitt. Darunter: Frühwarner rot, nur noch wenige grosse Aktien tragen den Markt."),
      row("Bitcoin 7 / 30 Tage", `${fmtPct(q.bitcoin?.pct7d, 0)} / ${fmtPct(q.bitcoin?.pct30d, 0)}`, bitcoinLevel(q.bitcoin), `Fiebermesser für Risikolust. Der schlechtere der beiden Werte bestimmt die Farbe. Seit gestern: ${fmtPct(q.bitcoin?.changePct)}. Kurs: ${fmt(q.bitcoin?.value, 0)} USD.`, trend(q.bitcoin?.value, q.bitcoin?.prev, true), "bitcoin"),
    ]},
    { id: "wirtschaft", name: "Wirtschaft: Hält sie?", rows: [
      row("Rezessionssignal", fmt(macro.sahm?.value, 2), level(rd(macro.sahm?.value, 2), T.sahm), "Sahm-Regel: Anstieg der US-Arbeitslosigkeit gegenüber dem Tief der letzten 12 Monate. Ab 0.5 Rezession wahrscheinlich. Monatlich.", trend(macro.sahm?.value, macro.sahm?.prev), "sahm"),
      row("Zinskurve 10J–2J", isNum(r.yieldCurve?.value) ? fmtPct(r.yieldCurve.value, 2).replace(" %", " pp") : "–", level(r.yieldCurve?.value, T.yieldCurve), "Unter 0 ist die Kurve invertiert, historisch ein Rezessionsvorbote.", trend(r.yieldCurve?.value, r.yieldCurve?.prev, true)),
    ]},
    { id: "erholung", name: "Erholungs-Radar: Boden in Sicht?", rows: [
      row("Angst dreht", m.erholung?.fearTurn ? `${fmt(m.erholung.fearTurn.value, 0)} (Tief ${fmt(m.erholung.fearTurn.min10, 0)})` : "–", erLight("fearTurn", m), "Angst & Gier war in den letzten 10 Tagen unter 25 und steigt wieder über 25."),
      row("VIX entspannt", m.erholung?.vixCurve ? `${fmt(m.erholung.vixCurve.vix, 1)} (Ziel unter ${fmt(m.erholung.vixCurve.limit, 1)})` : "–", erLight("vixCurve", m), "Der VIX liegt mindestens 5 % unter dem 3-Monats-VIX: die akute Angst ist vorbei."),
      row("Kredit beruhigt", m.erholung?.credit ? `${fmt(m.erholung.credit.value, 2)} vs. ${fmt(m.erholung.credit.sma10, 2)}` : "–", erLight("credit", m), "Die Credit Spreads liegen unter ihrem 10-Tage-Schnitt: der Kreditmarkt entspannt sich."),
      row("Kursschub", isNum(m.phase?.thrust?.pct) ? `${fmtPct(m.phase.thrust.pct, 1)} (Ziel +6 %)` : "–", erLight("thrust", m),
        `S&P 500 in 10 Handelstagen. Grün ab +6 % nach einem Rücksetzer: Es geht kräftig vorwärts.${isNum(m.phase?.thrust?.target) ? ` Nötig am nächsten Handelstag: Schluss ab ${fmt(m.phase.thrust.target, 0)}.` : ""} Bestätigt eine Wende, sagt sie nicht voraus. Zählt nicht für den Smiley, löst aber eine Push-Meldung aus.`),
    ]},
    { id: "weitere", name: "Weitere (zählen nicht fürs Lagebild)", rows: [
      row("MOVE-Index", fmt(q.move?.value, 1), level(rd(q.move?.value, 1), T.move), "Erwartete Schwankung von US-Staatsanleihen, das Gegenstück zum VIX.", trend(q.move?.value, q.move?.prev)),
      row("Gold", isNum(q.gold?.value) ? `${fmt(q.gold.value, 0)} USD · ${fmtPct(goldDiff)}` : "–", level(isNum(goldDiff) ? Math.abs(goldDiff) : null, T.gold), "Sicherer Hafen (Future, Unze). Prozent = Abstand zum 50-Tage-Schnitt. Starker Anstieg = Flucht in Sicherheit, starker Fall = Notverkäufe. Ab ±3 % gelb, ab ±7 % rot.", trend(q.gold?.value, q.gold?.prev, true)),
      row("Shiller-KGV", isNum(m.valuation?.value) ? fmt(m.valuation.value, 1) : "–", level(rd(m.valuation?.value, 1), T.cape), "Wie teuer sind US-Aktien, gemessen am Gewinn der letzten 10 Jahre? Mittelwert seit 1990: 26. Ab 30 gelb = teuer, ab 35 rot = sehr teuer. Kein Kauf- oder Verkaufssignal: Teuer kann jahrelang teuer bleiben. Es dämpft aber die Erwartung für die nächsten 10 Jahre."),
      row("US-Rendite 10 J", isNum(r.us10y?.value) ? fmt(r.us10y.value, 2) + " %" : "–", level(rd(r.us10y?.value, 2), T.us10y),
        "Rendite 10-jähriger US-Staatsanleihen. Börsen-Faustregel: ab 5 % werden Anleihen eine echte Alternative zu Aktien. Gelb ab 4.75 %, rot ab 5 %. Zählt nicht, weil ein Test 1962–2026 danach kein erhöhtes Crash-Risiko zeigt.",
        trend(r.us10y?.value, r.us10y?.prev, false, 0.5), "us10y"),
      row("Öl (WTI)", isNum(q.oil?.value) ? `${fmt(q.oil.value, 2)} USD · ${fmtPct(oilDiff)}` : "–", level(isNum(oilDiff) ? Math.abs(oilDiff) : null, T.oil), "Spiegel der globalen Energienachfrage. Prozent = Abstand zum 1-Jahres-Schnitt. Ab ±20 % gelb, ab ±35 % rot.", trend(q.oil?.value, q.oil?.prev, oilDiff < 0)),
    ]},
  ];
  groups.forEach((g) => { g.level = groupLevel(g.rows.map((x) => x.level)); });
  groups.find((g) => g.id === "erholung").level = noSetback(mp) && erLevel !== "none" ? "green" : erLevel;   // wie der Smiley: rot heisst "noch kein Boden"

  const btcPrice = q.bitcoin?.value ?? m.fruehwarner?.bitcoin?.price;
  const signals = [
    { key: "Puls", name: "Puls", src: "VIX", tab: "ind", group: "boerse", focus: "VIX", value: fmt(vix, 1), range: "20 - 25", level: level(vix, T.vix), trend: trend(vix, s.vix?.prev) },
    { key: "Schutz", name: "Schutz", src: "Put/Call", tab: "ind", group: "boerse", focus: "Put/Call", value: fmt(s.putCall?.value, 2), range: `${fmt(pcLim.yellow, 2)} - ${fmt(pcLim.red, 2)}`, level: level(putCall, pcLim), trend: trend(s.putCall?.value, s.putCall?.prev) },
    { key: "Stimmung", name: "Stimmung", src: "Angst&Gier", tab: "ind", group: "boerse", focus: "Angst & Gier", value: isNum(fg) ? Math.round(fg) : "–", range: "45 - 25", level: fearGreedLevel(fg), trend: trend(fg, s.fearGreed?.prev, true) },
    { key: "Fruehwarner", name: "Früh&shy;warner", src: btcK(btcPrice) ? "Bitcoin" : `${fwCount(m.fruehwarner) || 3} Signale`,
      btcValue: btcK(btcPrice), btcLevel: btcK(btcPrice) ? btcLight(m.fruehwarner?.bitcoin) : null, tab: "ind", group: "finanz", focus: "", lights: m.fruehwarner || {}, level: fwLevel, trend: null },
    { key: "Phase", name: "Phase", src: "S&P 500", tab: "ind", group: "boerse", focus: "Marktphase", value: mp ? MPHASE[mp.code].short : "–",
      range: mp ? `seit ${isoToDayMonth(phaseView(mp).since)}` : "", level: mp ? MPHASE[mp.code].level : "none", trend: null },
    { key: "Erholung", name: "Erholung", src: isNum(m.phase?.thrust?.pct) ? "10 Tage" : "3 Signale", tab: "ind", group: "erholung", focus: "", recovery: m.erholung || {}, calm: noSetback(mp) && erLevel !== "none", level: noSetback(mp) && erLevel !== "none" ? "green" : erLevel, trend: null },
  ];

  // Blinken = jetzt beachten: rot UND (heute neu rot ODER heute weiter verschlechtert).
  // Erholung rot heisst nur "noch kein Boden", keine Gefahr: blinkt nie.
  const yesterday = m.history?.length ? dayLevels(m.history.at(-1)) : {};
  const newRed = (k, lvl) => lvl === "red" && ["green", "yellow"].includes(yesterday[k]);
  signals.forEach((x) => { x.alert = x.key !== "Erholung" && x.level === "red" && (x.trend === "worse" || newRed(x.key, x.level)); });
  groups.forEach((g) => {
    g.rows.forEach((r) => { r.alert = r.level === "red" && r.trend === "worse"; });
    g.alert = g.rows.some((r) => r.alert);
  });
  // S&P 500 in der Gruppe Börse (15.12.2026, aus Tab Action verschoben; steht zuoberst).
  // Nur Anzeige: erst nach Gruppenampel und Blinken eingefügt, zählt nicht fürs Lagebild.
  const sp = m.action;
  if (sp && sp.phase in MARKET_PHASES) {
    const pct = Math.round(Math.abs(sp.drawdownPct));
    groups.find((g) => g.id === "boerse").rows.unshift(row("S&P 500", fmt(sp.price, 0),
      { HOCH: "green", ERHOLUNG: "green", ABSTIEG: "yellow", CRASH: "red" }[sp.phase],
      `US-Leitindex. Phase: ${MARKET_PHASES[sp.phase].label}, ${pct ? `${pct} % unter dem Höchststand vom ${isoToDayMonth(sp.highDate)}${sp.highDate.slice(0, 4)}` : "am Höchststand"}. Hoch bis −5 %, Crash ab −20 % ohne Aufwärtstrend.`,
      trend(q.sp500?.value, q.sp500?.prev, true), sp.chart ? "sp500" : null));
  }

  // Zeilen in jeder Gruppe alphabetisch, S&P 500 und Bitcoin immer zuoberst (18.12.2026)
  const onTop = (r) => /^(S&P 500|Bitcoin)/.test(r.name) ? 0 : 1;
  groups.forEach((g) => g.rows.sort((a, b) => onTop(a) - onTop(b) || a.name.localeCompare(b.name, "de")));

  // Gesamtampel: gewichteter Score, Veto-Regeln, 200-Tage-Linie und 3-Tage-Regel
  const total = overallScore(Object.fromEntries(signals.map((x) => [x.key, x.level])), q.sp500?.below200, m.history,
    { Puls: vix, Schutz: putCallScale(putCall, pcLim), Stimmung: fg });

  const diag = diagnose({ breadth, vix, vixRatio, fg, putCall, pcLim, fwLevel, fw: m.fruehwarner, stress: macro.stress?.value, hy: r.hySpread?.value,
    sahm: macro.sahm?.value, yc: r.yieldCurve?.value, erLevel, overall: total.level });
  // Punkt der drei Lagebild-Gruppen = Antwort des Lagebilds (nicht der schlechteste Einzelwert)
  const lageLevel = Object.fromEntries((diag.parts || []).map((p) => [p.q, p.level]));
  [["boerse", LAGE_Q.boerse], ["finanz", LAGE_Q.fundament], ["wirtschaft", LAGE_Q.wirtschaft]].forEach(([id, q]) => {
    const g = groups.find((x) => x.id === id);
    if (g && lageLevel[q]) g.level = lageLevel[q];
  });

  return {
    raw: m, groups, signals, pcLim, mphase: mp, fwLevel, erLevel,
    score: total,
    get overall() { return this.score.level; },
    diag,
    clock: marketClock(m.updated),
  };
}
