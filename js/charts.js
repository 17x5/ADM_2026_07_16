// Gemeinsame Bausteine für alle Seiten: Farben, Symbole, Chart-Fenster, Crash-Marken, lange Verläufe.
// Kennt keine einzelne Seite.
"use strict";

/* ════════════════════════════════════════════════════════════
   DARSTELLUNG
   ════════════════════════════════════════════════════════════ */
const COLOR = { green: "var(--green)", yellow: "var(--yellow)", red: "var(--red)", none: "var(--neutral)" };
const LEVEL_TEXT = { green: "Grün", yellow: "Gelb", red: "Rot", none: "Keine Daten" };

const ICONS = {
  globe:  '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c-3.5 3.5-3.5 14.5 0 18 3.5-3.5 3.5-14.5 0-18z"/>',
  trend:  '<path d="M3 17l5-6 4 3 5-7 4 4"/><path d="M3 14h18" stroke-dasharray="2 2"/>',
  peak:   '<path d="M3 4h18" stroke-dasharray="2 2"/><path d="M3 20l5-9 4 5 3-6 6 10"/>',
  right:  '<path d="M9 6l6 6-6 6"/>',
  left:   '<path d="M15 6l-6 6 6 6"/>',
};
const icon = (name, size = 13, color = "var(--accent)") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

