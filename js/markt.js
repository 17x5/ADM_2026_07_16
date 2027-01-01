// Marktseite: Smileys mit ihren Indikatoren, Marktphase S&P 500. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

// Fenster je Smiley: Name = Ampel, daneben Wert und Kurztext. Farben im Frühwarner und in der Erholung wie die Punkte unter dem Smiley.
const SHEET = {
  Puls: [["VIX", "VIX"], ["VIX-Kurve", "VIX-Kurve"], ["MOVE-Index", "MOVE"]],
  Schutz: [["Put/Call", "Put/Call"], ["Gold", "Gold"]],
  Stimmung: [["market_momentum_sp500", "Markt-Schwung"], ["stock_price_strength", "Aktien-Stärke"], ["stock_price_breadth", "Marktbreite"], ["put_call_options", "Put/Call"], ["market_volatility_vix", "VIX"], ["junk_bond_demand", "Junk Bonds"], ["safe_haven_demand", "Safe Haven"]],
  Fruehwarner: [["Small Caps", "Small Caps"], ["Breiter Markt", "Breiter Markt"], ["Credit Spreads", "Kredit"], ["Bitcoin 7 / 30 Tage", "Bitcoin"]],
  Phase: [["S&P 500", "S&P 500"], ["Finanzstress", "Finanz\u00adstress"], ["Rezessionssignal", "Rezession"], ["Zinskurve 10J–2J", "Zinskurve"], ["US-Rendite 10 J", "US-Rendite"], ["Öl (WTI)", "Öl"], ["Shiller-KGV", "Shiller-KGV"]],
  Erholung: [["Angst dreht", "Angst dreht"], ["Kredit beruhigt", "Kredit"], ["VIX entspannt", "VIX"], ["Kursschub", "Kursschub"]],
};

// Indikatorseiten (24.12.2026): je Zeile Wert, Pfeil (Veränderung in 1 Woche), ein Satz zur Lage und ein Balken mit den Ampelgrenzen.
//   pos  = Zahl auf dem Balken       move = Zahl für den Pfeil (sonst pos)      flat = so wenig gilt als stabil
//   good = "tief", "hoch" oder die Mitte, zu der es gut ist                     say  = [grün, gelb, rot] oder Funktion
//   zones = [Anfang, [Ende, Farbe], …]
const G = "green", Y = "yellow", R = "red";
const pctOf = (a, b) => isNum(a) && isNum(b) && b !== 0 ? (a / b - 1) * 100 : null;
const up = (t, from, to) => [from, [t.yellow, G], [t.red, Y], [to, R]];
const both = (t, to) => [-to, [-t.red, R], [-t.yellow, Y], [t.yellow, G], [t.red, Y], [to, R]];
const side = (x, word) => `${word}, ${fmt(Math.abs(x), 0)} % ${x >= 0 ? "über" : "unter"} Schnitt`;
const cnn = (key, low, mid, high) => ({ pos: (m) => m.sentiment?.parts?.[key]?.score, flat: 5, good: 50, zones: () => [0, [25, R], [45, Y], [55, G], [100, Y]],
  say: (x) => { const v = Math.round(x), w = moodWord(v); return `${w[0].toUpperCase()}${w.slice(1)}: ${v < 45 ? low : v <= 55 ? mid : high}`; } });
const ROWS = {
  "VIX": { pos: (m) => m.sentiment?.vix?.value, flat: 1, good: "tief", zones: () => up(T.vix, 10, 40), say: ["Ruhig, wenig Angst", "Nervös, mehr Schwankung", "Stress an der Börse"] },
  "VIX-Kurve": { pos: (m) => pctOf(m.erholung?.vixCurve?.vix, m.erholung?.vixCurve?.vix3m) / 100 + 1 || null, flat: 0.03, good: "tief", zones: () => up(T.vixCurve, 0.7, 1.2), say: ["Keine akute Angst", "Kurzfristig angespannt", "Akute Angst"] },
  "MOVE-Index": { pos: (m) => m.quotes?.move?.value, flat: 4, good: "tief", zones: () => up(T.move, 50, 160), say: ["Anleihen sind ruhig", "Anleihen sind unruhig", "Stress bei Anleihen"] },
  "Put/Call": { pos: (m) => m.sentiment?.putCall?.value, flat: 0.03, good: "tief", zones: (m) => up(putCallLimits(m.sentiment?.putCall?.avg1y), 0.5, 1.1), say: ["Kaum Absicherung gefragt", "Mehr Absicherung als sonst", "Viele sichern sich ab"] },
  "Gold": { pos: (m) => m.quotes?.gold?.diffPct, move: (m) => m.quotes?.gold?.value, flatPct: 1, good: 0, zones: () => both(T.gold, 12), show: (m) => `${fmt(m.quotes.gold.value, 0)} $`,
    say: (x) => Math.abs(x) < T.gold.yellow ? "Ruhig, nahe am Schnitt" : side(x, x > 0 ? "Gesucht" : "Schwach") },
  market_momentum_sp500: cnn("market_momentum_sp500", "schwacher Schwung", "normaler Schwung", "starker Schwung"),
  stock_price_strength: cnn("stock_price_strength", "wenige neue Hochs", "Hochs und Tiefs ausgeglichen", "viele neue Hochs"),
  stock_price_breadth: cnn("stock_price_breadth", "wenige Aktien steigen", "ausgeglichen", "viele Aktien steigen"),
  put_call_options: cnn("put_call_options", "viel Absicherung", "normale Absicherung", "kaum Absicherung"),
  market_volatility_vix: cnn("market_volatility_vix", "hohe Schwankung", "normale Schwankung", "tiefe Schwankung"),
  junk_bond_demand: cnn("junk_bond_demand", "Risiko wird gemieden", "normale Nachfrage", "Risiko ist gesucht"),
  safe_haven_demand: cnn("safe_haven_demand", "Flucht in Anleihen", "ausgeglichen", "Aktien bevorzugt"),
  "Small Caps": { pos: (m) => m.fruehwarner?.smallCaps?.diffPct, flat: 1, good: "hoch", zones: () => [-8, [-FW_BAND, R], [FW_BAND, Y], [8, G]], say: ["Kleine Firmen sind stark", "Nahe am Durchschnitt", "Kleine Firmen sind schwach"] },
  "Breiter Markt": { pos: (m) => m.fruehwarner?.breadth?.diffPct, flat: 1, good: "hoch", zones: () => [-8, [-FW_BAND, R], [FW_BAND, Y], [8, G]], say: ["Viele Aktien ziehen mit", "Nahe am Durchschnitt", "Nur wenige Aktien tragen"] },
  "Credit Spreads": { pos: (m) => pctOf(m.fruehwarner?.credit?.value, m.fruehwarner?.credit?.sma50), move: (m) => m.fruehwarner?.credit?.value, flat: 0.08, good: "tief", zones: () => [-20, [0, G], [20, R]],
    say: (x, lvl) => lvl === G ? "Kein Stress bei Krediten" : x <= 5 ? "Risiko leicht teurer als üblich" : "Risiko deutlich teurer" },
  "Bitcoin 7 / 30 Tage": { pos: (m) => m.fruehwarner?.bitcoin?.diffPct, move: (m) => m.fruehwarner?.bitcoin?.price, flatPct: 3, good: "hoch", zones: (m, lvl) => [-20, [0, lvl], [20, G]], show: (m) => `${fmt(m.fruehwarner.bitcoin.price / 1000, 1)}k $`,
    say: (x, lvl, m) => lvl === R ? "Flucht aus dem Risiko" : lvl === Y ? "Risikolust sinkt" : x < 0 ? "Schwach, aber ohne Warnung" : (m.quotes?.bitcoin?.pct30d ?? 0) <= -10 ? `Fängt sich, 30 Tage ${fmtPct(m.quotes.bitcoin.pct30d, 0)}` : "Risikolust ist da" },
  "S&P 500": { pos: (m) => m.action?.drawdownPct, move: (m) => m.quotes?.sp500?.value, flatPct: 1, good: "hoch", zones: () => [-30, [-20, R], [-5, Y], [0, G]], say: (x) => x > -0.5 ? "Am Höchststand" : `${fmt(-x, 1)} % unter dem Hoch` },
  "Finanzstress": { pos: (m) => m.macro?.stress?.value, last: (m) => m.macro?.stress?.prev, flat: 0.05, good: "tief", zones: () => up(T.stress, -1.5, 3), say: ["Weniger Stress als normal", "Mehr Stress als normal", "Finanzsystem unter Druck"] },
  "Rezessionssignal": { pos: (m) => m.macro?.sahm?.value, last: (m) => m.macro?.sahm?.prev, flat: 0.05, good: "tief", zones: () => up(T.sahm, -0.3, 1), say: ["Kein Rezessionssignal", "Arbeitsmarkt schwächelt", "Rezession wahrscheinlich"] },
  "Zinskurve 10J–2J": { pos: (m) => m.rates?.yieldCurve?.value, flat: 0.05, good: "hoch", zones: () => [-1, [0, R], [0.5, Y], [2, G]], say: ["Normal, keine Warnung", "Flach, leicht auffällig", "Verkehrt: Rezessionswarnung"] },
  "US-Rendite 10 J": { pos: (m) => m.rates?.us10y?.value, flat: 0.05, good: "tief", zones: () => up(T.us10y, 3.5, 6), say: ["Kaum Konkurrenz für Aktien", "Anleihen werden attraktiv", "Starke Konkurrenz für Aktien"] },
  "Öl (WTI)": { pos: (m) => pctOf(m.quotes?.oil?.value, m.quotes?.oil?.avg1y), move: (m) => m.quotes?.oil?.value, flatPct: 2, good: 0, zones: () => both(T.oil, 50), show: (m) => `${fmt(m.quotes.oil.value, 0)} $`,
    say: (x) => Math.abs(x) < T.oil.yellow ? "Preis ist normal" : side(x, x > 0 ? "Teuer" : "Billig") },
  "Shiller-KGV": { pos: (m) => m.valuation?.value, last: (m) => m.valuation?.prev, flat: 0.3, good: "tief", zones: () => up(T.cape, 15, 45), say: ["Normal bewertet", "Aktien sind teuer", "Aktien sind sehr teuer"] },
  "Angst dreht": { pos: (m) => m.erholung?.fearTurn?.value, flat: 5, good: "hoch", zones: () => [0, [25, R], [100, G]], say: ["Die Angst lässt nach", "Erste Besserung", "Noch keine Wende"] },
  "Kredit beruhigt": { pos: (m) => pctOf(m.erholung?.credit?.value, m.erholung?.credit?.sma10), move: (m) => m.erholung?.credit?.value, flat: 0.08, good: "tief", zones: () => [-15, [0, G], [15, R]], show: (m) => `${fmt(m.erholung.credit.value, 2)} %`, say: ["Kredite entspannen sich", "Noch nicht entspannt", "Kredite werden teurer"] },
  "VIX entspannt": { pos: (m) => pctOf(m.erholung?.vixCurve?.vix, m.erholung?.vixCurve?.limit), move: (m) => m.erholung?.vixCurve?.vix, flat: 1, good: "tief", zones: (m, lvl) => [-30, [0, G], [30, lvl === R ? R : Y]], say: ["Klar entspannt", "Noch nicht entspannt", "Die Angst nimmt zu"] },
  "Kursschub": { pos: (m) => m.phase?.thrust?.pct, flat: 1, good: "hoch", zones: () => [-10, [0, R], [6, Y], [12, G]], say: ["Kräftiger Schub nach oben", "Leichtes Plus, noch kein Schub", "Kein Schub, Kurse fallen"] },
};
// Pfeil: Richtung des Werts; Farbe: grün = gut für die Lage, rot = schlecht, gelb = stabil
function rowTrend(c, m) {
  const num = c.move || c.pos, now = num(m), old = c.last ? c.last(m) : m.week ? num(m.week) : null;
  if (!isNum(now) || !isNum(old)) return null;
  const d = c.flatPct ? pctOf(now, old) : now - old;
  if (Math.abs(d) < (c.flatPct || c.flat)) return { dir: "gleich", level: Y };
  let good = c.good === "tief" ? d < 0 : d > 0;
  if (isNum(c.good)) {
    const a = c.pos(m), b = m.week ? c.pos(m.week) : null;
    if (!isNum(a) || !isNum(b)) return { dir: d > 0 ? "hoch" : "runter", level: Y };
    const nearer = Math.abs(b - c.good) - Math.abs(a - c.good);
    if (Math.abs(nearer) < (c.flat || 1)) return { dir: d > 0 ? "hoch" : "runter", level: Y };   // gleich weit von der Mitte: weder besser noch schlechter
    good = nearer > 0;
  }
  return { dir: d > 0 ? "hoch" : "runter", level: good ? G : R };
}
// Balken nur, wenn seine Farbe an der Marke zur Ampel passt (manche Ampeln haben eine Zusatzregel)
function rowScale(c, m, lvl) {
  const x = c.pos(m), z = c.zones(m, lvl);
  if (!isNum(x)) return "";
  const from = z[0], to = z[z.length - 1][0], v = Math.min(to, Math.max(from, x)), pc = (n) => Math.round((n - from) / (to - from) * 1000) / 10;
  const near = z.slice(1).filter(([end, col], i) => col === lvl && v <= end + 1e-9 && v >= (i ? z[i][0] : from) - 1e-9);
  if (!near.length) return "";
  const parts = z.slice(1).map(([end, col], i) => `<i style="left:${pc(i ? z[i][0] : from)}%;right:${rd(100 - pc(end), 1)}%" data-level="${col}"></i>`).join("");
  return `<span class="irow__bar" aria-hidden="true">${parts}<em style="left:${Math.min(98, Math.max(2, pc(v)))}%"></em></span>`;
}
const ROW_ARROW = { hoch: ["M4 16 16 4M7 4h9v9", "steigt"], gleich: ["M2 10h16M12 4l6 6-6 6", "stabil"], runter: ["M4 4 16 16M16 7v9H7", "sinkt"] };
const rowArrow = (tr) => tr ? `<svg class="irow__a" data-level="${tr.level}" viewBox="0 0 20 20" width="17" height="17" role="img" aria-label="${ROW_ARROW[tr.dir][1]}"><path d="${ROW_ARROW[tr.dir][0]}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` : "";
const glue = (s) => String(s).replace(/ %/g, "\u00a0%");   // Zahl und % nie trennen
const moodWord = (v) => v < 25 ? "extreme Angst" : v < 45 ? "Angst" : v <= 55 ? "neutral" : v <= 75 ? "Gier" : "extreme Gier";   // Stufen wie CNN
function openSheet(model, key) {
  const s = model.signals.find((x) => x.key === key), rows = model.groups.flatMap((g) => g.rows), el = $("indSheet"), w = model.raw.fruehwarner || {};
  const fwLevel = key === "Fruehwarner" ? { "Small Caps": fwSig(w.smallCaps), "Breiter Markt": fwSig(w.breadth), "Credit Spreads": redGreen(w.credit), "Bitcoin 7 / 30 Tage": btcLight(w.bitcoin) } : {};
  el.dataset.level = s.level; el.dataset.key = key;
  el.innerHTML = `<div class="isheet__head">${smiley(s.level, 32)}<span>${key === "Stimmung" && isNum(model.raw.sentiment?.fearGreed?.value) ? `Angst & Gier: ${fmt(model.raw.sentiment.fearGreed.value, 0)} · ${moodWord(Math.round(model.raw.sentiment.fearGreed.value))}` : s.name.replace("&shy;", "")}</span><button type="button" data-sheet-close aria-label="Zurückblättern">✕</button></div>
    <div class="isheet__dots" aria-hidden="true">${Object.keys(SHEET).map((k) => `<i${k === key ? " data-on" : ""}></i>`).join("")}</div>
    ${s.calm ? '<p class="isheet__note">Kein Rückschlag: Der Markt steht nahe am Hoch, es gibt nichts zu erholen. Die Signale erscheinen wieder nach einem Rücksetzer.</p>' : ""}
    <div class="isheet__list">${(s.calm ? [] : SHEET[key]).map(([n, label]) => {
      const c = ROWS[n], pv = model.raw.sentiment?.parts?.[n]?.score;   // Stimmung: Teil von Angst & Gier, gleiche Ampelregel wie der Gesamtwert
      const x = key === "Stimmung" ? { value: isNum(pv) ? `${Math.round(pv)}` : "–", level: isNum(pv) ? fearGreedLevel(Math.round(pv)) : "none" } : rows.find((r) => r.name === n);
      if (!x) return "";
      const lvl = fwLevel[n] || x.level, pos = c.pos(model.raw), known = isNum(pos) && lvl !== "none";
      const val = known && c.show ? c.show(model.raw) : x.value.replace(/ \(.*/, "");
      const say = !known ? "Keine Daten" : typeof c.say === "function" ? c.say(pos, lvl, model.raw) : c.say[[G, Y, R].indexOf(lvl)];
      const tag = x.chart ? `button type="button" data-action="chart" data-chart="${x.chart}"` : "div";
      return `<${tag} class="irow" data-level="${lvl}"><b>${esc(label)}</b><span class="irow__v num"><span>${esc(glue(val))}</span>${rowArrow(rowTrend(c, model.raw))}${x.chart ? '<i aria-hidden="true">›</i>' : ""}</span><span class="irow__t">${esc(glue(say))}</span>${known ? rowScale(c, model.raw, lvl) : ""}</${tag.split(" ")[0]}>`; }).join("")}</div>
    ${s.calm ? "" : `<p class="isheet__foot">Pfeil: Veränderung in 1 Woche${key === "Phase" ? ", bei Rezession und Shiller-KGV in 1 Monat" : ""}.<br>Grün = besser, rot = schlechter, gelb = kaum verändert.</p>`}`;
}