function smiley(lvl, size = 36) {
  const mouth = { green: "M13 27 Q22 35 31 27", red: "M13 32 Q22 24 31 32" }[lvl] || "M13 29 L31 29";
  return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" fill="${COLOR[lvl]}"/>`
    + `<circle cx="15" cy="17" r="2.6" fill="var(--bg)"/><circle cx="29" cy="17" r="2.6" fill="var(--bg)"/>`
    + `<path d="${mouth}" stroke="var(--bg)" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
}

function arrow(dir) {
  const a = {
    worse:  ["M1 2 L11 2 L6 11 Z", "var(--red)",    "schlechter als gestern"],
    better: ["M1 10 L11 10 L6 1 Z", "var(--green)",  "besser als gestern"],
    same:   ["M2 1 L2 11 L11 6 Z",  "var(--yellow)", "unverändert"],
  }[dir] || ["", "", ""];
  return `<svg width="12" height="12" viewBox="0 0 12 12" role="img" aria-label="${a[2]}"><path d="${a[0]}" fill="${a[1]}"/></svg>`;
}

// Ohne Daten oder ohne Vortagesvergleich kein Pfeil ("unverändert" wäre falsch); der Platzhalter hält die Zeilen auf einer Linie
const arrowFor = (x) => x.level === "none" || !x.trend ? `<span class="arrow-gap"></span>` : arrow(x.trend);

const dot = (lvl, label = "") => `<span class="dot" data-level="${lvl}"${label ? ` title="${esc(label)}"` : ""}></span>`;

// Marktphase (17.12.2026): Kopfzeile mit Phase und Dauer, Zeitleiste 1 M / 6 M / 12 M / 3 J (Antippen wechselt), Symbol im aktuellen Block
const RANGE_START = "6M";   // jeder Chart beginnt mit 6 Monaten
const PHASE_RANGES = [["1M", "1 M", 31], ["6M", "6 M", 182], ["12M", "1 J", 365], ["3J", "3 J", 1095], ["10J", "10 J", 3653]];

function screenHeight() {   // sichtbare Höhe bei eingeblendeter Adresszeile
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;width:0;height:100svh";
  document.body.append(probe);
  const h = probe.offsetHeight || innerHeight;
  probe.remove();
  return h;
}

/* ── Chart-Fenster: Verlauf 1 Jahr, ein Aufbau für alle Werte ── */
// Linien-Arten für Legende und Chart
const STROKE = { solid: "", dashed: "6 4", dotted: "2 3" };

const ddmmyy = (iso) => iso ? `${isoToDayMonth(iso)}${iso.slice(2, 4)}` : "";
const pctWord = (v) => fmtPct(v, 1).replace(/^[+−]/, "");   // "2,0 %" ohne Vorzeichen

// Je Chart: Titel, Daten, Schnittlinie, Schwellen (Linien) und Zonen (Flächen), Farbe des letzten Punkts, Text
const CHARTS = {
  us10y: (m) => {
    const v = m.rates?.us10y?.value, lv = level(rd(v, 2), T.us10y);
    return { title: "US-Rendite 10 J · %", rows: m.rates?.us10y?.chart, digits: 2,
      lines: [[T.us10y.yellow, "var(--yellow)", "dashed", "4.75"], [T.us10y.red, "var(--red)", "dashed", "5"]],
      level: lv,
      text: `Rendite ${fmt(v, 2)} %: ${{ green: "unter 4.75 %", yellow: "nahe an 5 % (4.75 - 5)", red: "über 5 %, Anleihen werden zur Alternative zu Aktien" }[lv] || "keine Daten"}. `
        + "Nur Anzeige: Nach den Durchbrüchen über 5 % (1966, 1967, 2006, 2007, 2026) folgte kein Crash." };
  },
  vix: (m) => {
    const v = m.sentiment?.vix?.value;
    return { title: "VIX · 1 Jahr", rows: m.sentiment?.chart?.vix, digits: 1,
      lines: [[T.vix.yellow, "var(--yellow)", "dashed", "20"], [T.vix.red, "var(--red)", "dashed", "25"], [T.mood.panicVix, "var(--red)", "dotted", "28"]],
      level: level(rd(v, 1), T.vix),
      text: `VIX ${fmt(v, 1)}: ${{ green: "ruhig (unter 20)", yellow: "nervös (20 - 25)", red: "Stress (über 25)" }[level(rd(v, 1), T.vix)] || "keine Daten"}. `
        + "Ab 28 und Angst & Gier unter 30 zeigt das Cockpit Panik." };
  },
  fearGreed: (m) => {
    const v = m.sentiment?.fearGreed?.value;
    return { title: "Angst & Gier · 1 Jahr", rows: m.sentiment?.chart?.fearGreed, digits: 0, range: [0, 100],
      zones: [[0, T.fearGreed.redLow, "var(--red)"], [T.fearGreed.greenLow, T.fearGreed.greenHigh, "var(--green)"]],
      lines: [[T.fearGreed.redLow, "var(--red)", "dashed", "25"], [T.fearGreed.greenLow, "var(--green)", "dashed", "45"], [T.fearGreed.greenHigh, "var(--green)", "dashed", "55"]],
      legend: [["unter 25 extreme Angst", "var(--red)", "solid"], ["45 - 55 neutral", "var(--green)", "solid"]],
      level: fearGreedLevel(rd(v)),
      text: `Angst & Gier ${fmt(v, 0)}. Grün von 45 bis 55, unter 25 rot. Für den Erholungs-Radar zählt, ob der Wert nach einem Tief wieder dreht.` };
  },
  credit: (m) => {
    const h = m.rates?.hySpread || {};
    const rows = h.chart || [];
    const above = isNum(h.value) && isNum(h.sma50) && h.value > h.sma50;
    return { title: "Credit Spreads · 1 Jahr · %", rows, avg: "50-Tage-Schnitt", avgBold: true, digits: 2,
      lines: [[T.hySpread.yellow, "var(--yellow)", "dashed", "3.5"]].concat(rows.some((r) => r[1] > 4) ? [[T.hySpread.red, "var(--red)", "dashed", "5"]] : []),
      level: above ? "red" : "green",
      text: `Aufschlag ${fmt(h.value, 2)} %, ${above ? "über" : "unter"} dem 50-Tage-Schnitt (${fmt(h.sma50, 2)} %): `
        + `Frühwarner Kredit ${above ? "rot. Der Stress im Kreditmarkt steigt." : "grün."}` };
  },
  sp500: (m) => {
    const a = m.action || {};
    const crash = isNum(a.high) ? a.high * 0.8 : null;
    const low = Math.min(...(a.chart || []).map((r) => r[1]).filter(isNum));
    return { title: "S&P 500 · 1 Jahr", rows: a.chart, crosses: m.phase?.crosses, avg: "200-Tage-Linie", avg2: "50-Tage-Linie", digits: 0,
      lines: [[a.high, "var(--red)", "dotted", "Hoch"], [isNum(a.high) ? a.high * 0.95 : null, "var(--muted)", "dashed", "−5 %"]]
        .concat(isNum(crash) && low < a.high * 0.85 ? [[crash, "var(--red)", "dashed", "−20 %"]] : []),
      legend: [["Grenze Hoch −5 %", "var(--muted)", "dashed"]],
      level: { HOCH: "green", ERHOLUNG: "green", ABSTIEG: "yellow", CRASH: "red" }[a.phase] || "none",
      text: a.phase ? `${buyReason(a)} Phase S&P 500: ${MARKET_PHASES[a.phase].label}. Hoch bis −5 %, Crash ab −20 % ohne Aufwärtstrend.` : "Keine Daten." };
  },
};

Object.assign(CHARTS, {
  vixCurve: (m) => {
    const c = m.erholung?.vixCurve || {};
    const v = isNum(c.vix) && c.vix3m > 0 ? c.vix / c.vix3m : null;
    const lvl = level(rd(v, 2), T.vixCurve);
    return { title: "VIX-Kurve (VIX ÷ VIX3M) · 1 Jahr", rows: c.chart, digits: 2,
      lines: [[T.vixCurve.yellow, "var(--green)", "dashed", "0.95"], [T.vixCurve.red, "var(--red)", "dashed", "1"]],
      level: lvl,
      text: `Quotient ${fmt(v, 2)}: ${{ green: "entspannt.", yellow: "nervös, aber keine Panik.", red: "Panik, die kurzfristige Angst ist grösser als die für die nächsten 3 Monate." }[lvl] || "keine Daten."} `
        + "Bis 0.95 zählt er im Erholungs-Radar als entspannt." };
  },
  stress: (m) => {
    const x = m.macro?.stress || {};
    const lvl = level(rd(x.value, 2), T.stress);
    return { title: "Finanzstress (St. Louis Fed) · 2 Jahre", rows: x.chart, digits: 2,
      lines: [[0, "var(--muted)", "dashed", "0"], [T.stress.red, "var(--red)", "dashed", "1"]],
      legend: [["0 = Durchschnitt", "var(--muted)", "dashed"]],
      level: lvl,
      text: `Index ${fmt(x.value, 2)} (Stand ${ddmmyy(x.date)}): ${{ green: "weniger Stress als im Durchschnitt.", yellow: "erhöhter Stress.", red: "deutlicher Stress im Finanzsystem." }[lvl] || "keine Daten."} `
        + "Erscheint wöchentlich mit einigen Tagen Verzögerung." };
  },
  bitcoin: (m) => {
    const b = m.fruehwarner?.bitcoin || {};
    const rows = b.chart || [];
    const high = rows.reduce((a, r) => (isNum(r[1]) && (!a || r[1] > a[1]) ? r : a), null);
    const lvl = btcLight(b);
    return { title: "Bitcoin · 1 Jahr · USD", rows, avg: "20-Tage-Schnitt", avgBold: true, digits: 0,
      lines: high ? [[high[1], "var(--red)", "dotted", "Hoch"]] : [],
      level: lvl,
      text: !isNum(b.diffPct) ? "Keine Daten." : `Bitcoin ${fmt(b.price, 0)} USD liegt ${pctWord(b.diffPct)} ${b.diffPct >= 0 ? "über" : "unter"} dem 20-Tage-Schnitt`
        + (high ? ` und ${pctWord((b.price / high[1] - 1) * 100)} unter dem Jahreshoch vom ${ddmmyy(high[0])}` : "") + ". "
        + `Im Frühwarner zählt Bitcoin nur, wenn er unter dem 20-Tage-Schnitt liegt und VIX (über 20, steigend) oder Angst & Gier (unter 45) es bestätigen: ${{ green: "heute nicht ausgelöst.", yellow: "heute einfach bestätigt.", red: "heute doppelt bestätigt." }[lvl] || ""}` };
  },
  sahm: (m) => {
    const x = m.macro?.sahm || {};
    const lvl = level(rd(x.value, 2), T.sahm);
    return { title: "Rezessionssignal (Sahm-Regel) · 3 Jahre", rows: x.chart, digits: 2,
      lines: [[T.sahm.yellow, "var(--yellow)", "dashed", "0.3"], [T.sahm.red, "var(--red)", "dashed", "0.5"]],
      level: lvl,
      text: `Wert ${fmt(x.value, 2)} (Stand ${x.date ? MONTH_NAME[x.date.slice(5, 7)] + " " + x.date.slice(2, 4) : "–"}): ${{ green: "kein Rezessionssignal.", yellow: "die Arbeitslosigkeit steigt, noch kein Signal.", red: "Rezessionssignal: grosse Rückgänge dauern dann meist länger." }[lvl] || "keine Daten."} `
        + "Ab 0.5 gilt eine Rezession als wahrscheinlich. Fehlalarme kommen vor: Im August 2024 lag sie bei 0.57, ohne dass eine Rezession folgte." };
  },
});
const MONTH_NAME = { "01": "Jan", "02": "Feb", "03": "Mär", "04": "Apr", "05": "Mai", "06": "Jun", "07": "Jul", "08": "Aug", "09": "Sep", "10": "Okt", "11": "Nov", "12": "Dez" };


// x-Position nach Datum statt nach Index: Tageswerte und Wochenwerte liegen so richtig auf der Zeitachse (22.12.2026)
function dateX(rows, left, right) {
  const t = rows.map((r) => Date.parse(`${r[0]}T12:00:00Z`)), t0 = t[0], dt = (t.at(-1) - t0) || 1;
  return (i) => left + ((t[i] - t0) / dt) * (right - left);
}
// c = Eintrag aus CHARTS. rows: [Datum, Wert, Schnitt?]
// 1 Monat (31.12.2026): rund 20 Handelstage, Beschriftung je Woche ("7.12."). Weniger als MIN_ROWS Werte: kein Chart, kein Knopf
const MIN_ROWS = 10;
const isMonth = (rows) => (Date.parse(rows.at(-1)[0]) - Date.parse(rows[0][0])) / 864e5 < 45;
const weekNo = (iso) => Math.floor((Date.parse(iso) / 864e5 + 3) / 7);   // Woche beginnt am Montag
const weekTicks = (rows) => rows.map((r, i) => [i, `${Number(r[0].slice(8))}.${Number(r[0].slice(5, 7))}.`]).filter(([i]) => i > 0 && weekNo(rows[i][0]) !== weekNo(rows[i - 1][0]));
// Goldenes Kreuz und Todeskreuz (01.01.2027): runde Marke mit ✕ am Tag der Kreuzung, grün = golden, rot = Todeskreuz. list: [[Datum, "gold"|"tod"], ...]
const CROSS = { gold: ["Goldenes Kreuz", "var(--green)"], tod: ["Todeskreuz", "var(--red)"] };
const crossMarks = (list, from, place, r = 6) => (list || []).filter(([d, k]) => d >= from && CROSS[k]).map(([d, k]) => { const [x, y] = place(d), a = r * 0.42;
  return `<g class="kreuz" data-kreuz="${k}"><title>${CROSS[k][0]} ${longDate(d)}</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${CROSS[k][1]}" stroke="var(--card)" stroke-width="1.4"/><path d="M${(x - a).toFixed(1)} ${(y - a).toFixed(1)}l${2 * a} ${2 * a}m0 ${-2 * a}l${-2 * a} ${2 * a}" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/></g>`; }).join("");
// 50- und 200-Tage-Linie (01.01.2027), rows: [Datum, Kurs, 200 Tage, 50 Tage]. Wo sie sich schneiden, sitzt das Kreuz
const LINE50 = ["50-Tage-Linie", "var(--text)", "solid"], LINE200 = ["200-Tage-Linie", "var(--blue)", "dashed"];
const avgLines = (rows, px, py, w = 1.5) => [[2, LINE200[1], ` stroke-dasharray="${STROKE.dashed}"`], [3, LINE50[1], ""]].map(([c, col, dash]) => { const a = rows.map((r, i) => isNum(r[c]) ? `${px(i).toFixed(1)},${py(r[c]).toFixed(1)}` : null).filter(Boolean);
  return a.length > 1 ? `<polyline points="${a.join(" ")}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round"${dash}/>` : ""; }).join("");
// Beschriftung direkt an der Linie (01.01.2027): sucht je Linie die freiste Stelle, weit weg von Kurs, anderer Linie und Marken.
// box = Zeichenfläche {l, r, t, b}, marks = belegte Punkte [[x, y], ...]. Bleibt weniger als 1 px frei, entfällt die Beschriftung
function avgLabels(rows, px, py, box, marks = [], fs = 11) {
  const pts = [1, 2, 3].map((c) => rows.map((r, i) => isNum(r[c]) ? [px(i), py(r[c])] : null).filter(Boolean)), used = [];
  return [[2, "200 Tage", LINE200[1]], [3, "50 Tage", LINE50[1]]].map(([c, text, col]) => {
    const w = text.length * fs * 0.56, h = fs, own = pts[c - 1]; let best = null;
    const gap = (b, [x, y]) => Math.hypot(Math.max(b.l - x, 0, x - b.r), Math.max(b.t - y, 0, y - b.b));
    for (const [x, y] of own.filter((_, i) => i % Math.max(1, Math.round(own.length / 120)) === 0)) for (const up of [true, false]) {
      const b = { l: x - w / 2, r: x + w / 2 }, near = own.filter((p) => p[0] >= b.l && p[0] <= b.r).map((p) => p[1]).concat(y);
      b.t = up ? Math.min(...near) - 4 - h : Math.max(...near) + 4; b.b = b.t + h;
      if (b.l < box.l || b.r > box.r || b.t < box.t || b.b > box.b) continue;
      const far = Math.min(...pts.flatMap((p, k) => k === c - 1 ? [] : p).filter((p) => p[0] > b.l - 30 && p[0] < b.r + 30).map((p) => gap(b, p)), ...marks.concat(used).map((p) => gap(b, p) - 9), 30);
      const score = far - Math.abs(b.t + h / 2 - y) * 0.3;   // nahe an der eigenen Linie bleiben
      if (far >= 1 && (!best || score > best.score)) best = { score, x, y: b.b - fs * 0.16, b };
    }
    if (!best) return "";
    used.push([best.b.l, best.b.t], [best.b.r, best.b.t], [best.b.l, best.b.b], [best.b.r, best.b.b], [best.x, best.y]);
    return `<text class="lname" x="${best.x.toFixed(1)}" y="${best.y.toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${col}" stroke="var(--card)" stroke-width="3" stroke-opacity=".7" paint-order="stroke">${text}</text>`;
  }).join("");
}
// Belegte Stellen aus fertig gezeichneten Teilen: Texte, Warndreiecke, waagrechte Linien. Für avgLabels
function busySpots(svg, lines = [], l = 0, r = 0) {
  const out = lines.flatMap((y) => Array.from({ length: Math.ceil((r - l) / 12) + 1 }, (_, i) => [l + i * 12, y]));
  for (const [, a, t] of svg.matchAll(/<text([^>]*)>([^<]*)/g)) {
    const n = (k) => Number(a.match(new RegExp(` ${k}="([-\\d.]+)"`))?.[1]), x = n("x"), y = n("y"), fs = n("font-size") || 11;
    if (!isNum(x) || !isNum(y)) continue;
    const w = t.length * fs * 0.56, x0 = /anchor="middle"/.test(a) ? x - w / 2 : /anchor="end"/.test(a) ? x - w : x;
    for (let i = 0; i <= 6; i++) out.push([x0 + w * i / 6, y - fs * 0.35]);
  }
  for (const m of svg.matchAll(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/g)) out.push([Number(m[1]) + 8 * m[3], Number(m[2]) + 8 * m[3]]);
  return out;
}
const crossAt = (list, from, place) => (list || []).filter(([d]) => d >= from).map(([d]) => place(d));
const avgAt = (rows, d) => rows.reduce((a, r) => r[0] <= d && isNum(r[2]) ? r[2] : a, null);   // 200-Tage-Linie am Tag d
// x-Position für ein Datum auf einer Kurve, die nach dateX gezeichnet ist (dort kann der genaue Tag fehlen)
const dayX = (rows, x, d) => { const a = Date.parse(rows[0][0]), b = Date.parse(rows.at(-1)[0]); return x(0) + (Math.min(Date.parse(d), b) - a) / (b - a || 1) * (x(rows.length - 1) - x(0)); };
function chartSvg(c, grow = 0) {   // grow: zusätzliche Höhe, damit das Fenster ausgefüllt ist
  const rows = (c.rows || []).filter((r) => isNum(r[1]));
  if (rows.length < MIN_ROWS) return `<p class="muted">Kein Verlauf verfügbar.</p>`;
  const W = 360, H = 200 + grow, PL = 4, PR = 48, PT = 14, PB = 22;      // Ränder: rechts Platz für die Beschriftung
  const lines = (c.lines || []).filter((l) => isNum(l[0]));
  const vals = rows.flatMap((r) => r.slice(1, 4)).concat(lines.map((l) => l[0])).filter(isNum);
  const pad = (Math.max(...vals) - Math.min(...vals)) * 0.06;
  const [lo, hi] = c.range || [Math.min(...vals) - pad, Math.max(...vals) + pad];
  const x = dateX(rows, PL, W - PR);   // nach Datum: ältere Werte sind wöchentlich (22.12.2026)
  const y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const path = (col) => rows.map((r, i) => isNum(r[col]) ? `${x(i).toFixed(1)},${y(r[col]).toFixed(1)}` : null).filter(Boolean).join(" ");
  const zones = (c.zones || []).map(([a, b, col]) =>
    `<rect x="${PL}" y="${y(b)}" width="${W - PL - PR}" height="${y(a) - y(b)}" fill="${col}" opacity="0.12"/>`).join("");
  const lastY = y(rows.at(-1)[1]);
  // Beschriftung einer Schwelle weglassen, wenn sie den aktuellen Wert überdecken würde
  const hlines = lines.map(([v, col, kind, label, bold]) => `
    <line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-width="${bold ? 2 : 1.2}" stroke-dasharray="${STROKE[kind]}"/>
    ${Math.abs(y(v) - lastY) < 12 ? "" : `<text x="${W - PR + 9}" y="${y(v) + 4}" font-size="10.5" fill="${col}">${label}</text>`}`).join("");
  // Monatsbeschriftung: Jan, Apr, Jul, Okt
  const days = (Date.parse(rows.at(-1)[0]) - Date.parse(rows[0][0])) / 864e5;
  const long = days > 500, decade = days > 2000;   // über 1,5 Jahre: nur Januar; über 5 Jahre: jedes zweite Jahr, nur Jahreszahl
  const MONTH = long ? { "01": "Jan" } : { "01": "Jan", "04": "Apr", "07": "Jul", "10": "Okt" };
  const tick = ([i, t]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${PT}" y2="${H - PB}" stroke="var(--line-soft)"/>
      <text x="${x(i)}" y="${H - 6}" font-size="10.5" fill="var(--muted)" text-anchor="${x(i) < 24 ? "start" : "middle"}">${t}</text>`;
  const ticks = isMonth(rows) ? weekTicks(rows).filter(([i]) => x(i) < W - PR - 14).map(tick).join("") : rows.map((r, i) => [i, r[0]]).filter(([i, d]) => i > 0 && d.slice(5, 7) !== rows[i - 1][0].slice(5, 7) && MONTH[d.slice(5, 7)]
      && (!decade || Number(d.slice(0, 4)) % 2 === 0) && x(i) < W - PR - 14)
    .map(([i, d]) => tick([i, decade ? d.slice(0, 4) : `${MONTH[d.slice(5, 7)]} ${d.slice(2, 4)}`])).join("");
  const last = rows.at(-1);
  const crash = crashMarks(c.phase, rows, x, y, W - PR, lines.map((l) => y(l[0])), [], true), place = (d) => [dayX(rows, x, d), y(avgAt(rows, d) ?? rows[0][1])];
  const names = c.avg2 ? avgLabels(rows, x, y, { l: PL + 2, r: W - PR - 2, t: 2, b: H - PB - 2 }, busySpots(crash, lines.map((l) => y(l[0])), PL, W - PR).concat(crossAt(c.crosses, rows[0][0], place))) : "";
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">
    ${zones}${ticks}${hlines}
    ${c.avg ? `<polyline points="${path(2)}" fill="none" stroke="var(--blue)" stroke-width="${c.avgBold ? 2.4 : 1.4}" stroke-dasharray="${STROKE.dashed}"/>` : ""}
    ${c.avg2 ? `<polyline points="${path(3)}" fill="none" stroke="var(--text)" stroke-width="1.5" opacity=".75"/>` : ""}
    <polyline points="${path(1)}" fill="none" stroke="${c.avg2 ? "var(--green)" : "var(--text)"}" stroke-width="1.6" stroke-linejoin="round"/>${crash}${names}${crossMarks(c.crosses, rows[0][0], place)}
    <circle cx="${x(rows.length - 1)}" cy="${y(last[1])}" r="4.5" fill="${COLOR[c.level] || COLOR.none}" stroke="var(--card)" stroke-width="1.5"/>
    <text x="${W - PR + 9}" y="${y(last[1]) + 4}" font-size="11" font-weight="700" fill="var(--text)">${fmt(last[1], c.digits ?? 1)}</text>
  </svg>`;
}

// Stichwort zum Abwärtstrend im Chart-Fenster (22.12.2026): Tiefpunkt im Datumsbereich [von, bis]. Nur belegte Ereignisse, nichts raten.
// Neue Abwärtstrends bleiben ohne Stichwort, bis es hier nachgetragen wird. Letzter Eintrag: Wikipedia-Artikel (englisch), im grossen Chart antippbar (28.12.2026).
// 2018 hat keinen eigenen Artikel: Sprung in die Zeile der Crash-Liste, cite_ref als Ersatz, falls der Browser die Textsuche nicht kennt.
const WIKI = "https://en.wikipedia.org/wiki/";
const CRASH_EVENTS = [
  ["2018-10-01", "2018-12-31", "Zinsangst & Handelskrieg", "Zinsangst", "List_of_stock_market_crashes_and_bear_markets#cite_ref-40:~:text=The%20S%26P%20500%20index%20peaked%20at%202%2C930"],   // Fed erhöht Zinsen, Handelsstreit USA–China
  ["2020-02-20", "2020-04-30", "Corona-Crash", "Corona", "2020_stock_market_crash"],
  ["2022-01-01", "2022-12-31", "Inflation & Zinswende", "Inflation", "2022_stock_market_decline"],      // Fed erhöht die Zinsen so schnell wie seit 1980 nicht mehr
  ["2025-04-02", "2025-04-30", "US-Zollschock", "Zollschock", "2025_stock_market_crash"],   // 2.4.2025 Zölle auf fast alle Handelspartner, 9.4. Pause für 90 Tage
];
const crashEvent = (date) => CRASH_EVENTS.find(([a, b]) => date >= a && date <= b)?.[2] || "";
// Jeder Abwärtstrend bekommt ein rotes Warndreieck mit Linie zum Tiefpunkt, im Fenster dazu den Rückgang vom Hoch (18.12.2026).
// Zu nahe beieinander: ein Dreieck für den tiefsten Punkt. Prozentzahl nur, wo sie nichts überdeckt.
function redMarks(segs, rows, x, y, sz, right, chart, avoid = [], block = [], k = 1, link = false) {   // block: belegte Flächen, z. B. das Fähnchen «Einstieg». k: Schriftgrösse. link: Crash öffnet Wikipedia
  const red = MPHASE.abwaerts.color, boxes = [], hit = (p, q) => p.l < q.r && p.r > q.l && p.t < q.b && p.b > q.t;
  const curve = (l, r) => Math.min(...rows.filter((_, i) => x(i) >= l - 2 && x(i) <= r + 2).map((r) => y(r[1])));
  const marks = segs.filter((g) => g.code === "abwaerts").map(({ a, b }) => {
    let li = a;
    for (let i = a; i <= b; i++) if (rows[i][1] < rows[li][1]) li = i;
    const l = Math.min(Math.max(x(li) - sz / 2, 0), right + 4 - sz), t = Math.max(curve(l, l + sz) - sz - 5, 0);
    return { li, x: x(li), yl: y(rows[li][1]), l, r: l + sz, t, b: t + sz };
  }).sort((p, q) => q.yl - p.yl).filter((m) => !boxes.some((q) => hit(m, q)) && boxes.push(m));
  // Beschriftung (22.12.2026): Rückgang und Stichwort als Block. Gesucht wird die Stelle, die die Kurve am wenigsten stört:
  // bevorzugt im freien Raum über der Kurve (auch über dem Dreieck), nie auf Kurve, Dreiecken, Linien oder anderen Beschriftungen.
  const labels = chart ? marks.map((m) => {
    const [date, low] = rows[m.li], high = Math.max(...chart.filter((r) => r[0] <= date).map((r) => r[1]));
    const pct = `−${fmt((1 - low / high) * 100, 0)} %`, ev = k > 1 ? CRASH_EVENTS.find(([a, b]) => date >= a && date <= b)?.[3] || "" : crashEvent(date);   // grosse Schrift: ein Wort
    // Langes Stichwort darf auf zwei Zeilen umbrechen (schmaler Block, näher am Dreieck)
    const cut = ev.length > 14 ? [...ev.matchAll(/ /g)].map((x) => x.index).sort((a, b) => Math.abs(a - ev.length / 2) - Math.abs(b - ev.length / 2))[0] : null;
    const layouts = [ev ? [ev] : []].concat(cut ? [[ev.slice(0, cut), ev.slice(cut + 1)]] : [])
      .map((ls) => ({ ls, w: Math.max(pct.length * 6.3, ...ls.map((t) => t.length * 5.7)) * k + 4, h: (14 + ls.length * 12) * k }));
    return { m, pct, layouts, avoid };
  }) : [];
  const pts = rows.map((r, i) => [x(i), y(r[1])]), ys = pts.map((p) => p[1]), bottom = Math.max(...ys);
  const span = (l, r) => { const v = pts.filter(([px]) => px >= l - 3 && px <= r + 3).map((p) => p[1]); return v.length ? [Math.min(...v), Math.max(...v)] : [Infinity, -Infinity]; };
  boxes.push(...block);
  for (const L of labels) {
    const m = L.m, cands = [];
    for (const lay of L.layouts) for (let t = 2; t + lay.h <= bottom; t += 2)
      for (const l of [m.x - lay.w / 2, m.r + 3, m.l - 3 - lay.w]) {
        const q = { l: Math.min(Math.max(l, 0), right - lay.w), t, r: 0, b: t + lay.h, lay };
        q.r = q.l + lay.w;
        const [lo, hi] = span(q.l, q.r);
        const cover = pts.filter(([px, py]) => px >= q.l - 2 && px <= q.r + 2 && py >= q.t - 2 && py <= q.b + 2).length;   // verdeckte Kurvenpunkte
        if (boxes.some((o) => hit(q, o))) continue;                                     // Dreiecke und andere Beschriftungen
        if (marks.some((o) => q.l < o.x + 2 && q.r > o.x - 2 && q.b > o.b && q.t < o.yl)) continue;   // senkrechte Linien
        const under = q.t > hi ? 12 : 0;                                                // unter der Kurve: in der Fläche, etwas weniger schön
        const lines = (L.avoid || []).some((v) => v > q.t - 3 && v < q.b + 3) ? 25 : 0;
        const dist = Math.hypot((q.l + q.r) / 2 - m.x, (q.t + q.b) / 2 - (m.t + m.b) / 2);
        cands.push({ ...q, score: dist * 1.5 + cover * 40 + under + lines + (q.lay.ls.length > 1 ? 6 : 0) });   // nah am Dreieck, Kurve frei
      }
    const best = cands.sort((a, b) => a.score - b.score)[0];
    if (!best) continue;
    boxes.push(best); m.box = best;
    const cx = (best.l + best.r) / 2, halo = 'stroke="var(--card)" stroke-linejoin="round" paint-order="stroke"';
    // Abstand zum Dreieck: feine gestrichelte Hilfslinie, damit klar ist, wozu der Text gehört
    const near = best.b >= m.t - 6 && best.t <= m.b + 6 || best.b >= m.t - 8 && best.b <= m.t && best.l < m.r && best.r > m.l;
    const ty = best.b < m.t ? best.b + 1 : best.t > m.b ? best.t - 1 : (best.t + best.b) / 2, tx = Math.min(Math.max(m.x, best.l + 4), best.r - 4);
    const lead = near ? "" : `<line x1="${tx}" y1="${ty}" x2="${m.x}" y2="${best.b < m.t ? m.t + 2 : m.b}" stroke="${red}" stroke-width="1" stroke-dasharray="2 2" opacity="0.8"/>`;
    m.text = lead + `<text x="${cx}" y="${best.t + 11 * k}" text-anchor="middle" font-size="${10.5 * k}" font-weight="700" fill="var(--red-text)" stroke-width="5" ${halo}>${L.pct}</text>`
      + best.lay.ls.map((t, i) => `<text x="${cx}" y="${best.t + (23 + i * 12) * k}" text-anchor="middle" font-size="${10 * k}" font-weight="600" fill="var(--red-text)" stroke-width="4" ${link ? 'text-decoration="underline"' : ""} ${halo}>${esc(t)}</text>`).join("");
  }
  return marks.map((m) => {
    const text = m.text || "", date = rows[m.li][0], ev = link && CRASH_EVENTS.find(([a, b]) => date >= a && date <= b);
    // Unsichtbare Flächen um Dreieck und Text, damit der Finger trifft
    const pad = (q, d) => `<rect x="${q.l - d}" y="${q.t - d}" width="${q.r - q.l + 2 * d}" height="${q.b - q.t + 2 * d}" fill="transparent"/>`;
    const [open, close] = ev ? [`<a href="${WIKI}${ev[4]}" target="_blank" rel="noopener" aria-label="${esc(ev[2])}: Artikel auf Wikipedia öffnen (englisch)">${pad(m, 8)}${m.box ? pad(m.box, 4) : ""}`, "</a>"] : ["", ""];
    return `<g class="rm">${open}<!-- 22.12.2026: keine senkrechte Linie zum Tiefpunkt mehr (störte die Kurve) -->
      <path transform="translate(${m.l} ${m.t}) scale(${sz / 16})" d="M8 1.2 15.2 14.4H.8z" fill="${red}" stroke="${red}" stroke-width="1.4" stroke-linejoin="round"/>
      <path transform="translate(${m.l} ${m.t}) scale(${sz / 16})" d="M8 5.6v4.2M8 12.2v.1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>${text}${close}</g>`;
  }).join("");
}

// Kurs 3 Monate später (63 Börsentage), S&P 500 1991–2026: steigt > +5 %, seitwärts ±5 %, fällt < −5 % (18.12.2026)
const PHASE_ODDS = { aufwaerts: [33, 58, 8], ruecksetzer: [44, 40, 16], abwaerts: [36, 32, 32], erholung: [40, 38, 22] };
function oddsBar(code, odds) {
  const o = odds || PHASE_ODDS[code], parts = [["steigt", "var(--green)", "#fff"], ["seitwärts", "var(--neutral)", "#fff"], ["fällt", "var(--red)", "#fff"]];
  return `<div class="odds">${o.map((v, i) => `<span style="flex:${v};background:${parts[i][1]};color:${parts[i][2]}">${v} %</span>`).join("")}</div>
    <div class="odds__legend">${o.map((v, i) => `<span>${parts[i][0]}${odds ? "<br>" + ["über +5", "±5", "unter −5"][i] + "\u00a0%" : i === 0 ? " (über +5 %)" : i === 1 ? " (±5 %)" : " (unter −5 %)"}</span>`).join("")}</div>`;
}

function crashMarks(ph, rows, x, y, right, avoid = [], block = [], link = false) {   // rotes Warndreieck für jeden Abwärtstrend, wie im Chart der Marktphase
  if (!ph) return "";
  const segs = [];
  rows.forEach((r, i) => { const code = phaseAt(ph, r[0]) || ""; if (segs.at(-1)?.code === code) segs.at(-1).b = i; else segs.push({ code, a: i, b: i }); });
  return redMarks(segs, rows, x, y, 18, right, ph.chart, avoid, block, 1.2, link);
}

// Lange Verläufe (22.12.2026): data/charts.json wird erst beim ersten Öffnen eines Charts geladen.
// Kompakt gespeichert: {from, r: [[Tage seit from, Wert, Schnitt?], ...]}; älter als rund 1 Jahr 1 Punkt pro Woche.
const LONG_KEY = { trend: "world", high: "world", vix: "vix", fearGreed: "fearGreed", credit: "credit", sp500: "sp500",
  vixCurve: "vixCurve", stress: "stress", bitcoin: "bitcoin", sahm: "sahm", us10y: "us10y" };
let longCharts = null, longChartsJob = null;
function loadLongCharts() {
  if (longCharts || longChartsJob) return longChartsJob;
  longChartsJob = fetch(`data/charts.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
    .then((j) => { longCharts = Object.fromEntries(Object.entries(j?.series || {}).map(([k, v]) => [k, unpackRows(v)])); })
    .catch(() => {}).finally(() => { longChartsJob = null; });
  return longChartsJob;
}
function unpackRows(s) {
  if (!s?.from || !Array.isArray(s.r)) return [];
  const d0 = Date.parse(`${s.from}T12:00:00Z`);
  return s.r.map(([o, ...v]) => [new Date(d0 + o * 864e5).toISOString().slice(0, 10), ...v]);
}
// Verlauf für den gewählten Zeitraum: lange Reihe bis zum Beginn der Tageswerte aus market.json, danach diese
function rangeRows(rows, kind, rangeKey, today) {
  const long = longCharts?.[LONG_KEY[kind]] || [], cur = rows || [];
  const all = cur.length ? long.filter((r) => r[0] < cur[0][0]).concat(cur) : long;
  const span = (PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[2])[2];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const out = all.filter((r) => r[0] >= from);
  return { rows: out, short: out.length && out[0][0] > addDays(from, 45) ? out[0][0].slice(0, 4) : null, loading: !longCharts && span > 365 };
}
// month: false bei Wochen- und Monatswerten, dort ergibt 1 M keinen Chart
const chartRangeButtons = (month) => `<div class="pranges">${PHASE_RANGES.filter(([k]) => month || k !== "1M").map(([k, t]) =>
  `<button type="button" data-action="chart-range" data-range="${k}" aria-pressed="${k === ui.chartRange}">${t}</button>`).join("")}</div>`;
// Fenster (29.12.2026): liegt überall genau über der Kachel (Element mit data-window), sonst so breit wie die Seite und hoch bis zum Bildschirmrand.
// html(grow) liefert den Inhalt, der Chart darin wächst oder schrumpft, bis die Höhe stimmt. Passt es trotzdem nicht, scrollt das Fenster.
let sheetHtml = null;
function showSheet(html) {
  const sheet = $("chartSheet"), card = [...document.querySelectorAll("[data-window]")].find((e) => e.offsetParent);
  sheetHtml = html;
  sheet.hidden = false;
  document.body.style.overflow = "hidden";        // Seite dahinter scrollt nicht mit
  const r = (card || $("book")).getBoundingClientRect(), top = r.top + scrollY, room = screenHeight() - top - 8, height = card ? Math.min(r.height, room) : Math.min(room, 800);
  let grow = 0;
  for (let k = 0; k < 3; k++) {
    sheet.innerHTML = html(grow);
    const box = sheet.firstElementChild, svg = box.querySelector(":scope > svg");
    box.style.cssText = `left:${r.left}px;top:${top}px;width:${r.width}px;height:${height}px`;
    if (!svg) return;
    const width = svg.getBoundingClientRect().width, spare = top + height - 12 - box.lastElementChild.getBoundingClientRect().bottom;
    if (!width || Math.abs(spare) < 2) return;
    const next = Math.max(-60, Math.floor(grow + spare * 360 / width));
    if (next === grow) return;
    grow = next;
  }
}
const fitSheet = () => { if (sheetHtml && !$("chartSheet").hidden) showSheet(sheetHtml); };   // nach Drehen oder neuer Fenstergrösse
function openChart(model, kind) {
  const c = CHARTS[kind]?.(model.raw);
  if (!c) return;
  if (!longCharts) loadLongCharts()?.then(() => { if (!$("chartSheet").hidden && $("chartSheet").dataset.kind === kind) openChart(model, kind); });
  const month = rangeRows(c.rows, kind, "1M", zurichToday()).rows.filter((r) => isNum(r[1])).length >= MIN_ROWS;
  const rr = rangeRows(c.rows, kind, ui.chartRange, zurichToday());
  c.rows = rr.rows;
  c.title = c.title.replace(/ · \d+ (Jahre|Jahr)/, "") + (rr.short ? ` · ab ${rr.short}` : "");
  $("chartSheet").dataset.kind = kind;
  const legend = [["Verlauf", c.avg2 ? "var(--green)" : "var(--text)", "solid"]].concat(c.avg2 ? [[c.avg2, "var(--text)", "solid"]] : [])
    .concat(c.avg ? [[c.avg, "var(--blue)", "dashed"]] : [])
    .concat((c.lines || []).filter((l) => l[3] === "Hoch").map(() => ["Hoch", "var(--red)", "dotted"]))
    .concat(c.legend || []);
  showSheet((grow) => `<div class="sheet__box" role="dialog" aria-modal="true" aria-label="${esc(c.title)}">
    <div class="sheet__head"><span>${esc(c.title)}</span><button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${chartRangeButtons(month)}
    ${rr.loading && c.rows.length < MIN_ROWS ? `<p class="loading">Lade Verlauf…</p>` : chartSvg(c, grow)}
    <div class="legend">${legend.map(([t, col, s]) => `<span style="--c:${col};--s:${s}">${esc(t)}</span>`).join("")}</div>
    <p>${esc(c.text)}</p>
  </div>`);
}
function closeChart() {
  $("chartSheet").hidden = true; sheetHtml = null;
  document.body.style.overflow = "";
}