function renderSignals(model) {
  $("overallBar").dataset.level = model.overall;
  // Kopfzeile zeigt das Lagebild statt nur der Farbe; Farbe und Prozent bleiben
  $("overallBar").textContent = `${model.diag.level !== "none" ? model.diag.title : `Gesamt: ${LEVEL_TEXT[model.overall]}`}${isNum(model.score.pct) ? ` · ${model.score.pct} %` : ""}`;
  $("weekBar").hidden = !model.raw.weekcheck?.weeks?.length;
  $("weekBar").innerHTML = (model.raw.weekcheck?.weeks || []).map((x) => `<i data-level="${weekLevel(x[1])}"></i>`).join("");
  $("signalsCard").dataset.level = model.overall;
  $("appTitle").dataset.level = model.overall;
  const pos = (k) => erLight(k, model.raw);   // Erholung: grün = erfüllt, gelb = auf dem Weg, rot = läuft weg
  $("signals").innerHTML = model.signals.map((s) => {
    const fwDots = s.lights ? `<span class="lights">${dot(fwSig(s.lights.smallCaps), "Small Caps")}${dot(fwSig(s.lights.breadth), "Breite")}${dot(redGreen(s.lights.credit), "Kredit")}${s.lights.bitcoin ? dot(btcLight(s.lights.bitcoin), "Bitcoin") : ""}</span>` : "";
    const value = s.lights && s.btcValue
      ? `<span class="signal__value num" style="color:${COLOR[s.btcLevel] || COLOR.none}">${s.btcValue}</span>`
      : s.lights
      ? fwDots
      : s.recovery
      ? `<span class="signal__value num" style="color:${COLOR[pos("thrust")] || COLOR.none}">${isNum(model.raw.phase?.thrust?.pct) ? fmtPct(model.raw.phase.thrust.pct, 1).replace(/\s%$/, "%") : ""}</span>`   // Kursschub; Erholungs-Punkte stehen eine Zeile tiefer, auf Höhe der Frühwarner-Punkte
      : `<span class="signal__value num">${esc(s.value)}</span>`;
    return `<button type="button" class="signal" data-sheet="${s.key}"${s.alert ? ' data-alert="true"' : ""} aria-label="${s.name.replace("&shy;", "")}: ${LEVEL_TEXT[s.level]}${s.alert ? ", jetzt beachten" : ""}">
      ${smiley(s.level, 32)}<span class="signal__name">${s.name}</span><span class="signal__src">${s.src}</span>
      ${value}${s.lights && s.btcValue ? fwDots : s.calm ? `<span class="signal__range">kein Rück&shy;schlag</span>` : s.recovery ? `<span class="lights">${dot(pos("fearTurn"), "Angst dreht")}${dot(pos("credit"), "Kredit beruhigt")}${dot(pos("vixCurve"), "VIX entspannt")}</span>` : `<span class="signal__range num"${/\d - \d/.test(s.range || "") ? ' data-nowrap' : ""}>${s.range || ""}</span>`}${arrowFor(s)}</button>`;
  }).join("");
}

const PHASE_ICON = {   // schlicht und einfarbig, Farbe wie die Schrift im Balken (17.12.2026)
  sonne: `<circle cx="16" cy="16" r="6"/><path d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M6.5 25.5l2.8-2.8M22.7 9.3l2.8-2.8" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/>`,
  wolke: `<path d="M8 23a6 6 0 0 1-.4-12A8 8 0 0 1 23 12.5 5.3 5.3 0 0 1 24.5 23z"/>`,
  gewitter: `<path d="M8 17a5.5 5.5 0 0 1-.4-11A7.5 7.5 0 0 1 22 7.3 4.9 4.9 0 0 1 23.4 17z"/>`
    + [[7, 19.5, 1], [14.5, 19.5, 1], [3.6, 25.5, 0.8], [11, 25.5, 0.8]].map(([x, y, r]) =>          // Regentropfen
      `<path d="M${x} ${y}c${1.4 * r} ${2 * r} ${2.2 * r} ${3.2 * r} ${2.2 * r} ${4.1 * r}a${2.2 * r} ${2.2 * r} 0 0 1-${4.4 * r} 0c0-${0.9 * r} ${0.8 * r}-${2.1 * r} ${2.2 * r}-${4.1 * r}z"/>`).join("")
    + `<path d="M24.5 17.5 18.5 25.5h4.3l-2.3 6.3 7.6-9.3h-4.4l2.4-5z"/>`,                         // Blitz rechts
};
const PHASE_SYMBOL_NAME = { sonne: "Sonne: ruhig, keine Warnsignale", wolke: "Wolke: getrübt", gewitter: "Gewitter: stürmisch" };
// Zeitleiste als Strich (18.12.2026): Name über dem Strich, aktuelle Phase volle Farbe, vergangene blass, Wetter-Symbol rechts am Ende
function phaseTimeline(mp, rangeKey, today) {
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[2];
  const W = 388, x0 = 4, x1 = W - 4, xe = mp.symbol ? x1 - 30 : x1, ly = 24, lw = 8, t = (iso) => new Date(`${iso}T12:00:00Z`).getTime();
  const end = t(today), start = end - span * 864e5, X = (ms) => x0 + (Math.max(ms, start) - start) / (end - start) * (xe - x0);
  const segs = mp.history.map(([d, code], i) => ({ code, a: t(d), b: i + 1 < mp.history.length ? t(mp.history[i + 1][0]) : end }))
    .filter((g) => g.b > start);
  if (segs.length && segs[0].a < t(mp.historyFrom || mp.history[0][0])) segs[0].a = t(mp.historyFrom);
  const out = [];
  segs.forEach((g, i) => {
    const cur = i === segs.length - 1, P = MPHASE[g.code], xa = X(g.a) + (i ? 1 : 0), w = Math.max(X(g.b) - xa - (cur ? 0 : 1), 1.5);
    out.push(`<rect x="${xa.toFixed(1)}" y="${ly - lw / 2}" width="${w.toFixed(1)}" height="${lw}" rx="1.5" fill="${cur ? P.color : P.past}"/>`);
    const name = [P.label, P.short].find((n) => w >= n.length * 7.2 + 4);   // 12,5 px: ca. 7,2 px pro Zeichen
    if (name) out.push(`<text x="${xa.toFixed(1)}" y="${ly - 9}" font-size="12.5" font-weight="${cur ? 700 : 600}" fill="${cur ? P.color : "#C9CFD6"}">${name}</text>`);
  });
  if (mp.symbol && PHASE_ICON[mp.symbol] && segs.length) {
    const c = MPHASE[segs.at(-1).code].color, sz = 24;
    out.push(`<svg x="${x1 - sz}" y="${ly - sz / 2}" width="${sz}" height="${sz}" viewBox="0 0 32 32" fill="${c}" color="${c}"><title>${PHASE_SYMBOL_NAME[mp.symbol]}</title>${PHASE_ICON[mp.symbol]}</svg>`);
  }
  // Monatsstriche; Beschriftung: 6 M jeden Monat, 12 M jeden zweiten, 3 J nur Jahre
  const ty = ly + lw / 2 + 2;
  for (let d = new Date(start); d.getTime() <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDate() !== 1) continue;
    const xm = X(d.getTime()), m = d.getUTCMonth();
    out.push(`<line x1="${xm.toFixed(1)}" x2="${xm.toFixed(1)}" y1="${ty}" y2="${ty + 3}" stroke="#5A636E"/>`);
    const show = rangeKey === "6M" ? true : rangeKey === "3J" ? m === 0 : m % 2 === 0;
    if (show && xm < xe - 34 && xm > x0 + 8)
      out.push(`<text x="${xm.toFixed(1)}" y="${ty + 13}" text-anchor="middle" font-size="9" fill="#9AA3AE">${rangeKey === "3J" ? d.getUTCFullYear() : MONTHS[m]}</text>`);
  }
  out.push(`<text x="${xe}" y="${ty + 13}" text-anchor="end" font-size="9" font-weight="700" fill="#E6E9EE">heute</text>`);
  return `<svg viewBox="0 0 ${W} ${ty + 16}" role="img" aria-label="Marktphasen der letzten ${rangeKey.replace("M", " Monate").replace("3J", "3 Jahre")}">${out.join("")}</svg>`;
}

// Kachel als kleine Kurskurve (18.12.2026): Kurve und Fläche in der Phasenfarbe, Wetter-Symbol rechts
function phaseMiniSvg(mp, rangeKey, today, H = 92) {
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[2];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const rows = (mp.chart || []).filter((r) => r[0] >= from && isNum(r[1]));
  if (rows.length < MIN_ROWS) return phaseTimeline(mp, rangeKey, today);
  const W = 388, PL = 4, PR = mp.symbol ? 34 : 4, PT = 6, PB = 16, yb = H - PB;
  const vals = rows.flatMap((r) => r.slice(1, 4)).filter(isNum), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.06;
  const x = dateX(rows, PL, W - PR), y = (v) => PT + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (yb - PT);
  const segs = [];
  rows.forEach((r, i) => {
    const code = phaseAt(mp, r[0]) || segs.at(-1)?.code || mp.code;
    if (segs.at(-1)?.code === code) segs.at(-1).b = i;
    else segs.push({ code, a: Math.max(i - 1, 0), b: i });
  });
  const out = segs.map(({ code, a, b }) => {
    const c = MPHASE[code].color, pts = [];
    for (let i = a; i <= b; i++) pts.push(`${x(i).toFixed(1)},${y(rows[i][1]).toFixed(1)}`);
    return `<polygon points="${x(a).toFixed(1)},${yb} ${pts.join(" ")} ${x(b).toFixed(1)},${yb}" fill="${c}" fill-opacity="0.25"/>`
      + `<polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>`;
  });
  const cur = MPHASE[segs.at(-1).code].color;
  out.push(avgLines(rows, x, y), redMarks(segs, rows, x, y, 14, W - PR));
  out.push(crossMarks(mp.crosses, rows[0][0], (d) => [dayX(rows, x, d), y(avgAt(rows, d) ?? lo)], 6.5));
  out.push(avgLabels(rows, x, y, { l: PL + 2, r: W - PR - 2, t: 2, b: yb - 2 }, busySpots(out.join("")).concat(crossAt(mp.crosses, rows[0][0], (d) => [dayX(rows, x, d), y(avgAt(rows, d) ?? lo)]))));
  out.push(`<circle cx="${x(rows.length - 1)}" cy="${y(rows.at(-1)[1])}" r="3.5" fill="${cur}" stroke="var(--card)" stroke-width="1.2"/>`);
  if (mp.symbol && PHASE_ICON[mp.symbol]) out.push(`<svg x="${W - 26}" y="${(yb - 24) / 2}" width="24" height="24" viewBox="0 0 32 32" fill="${cur}" color="${cur}"><title>${PHASE_SYMBOL_NAME[mp.symbol]}</title>${PHASE_ICON[mp.symbol]}</svg>`);
  if (mp.symbol) out.push(["S&amp;P", "500"].map((t, i) => `<text class="idx" x="${W - 14}" y="${(yb + 24) / 2 + 14 + i * 13}" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text-2)">${t}</text>`).join(""));   // Indexname unter dem Wetter-Symbol
  const month = isMonth(rows);
  if (month) weekTicks(rows).forEach(([i, t]) => { const xm = x(i);
    out.push(`<line x1="${xm.toFixed(1)}" x2="${xm.toFixed(1)}" y1="${yb}" y2="${yb + 3}" stroke="#5A636E"/>`);
    if (xm < W - PR - 40 && xm > PL + 8) out.push(`<text x="${xm.toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="9.5" fill="#9AA3AE">${t}</text>`); });
  for (let i = 1; i < rows.length && !month; i++) {          // Monate: 6 M jeden, 1 J jeden zweiten, 3 J nur Januar
    const d = rows[i][0], m = Number(d.slice(5, 7)) - 1;
    if (d.slice(5, 7) === rows[i - 1][0].slice(5, 7)) continue;
    const show = rangeKey === "6M" ? true : rangeKey === "3J" ? m === 0 : rangeKey === "10J" ? m === 0 && Number(d.slice(0, 4)) % 2 === 0 : m % 2 === 0, xm = x(i);
    if (rangeKey === "10J" && m !== 0) continue;   // 10 J: nur Jahresstriche
    out.push(`<line x1="${xm.toFixed(1)}" x2="${xm.toFixed(1)}" y1="${yb}" y2="${yb + 3}" stroke="#5A636E"/>`);
    if (show && xm < W - PR - (rangeKey === "10J" ? 46 : 30) && xm > PL + 8)   // 10 J: Jahreszahl nie auf "heute"
      out.push(`<text x="${xm.toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="9.5" fill="#9AA3AE">${rangeKey === "3J" || rangeKey === "10J" ? d.slice(0, 4) : MONTHS[m]}</text>`);
  }
  out.push(`<text x="${W - PR}" y="${H - 3}" text-anchor="end" font-size="9.5" font-weight="700" fill="#E6E9EE">heute</text>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="S&P 500 nach Marktphase">${out.join("")}</svg>`;
}

function renderPhase(model) {
  const mp = model.mphase && phaseView(model.mphase), lvl = mp ? MPHASE[mp.code].level : "none", today = zurichToday();
  $("phaseCard").dataset.level = lvl;
  $("phaseBar").dataset.level = lvl;
  if (!mp?.history?.length) {
    for (const el of [$("phaseCard"), $("phaseBar")]) el.style.removeProperty("--lc");
    $("phaseBar").style.color = "";
    $("phaseBar").innerHTML = "<span>Keine Daten</span>";
    $("phaseRanges").innerHTML = ""; $("phaseLine").innerHTML = "";
    return;
  }
  const P = MPHASE[mp.code];   // Kopfzeile und Rahmen in der Phasenfarbe (Rücksetzer orange)
  for (const el of [$("phaseCard"), $("phaseBar")]) el.style.setProperty("--lc", P.color);
  $("phaseBar").style.color = P.ink;
  $("phaseBar").innerHTML = `<span>${MPHASE[mp.code].label}:</span><span class="pcard__since"></span>`
    + `<button type="button" class="pcard__rng" data-action="phase-cycle" aria-label="Zeitraum wechseln">${PHASE_RANGES.find((r) => r[0] === ui.phaseRange)?.[1] || "1 J"}</button>`;
  $("phaseRanges").innerHTML = "";   // Zeitraum-Knopf rechts im Kopf (18.12.2026)
  fitPhaseTitle(mp, today);
  $("phaseLine").innerHTML = phaseMiniSvg(mp, ui.phaseRange, today, phaseH);   // Kurve (18.12.2026); ohne Kursdaten Strich als Ersatz
}
// Titel: längste Fassung, die neben dem Zeitraum-Knopf Platz hat; die Schrift bleibt gleich gross (18.12.2026)
const phaseTitles = (n, iso) => {
  const t = n === 1 ? "Tag" : "Tage", d = longDate(iso), kurz = d.replace(/ 20(\d\d)$/, " $1");
  return [`${n} ${t} lang, seit ${d}`, `${n} ${t}, seit ${d}`, `${n} ${t}, seit ${kurz}`, `${n} ${t}, ${kurz}`, `${n} ${t}`];
};
function fitPhaseTitle(mp, today) {
  const bar = $("phaseBar"), el = bar.querySelector(".pcard__since");
  for (const t of phaseTitles(daysSince(mp.since, today), mp.since)) {
    el.textContent = t;
    if (bar.lastElementChild.getBoundingClientRect().right <= bar.getBoundingClientRect().right - 4.5) return;   // Knopf ganz sichtbar
  }
}

// Höhe der Kurve: Die Tab-Leiste endet genau am unteren Bildschirmrand (18.12.2026). 100svh = Bildschirm mit sichtbarer Adresszeile.
let phaseH = 92;

function fitPhaseHeight(model) {
  const svg = $("phaseLine").querySelector("svg");
  if (!svg || !model.mphase) return;
  const screen = screenHeight(), box = svg.getBoundingClientRect(), free = screen - ($("tablist").getBoundingClientRect().bottom + scrollY);
  const h = Math.round(Math.min(Math.max(box.height + free, 66), 300) * 388 / box.width);
  if (Math.abs(h - phaseH) < 2) return;
  phaseH = h;
  renderPhase(model);
}

// Phasen-Fenster (18.12.2026): Kurskurve S&P 500 in der Phasenfarbe, Fläche darunter 25 % Deckkraft, Hoch und Tief als Linien
const rangeButtons = () => `<div class="pranges">${PHASE_RANGES.map(([k, t]) =>
  `<button type="button" data-action="phase-range" data-range="${k}" aria-pressed="${k === ui.phaseRange}">${t}</button>`).join("")}</div>`;

function phaseChartSvg(mp, rangeKey, today, grow = 0) {
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[2];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const rows = (mp.chart || []).filter((r) => r[0] >= from && isNum(r[1]));
  if (rows.length < MIN_ROWS) return `<p class="muted">Kein Verlauf verfügbar.</p>`;
  const W = 360, PL = 4, PR = 48, PB = 22;
  const vals = rows.map((r) => r[1]), lines = [[mp.peak, "Hoch", "dotted"], [mp.low, "Tief", "dashed"]].filter(([v]) => isNum(v));
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals);
  const show = lines.filter(([v]) => v >= lo0 - (hi0 - lo0) * 0.25 && v <= hi0 + (hi0 - lo0) * 0.25);   // Tief nur, wenn es nicht zu weit weg liegt
  const all = vals.concat(rows.flatMap((r) => r.slice(2, 4)).filter(isNum), show.map((l) => l[0])), pad = (Math.max(...all) - Math.min(...all)) * 0.06;
  const lo = Math.min(...all) - pad, hi = Math.max(...all) + pad;
  const peak = show.find((l) => l[1] === "Hoch")?.[0], tight = isNum(peak) && (peak - rows.at(-1)[1]) / (hi - lo) * (141 + grow) < 26;
  const PT = tight ? 32 : 12, H = 163 + PT + grow, yb = H - PB;   // Kurs nahe am Hoch: oben Platz für Hoch samt Wert
  const x = dateX(rows, PL, W - PR), y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (yb - PT);
  // Abschnitte gleicher Phase; jeder Abschnitt beginnt am letzten Punkt des vorherigen, damit die Kurve durchgeht
  const segs = [];
  rows.forEach((r, i) => {
    const code = phaseAt(mp, r[0]) || segs.at(-1)?.code || mp.code;
    if (segs.at(-1)?.code === code) segs.at(-1).b = i;
    else segs.push({ code, a: Math.max(i - 1, 0), b: i });
  });
  const shapes = segs.map(({ code, a, b }) => {
    const c = MPHASE[code].color, pts = [];
    for (let i = a; i <= b; i++) pts.push(`${x(i).toFixed(1)},${y(rows[i][1]).toFixed(1)}`);
    return `<polygon points="${x(a).toFixed(1)},${yb} ${pts.join(" ")} ${x(b).toFixed(1)},${yb}" fill="${c}" fill-opacity="0.25"/>`
      + `<polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
  }).join("");
  const lastY = y(rows.at(-1)[1]);
  const hb = isNum(peak) ? Math.min(y(peak) + 9.5, lastY - 10) : null;   // Grundlinie des Hoch-Werts, immer über dem Kurswert
  const hl = show.map(([v, label, kind]) => `<line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="var(--muted)" stroke-width="1.1" stroke-dasharray="${STROKE[kind]}"/>`
    + (label === "Hoch" ? [["Hoch", hb - 11.5], [fmt(v, 0), hb]].map(([t, ty]) => `<text x="${W - PR + 26}" text-anchor="middle" y="${ty}" font-size="10.5" fill="var(--muted)">${t}</text>`).join("")
      : Math.abs(y(v) - lastY) < 12 ? "" : `<text x="${W - PR + 26}" text-anchor="middle" y="${y(v) + 4}" font-size="10.5" fill="var(--muted)">${label}</text>`)).join("");
  const long = span > 500, decade = span > 2000, MONTH = long ? { "01": "Jan" } : { "01": "Jan", "04": "Apr", "07": "Jul", "10": "Okt" };
  const tick = ([i, t]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${PT}" y2="${yb}" stroke="var(--line-soft)"/>
      <text x="${x(i)}" y="${H - 6}" font-size="10.5" fill="var(--muted)" text-anchor="${x(i) < 24 ? "start" : "middle"}">${t}</text>`;
  const ticks = isMonth(rows) ? weekTicks(rows).filter(([i]) => x(i) < W - PR - 14).map(tick).join("") : rows.map((r, i) => [i, r[0]]).filter(([i, d]) => i > 0 && d.slice(5, 7) !== rows[i - 1][0].slice(5, 7) && MONTH[d.slice(5, 7)] && (!decade || Number(d.slice(0, 4)) % 2 === 0))
    .map(([i, d]) => tick([i, decade ? d.slice(0, 4) : `${MONTH[d.slice(5, 7)]} ${d.slice(2, 4)}`])).join("");
  const cur = MPHASE[segs.at(-1).code].color;
  // Beschriftungen rechts mittig auf das Wetter-Symbol ausgerichtet (Mitte W - PR + 26, 18.12.2026)
  // Wetter-Symbol im rechten Rand: freie Stelle möglichst nahe der Mitte, nie auf Hoch, Tief oder Kurswert (18.12.2026)
  const sz = 28, taken = [lastY, ...show.map(([v]) => y(v)), ...(isNum(hb) ? [hb - 4, hb - 15] : [])], mid = (PT + yb) / 2;
  const spots = []; for (let c = PT + sz / 2; c <= yb - sz / 2; c++) spots.push(c);
  const gap = (c) => Math.min(...taken.map((t) => Math.abs(t - c)));
  const free = spots.filter((c) => gap(c) >= sz / 2 + 9).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  const icon = PHASE_ICON[mp.symbol] && isNum(free) ? `<svg class="wx" x="${W - PR + 12}" y="${free - sz / 2}" width="${sz}" height="${sz}" viewBox="0 0 32 32" fill="${cur}" color="${cur}"><title>${PHASE_SYMBOL_NAME[mp.symbol]}</title>${PHASE_ICON[mp.symbol]}</svg>` : "";
  const red = redMarks(segs, rows, x, y, 16, W - PR, mp.chart, show.map(([v]) => y(v)), [], 1, true), place = (d) => [dayX(rows, x, d), y(avgAt(rows, d) ?? lo)];
  const names = avgLabels(rows, x, y, { l: PL + 2, r: W - PR - 2, t: 2, b: yb - 2 }, busySpots(red, show.map(([v]) => y(v)), PL, W - PR).concat(crossAt(mp.crosses, rows[0][0], place)));
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="S&P 500 nach Marktphase">${ticks}${shapes}${avgLines(rows, x, y)}${hl}${icon}${red}${names}${crossMarks(mp.crosses, rows[0][0], place)}
    <circle cx="${x(rows.length - 1)}" cy="${lastY}" r="4.5" fill="${cur}" stroke="var(--card)" stroke-width="1.5"/>
    <text x="${W - PR + 26}" text-anchor="middle" y="${lastY + 4}" font-size="11" font-weight="700" fill="var(--text)">${fmt(rows.at(-1)[1], 0)}</text></svg>`;
}
// Was bisher folgte (S&P 500 1991–2026, ab Bestätigung gezählt; 18.12.2026)
const PHASE_FACTS = {
  aufwaerts: "Typisch rund 7 Monate. Nach 12 Monaten in 87 % der Fälle höher.",
  ruecksetzer: "26 von 40 endeten ohne neues Tief, 14 wurden zum Abwärtstrend. Typisch 3–4 Wochen. Nach 12 Monaten in 77 % der Fälle höher.",
  abwaerts: "Typisch 3 Wochen bis zur Erholung, kann sich wiederholen. Nach 12 Monaten nur in 48 % der Fälle höher.",
  erholung: "26 von 44 führten zu einem neuen Hoch, 12 zurück in einen Rücksetzer, 6 in einen Abwärtstrend. Nach 12 Monaten in 69 % der Fälle höher.",
};

// Welche Kurse die Phase wechseln würden
function phaseLevels(mp) {
  const leg = (mp.chart || []).filter((r) => r[0] >= mp.since).map((r) => r[1]), n = (v) => fmt(v, 0);
  const lo = leg.length ? Math.min(...leg) : null, hi = leg.length ? Math.max(...leg) : null;
  return {
    aufwaerts: isNum(mp.peak) ? [`Unter ${n(mp.peak * 0.92)} (−8 % vom Hoch) beginnt ein Rücksetzer.`] : [],
    ruecksetzer: [isNum(mp.low) ? `Unter ${n(mp.low)} (letztes Tief) beginnt ein Abwärtstrend.` : "", isNum(lo) ? `Über ${n(lo * 1.08)} (+8 % vom Tief bei ${n(lo)}) beginnt die Erholung.` : ""],
    abwaerts: isNum(lo) ? [`Über ${n(lo * 1.08)} (+8 % vom Tief bei ${n(lo)}) beginnt die Erholung.`] : [],
    erholung: [isNum(mp.peak) ? `Über ${n(mp.peak)} (letztes Hoch) beginnt ein Aufwärtstrend.` : "", isNum(hi) ? `Unter ${n(hi * 0.92)} (−8 % vom Hoch bei ${n(hi)}) beginnt wieder ein Rücksetzer.` : ""],
  }[mp.code].filter(Boolean);
}
function openPhaseChart(model) {
  const mp = model.mphase && phaseView(model.mphase), today = zurichToday();
  if (!mp) return;
  const P = MPHASE[mp.code], wetter = { sonne: "Sonne", wolke: "Wolke", gewitter: "Gewitter" }[mp.symbol];
  const sig = mp.signals?.length ? ` (${mp.signals.join(", ")})` : "";
  $("chartSheet").dataset.kind = "phase";
  showSheet((grow) => `<div class="sheet__box" role="dialog" aria-modal="true" aria-label="Marktphase S&P 500">
    <div class="sheet__head"><span>Marktphase S&P 500</span>${rangeButtons()}<button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${phaseChartSvg(mp, ui.phaseRange, today, grow)}
    <div class="legend">${["aufwaerts", "ruecksetzer", "abwaerts", "erholung"].map((k) => `<span style="--c:${MPHASE[k].color};--s:solid">${MPHASE[k].label}</span>`).join("")}
${[LINE50, LINE200].map(([t, col, st]) => `<span style="--c:${col};--s:${st}">${t}</span>`).join("")}${Object.values(CROSS).map(([t, col]) => `<span class="legend__x" style="--c:${col}">${t}</span>`).join("")}</div>
    <p><b style="color:${P.color}">${P.label}:</b> ${daysSince(mp.since, today)} Tage, seit ${longDate(mp.since)}${mp.confirmed !== mp.since ? ` (bestätigt ${longDate(mp.confirmed)})` : ""}${isNum(mp.fromPeakPct) ? ` · ${fmt(Math.abs(mp.fromPeakPct), 1)} % unter dem Hoch` : ""}${wetter ? ` · Wetter: ${wetter}${sig}` : ""}</p>
    ${phaseLevels(mp).length ? `<div class="block"><h3>Worauf achten</h3>${phaseLevels(mp).map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
    <div class="block"><h3>Ausblick für die nächsten 3 Monate</h3>${oddsBar(mp.code)}</div>
    <div class="block"><h3>Was bisher folgte (seit 1991)</h3><p>${esc(PHASE_FACTS[mp.code])}</p></div>
  </div>`);
}
