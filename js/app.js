// Marktseite, Smileys, Charts, Tabs, Ereignisse und Start. Wird zuletzt geladen.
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

function renderHeader(model) {
  const c = model.clock;
  const hasData = Boolean(model.raw.updated);
  $("liveBadge").dataset.state = !hasData ? "offline" : c.open ? "live" : "closed";
  $("liveBadge").textContent = !hasData ? "OFFLINE" : c.open ? "US LIVE" : "US zu";
  $("liveBadge").title = c.open ? "US-Börse offen (9:30–16:00 New York)" : "US-Börse geschlossen (9:30–16:00 New York)";
  $("liveInfo").textContent = c.label;
  Object.assign($("liveInfo").dataset, { busy: "false", error: "false" });
  $("liveInfo").dataset.stale = c.stale;
  $("liveInfo").title = c.stale ? "Datenstand · veraltet" : "Datenstand";
  $("build").textContent = `Build ${APP_VERSION}`;
}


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

// Zwei Hauptseiten (27.12.2026): ETF (Start) und Markt, Wischen wechselt hin und her. Ein Smiley auf der Marktseite öffnet
// seine Seite, dort blättert Wischen durch die sechs Smileys, ✕ und die Zurück-Taste führen zum Markt zurück.
const PAGES = { etf: "etfSheet", markt: "front", ind: "indSheet" };
let curPage = "etf", marketScroll = 0, leaveDir = "back";
// Umblättern über das ganze sichtbare Bild (27.12.2026): Kopien liegen auf einer eigenen Bühne, darunter ist sofort die neue Seite.
// dir "on": die alte Seite dreht weg. dir "back": die neue Seite dreht sich über die alte herein.
function pageCopy(cls) {
  const box = document.createElement("div"), app = $("book").parentElement, copy = app.cloneNode(true), typed = app.querySelectorAll("input");
  copy.querySelectorAll("input").forEach((el, i) => { el.value = typed[i].value; });   // Kopien verlieren sonst Eingetipptes
  copy.style.marginTop = `${-scrollY}px`;
  box.className = cls; box.append(copy);
  return box;
}
function turnPage(dir, change) {
  const book = $("book"), stage = document.createElement("div"), old = pageCopy(dir === "on" ? "leaf" : "under");
  change();
  stage.className = "turn"; stage.dataset.dir = dir; stage.inert = true; stage.setAttribute("aria-hidden", "true");
  stage.append(old);
  if (dir === "back") stage.append(pageCopy("leaf"));
  book.dataset.turn = dir;
  document.body.append(stage);
  const done = () => { if (!stage.isConnected) return; stage.remove(); delete book.dataset.turn; };
  stage.addEventListener("animationend", (e) => { if (e.target.className === "leaf") done(); });
  setTimeout(done, 900);   // Sicherheit, falls das Handy keine Animation meldet
}
function showPage(next, dir) {
  if ($("book").dataset.turn || next === curPage) return false;
  const home = curPage === "ind" && next === "markt";
  if (next === "ind") marketScroll = scrollY;
  turnPage(dir, () => {
    $(PAGES[curPage]).hidden = true; $(PAGES[next]).hidden = false;
    curPage = next;
    $("tabPanel").style.minHeight = "";
    $("below").hidden = next === "ind";
    if (model) renderAll(model);
    scrollTo(0, home ? marketScroll : 0);
  });
  return true;
}
const pushPage = (page) => { try { history.pushState({ page }, ""); } catch { /* Vorschau ohne Verlauf */ } };
// Eine Ebene zurück: Smiley → Markt, Markt → ETF
function goBack() { showPage(curPage === "ind" ? "markt" : "etf", leaveDir); leaveDir = "back"; }
function leavePage(dir) {
  if ($("book").dataset.turn) return;
  leaveDir = dir;
  if (history.state?.page) history.back(); else goBack();
}
function swipePage(step, model) {
  if ($("book").dataset.turn) return;
  const dir = step > 0 ? "on" : "back";
  if (curPage === "etf") { if (showPage("markt", dir)) pushPage("markt"); return; }
  if (curPage === "markt") { leavePage(dir); return; }
  const keys = Object.keys(SHEET), next = keys[(keys.indexOf($("indSheet").dataset.key) + step + keys.length) % keys.length];
  turnPage(dir, () => { openSheet(model, next); scrollTo(0, 0); });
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

// Marktphase (17.12.2026): Kopfzeile mit Phase und Dauer, Zeitleiste 6 M / 12 M / 3 J (Antippen wechselt), Symbol im aktuellen Block
const PHASE_RANGES = [["6M", "6 M", 182], ["12M", "1 J", 365], ["3J", "3 J", 1095], ["10J", "10 J", 3653]];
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
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[1];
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
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[1];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const rows = (mp.chart || []).filter((r) => r[0] >= from && isNum(r[1]));
  if (rows.length < 20) return phaseTimeline(mp, rangeKey, today);
  const W = 388, PL = 4, PR = mp.symbol ? 34 : 4, PT = 6, PB = 16, yb = H - PB;
  const vals = rows.map((r) => r[1]), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.06;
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
  out.push(redMarks(segs, rows, x, y, 14, W - PR));
  out.push(`<circle cx="${x(rows.length - 1)}" cy="${y(rows.at(-1)[1])}" r="3.5" fill="${cur}" stroke="var(--card)" stroke-width="1.2"/>`);
  if (mp.symbol && PHASE_ICON[mp.symbol]) out.push(`<svg x="${W - 26}" y="${(yb - 24) / 2}" width="24" height="24" viewBox="0 0 32 32" fill="${cur}" color="${cur}"><title>${PHASE_SYMBOL_NAME[mp.symbol]}</title>${PHASE_ICON[mp.symbol]}</svg>`);
  if (mp.symbol) out.push(["S&amp;P", "500"].map((t, i) => `<text class="idx" x="${W - 14}" y="${(yb + 24) / 2 + 14 + i * 13}" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text-2)">${t}</text>`).join(""));   // Indexname unter dem Wetter-Symbol
  for (let i = 1; i < rows.length; i++) {          // Monate: 6 M jeden, 1 J jeden zweiten, 3 J nur Januar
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
function screenHeight() {   // sichtbare Höhe bei eingeblendeter Adresszeile
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;width:0;height:100svh";
  document.body.append(probe);
  const h = probe.offsetHeight || innerHeight;
  probe.remove();
  return h;
}
function fitPhaseHeight(model) {
  const svg = $("phaseLine").querySelector("svg");
  if (!svg || !model.mphase) return;
  const screen = screenHeight(), box = svg.getBoundingClientRect(), free = screen - ($("tablist").getBoundingClientRect().bottom + scrollY);
  const h = Math.round(Math.min(Math.max(box.height + free, 66), 300) * 388 / box.width);
  if (Math.abs(h - phaseH) < 2) return;
  phaseH = h;
  renderPhase(model);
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
    return { title: "S&P 500 · 1 Jahr", rows: a.chart, avg: "200-Tage-Linie", digits: 0,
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
function chartSvg(c) {
  const rows = (c.rows || []).filter((r) => isNum(r[1]));
  if (rows.length < 20) return `<p class="muted">Kein Verlauf verfügbar.</p>`;
  const W = 360, H = 200, PL = 4, PR = 48, PT = 14, PB = 22;      // Ränder: rechts Platz für die Beschriftung
  const lines = (c.lines || []).filter((l) => isNum(l[0]));
  const vals = rows.flatMap((r) => [r[1], r[2]]).concat(lines.map((l) => l[0])).filter(isNum);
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
  const ticks = rows.map((r, i) => [i, r[0]]).filter(([i, d]) => i > 0 && d.slice(5, 7) !== rows[i - 1][0].slice(5, 7) && MONTH[d.slice(5, 7)]
      && (!decade || Number(d.slice(0, 4)) % 2 === 0) && x(i) < W - PR - 14)
    .map(([i, d]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${PT}" y2="${H - PB}" stroke="var(--line-soft)"/>
      <text x="${x(i)}" y="${H - 6}" font-size="10.5" fill="var(--muted)" text-anchor="${x(i) < 24 ? "start" : "middle"}">${decade ? d.slice(0, 4) : `${MONTH[d.slice(5, 7)]} ${d.slice(2, 4)}`}</text>`).join("");
  const last = rows.at(-1);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">
    ${zones}${ticks}${hlines}
    ${c.avg ? `<polyline points="${path(2)}" fill="none" stroke="var(--blue)" stroke-width="${c.avgBold ? 2.4 : 1.4}" stroke-dasharray="${STROKE.dashed}"/>` : ""}
    <polyline points="${path(1)}" fill="none" stroke="var(--text)" stroke-width="1.6" stroke-linejoin="round"/>${crashMarks(c.phase, rows, x, y, W - PR, lines.map((l) => y(l[0])))}
    <circle cx="${x(rows.length - 1)}" cy="${y(last[1])}" r="4.5" fill="${COLOR[c.level] || COLOR.none}" stroke="var(--card)" stroke-width="1.5"/>
    <text x="${W - PR + 9}" y="${y(last[1]) + 4}" font-size="11" font-weight="700" fill="var(--text)">${fmt(last[1], c.digits ?? 1)}</text>
  </svg>`;
}

// Phasen-Fenster (18.12.2026): Kurskurve S&P 500 in der Phasenfarbe, Fläche darunter 25 % Deckkraft, Hoch und Tief als Linien
const rangeButtons = () => `<div class="pranges">${PHASE_RANGES.map(([k, t]) =>
  `<button type="button" data-action="phase-range" data-range="${k}" aria-pressed="${k === ui.phaseRange}">${t}</button>`).join("")}</div>`;
// Stichwort zum Abwärtstrend im Chart-Fenster (22.12.2026): Tiefpunkt im Datumsbereich [von, bis]. Nur belegte Ereignisse, nichts raten.
// Neue Abwärtstrends bleiben ohne Stichwort, bis es hier nachgetragen wird.
const CRASH_EVENTS = [
  ["2018-10-01", "2018-12-31", "Zinsangst & Handelskrieg", "Zinsangst"],   // Fed erhöht Zinsen, Handelsstreit USA–China
  ["2020-02-20", "2020-04-30", "Corona-Crash", "Corona"],
  ["2022-01-01", "2022-12-31", "Inflation & Zinswende", "Inflation"],      // Fed erhöht die Zinsen so schnell wie seit 1980 nicht mehr
  ["2025-04-02", "2025-04-30", "US-Zollschock", "Zollschock"],   // 2.4.2025 Zölle auf fast alle Handelspartner, 9.4. Pause für 90 Tage
];
const crashEvent = (date) => CRASH_EVENTS.find(([a, b]) => date >= a && date <= b)?.[2] || "";
// Jeder Abwärtstrend bekommt ein rotes Warndreieck mit Linie zum Tiefpunkt, im Fenster dazu den Rückgang vom Hoch (18.12.2026).
// Zu nahe beieinander: ein Dreieck für den tiefsten Punkt. Prozentzahl nur, wo sie nichts überdeckt.
function redMarks(segs, rows, x, y, sz, right, chart, avoid = [], block = [], k = 1) {   // block: belegte Flächen, z. B. das Fähnchen «Einstieg». k: Schriftgrösse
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
    boxes.push(best);
    const cx = (best.l + best.r) / 2, halo = 'stroke="var(--card)" stroke-linejoin="round" paint-order="stroke"';
    // Abstand zum Dreieck: feine gestrichelte Hilfslinie, damit klar ist, wozu der Text gehört
    const near = best.b >= m.t - 6 && best.t <= m.b + 6 || best.b >= m.t - 8 && best.b <= m.t && best.l < m.r && best.r > m.l;
    const ty = best.b < m.t ? best.b + 1 : best.t > m.b ? best.t - 1 : (best.t + best.b) / 2, tx = Math.min(Math.max(m.x, best.l + 4), best.r - 4);
    const lead = near ? "" : `<line x1="${tx}" y1="${ty}" x2="${m.x}" y2="${best.b < m.t ? m.t + 2 : m.b}" stroke="${red}" stroke-width="1" stroke-dasharray="2 2" opacity="0.8"/>`;
    m.text = lead + `<text x="${cx}" y="${best.t + 11 * k}" text-anchor="middle" font-size="${10.5 * k}" font-weight="700" fill="var(--red-text)" stroke-width="5" ${halo}>${L.pct}</text>`
      + best.lay.ls.map((t, i) => `<text x="${cx}" y="${best.t + (23 + i * 12) * k}" text-anchor="middle" font-size="${10 * k}" font-weight="600" fill="var(--red-text)" stroke-width="4" ${halo}>${esc(t)}</text>`).join("");
  }
  return marks.map((m) => {
    const text = m.text || "";
    return `<g class="rm"><!-- 22.12.2026: keine senkrechte Linie zum Tiefpunkt mehr (störte die Kurve) -->
      <path transform="translate(${m.l} ${m.t}) scale(${sz / 16})" d="M8 1.2 15.2 14.4H.8z" fill="${red}" stroke="${red}" stroke-width="1.4" stroke-linejoin="round"/>
      <path transform="translate(${m.l} ${m.t}) scale(${sz / 16})" d="M8 5.6v4.2M8 12.2v.1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>${text}</g>`;
  }).join("");
}
function phaseChartSvg(mp, rangeKey, today) {
  const [, , span] = PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[1];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const rows = (mp.chart || []).filter((r) => r[0] >= from && isNum(r[1]));
  if (rows.length < 20) return `<p class="muted">Kein Verlauf verfügbar.</p>`;
  const W = 360, PL = 4, PR = 48, PB = 22;
  const vals = rows.map((r) => r[1]), lines = [[mp.peak, "Hoch", "dotted"], [mp.low, "Tief", "dashed"]].filter(([v]) => isNum(v));
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals);
  const show = lines.filter(([v]) => v >= lo0 - (hi0 - lo0) * 0.25 && v <= hi0 + (hi0 - lo0) * 0.25);   // Tief nur, wenn es nicht zu weit weg liegt
  const all = vals.concat(show.map((l) => l[0])), pad = (Math.max(...all) - Math.min(...all)) * 0.06;
  const lo = Math.min(...all) - pad, hi = Math.max(...all) + pad;
  const peak = show.find((l) => l[1] === "Hoch")?.[0], tight = isNum(peak) && (peak - rows.at(-1)[1]) / (hi - lo) * 141 < 26;
  const PT = tight ? 32 : 12, H = 163 + PT, yb = H - PB;   // Kurs nahe am Hoch: oben Platz für Hoch samt Wert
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
  const ticks = rows.map((r, i) => [i, r[0]]).filter(([i, d]) => i > 0 && d.slice(5, 7) !== rows[i - 1][0].slice(5, 7) && MONTH[d.slice(5, 7)] && (!decade || Number(d.slice(0, 4)) % 2 === 0))
    .map(([i, d]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${PT}" y2="${yb}" stroke="var(--line-soft)"/>
      <text x="${x(i)}" y="${H - 6}" font-size="10.5" fill="var(--muted)" text-anchor="${x(i) < 24 ? "start" : "middle"}">${decade ? d.slice(0, 4) : `${MONTH[d.slice(5, 7)]} ${d.slice(2, 4)}`}</text>`).join("");
  const cur = MPHASE[segs.at(-1).code].color;
  // Beschriftungen rechts mittig auf das Wetter-Symbol ausgerichtet (Mitte W - PR + 26, 18.12.2026)
  // Wetter-Symbol im rechten Rand: freie Stelle möglichst nahe der Mitte, nie auf Hoch, Tief oder Kurswert (18.12.2026)
  const sz = 28, taken = [lastY, ...show.map(([v]) => y(v)), ...(isNum(hb) ? [hb - 4, hb - 15] : [])], mid = (PT + yb) / 2;
  const spots = []; for (let c = PT + sz / 2; c <= yb - sz / 2; c++) spots.push(c);
  const gap = (c) => Math.min(...taken.map((t) => Math.abs(t - c)));
  const free = spots.filter((c) => gap(c) >= sz / 2 + 9).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  const icon = PHASE_ICON[mp.symbol] && isNum(free) ? `<svg class="wx" x="${W - PR + 12}" y="${free - sz / 2}" width="${sz}" height="${sz}" viewBox="0 0 32 32" fill="${cur}" color="${cur}"><title>${PHASE_SYMBOL_NAME[mp.symbol]}</title>${PHASE_ICON[mp.symbol]}</svg>` : "";
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="S&P 500 nach Marktphase">${ticks}${shapes}${hl}${icon}${redMarks(segs, rows, x, y, 16, W - PR, mp.chart, show.map(([v]) => y(v)))}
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
// Kurs 3 Monate später (63 Börsentage), S&P 500 1991–2026: steigt > +5 %, seitwärts ±5 %, fällt < −5 % (18.12.2026)
const PHASE_ODDS = { aufwaerts: [33, 58, 8], ruecksetzer: [44, 40, 16], abwaerts: [36, 32, 32], erholung: [40, 38, 22] };
function oddsBar(code, odds) {
  const o = odds || PHASE_ODDS[code], parts = [["steigt", "var(--green)", "#fff"], ["seitwärts", "var(--neutral)", "#fff"], ["fällt", "var(--red)", "#fff"]];
  return `<div class="odds">${o.map((v, i) => `<span style="flex:${v};background:${parts[i][1]};color:${parts[i][2]}">${v} %</span>`).join("")}</div>
    <div class="odds__legend">${o.map((v, i) => `<span>${parts[i][0]}${odds ? "<br>" + ["über +5", "±5", "unter −5"][i] + "\u00a0%" : i === 0 ? " (über +5 %)" : i === 1 ? " (±5 %)" : " (unter −5 %)"}</span>`).join("")}</div>`;
}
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
  const sheet = $("chartSheet");
  sheet.dataset.kind = "phase";
  sheet.innerHTML = `<div class="sheet__box" role="dialog" aria-modal="true" aria-label="Marktphase S&P 500">
    <div class="sheet__head"><span>Marktphase S&P 500</span>${rangeButtons()}<button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${phaseChartSvg(mp, ui.phaseRange, today)}
    <div class="legend">${["aufwaerts", "ruecksetzer", "abwaerts", "erholung"].map((k) => `<span style="--c:${MPHASE[k].color};--s:solid">${MPHASE[k].label}</span>`).join("")}
</div>
    <p><b style="color:${P.color}">${P.label}:</b> ${daysSince(mp.since, today)} Tage, seit ${longDate(mp.since)}${mp.confirmed !== mp.since ? ` (bestätigt ${longDate(mp.confirmed)})` : ""}${isNum(mp.fromPeakPct) ? ` · ${fmt(Math.abs(mp.fromPeakPct), 1)} % unter dem Hoch` : ""}${wetter ? ` · Wetter: ${wetter}${sig}` : ""}</p>
    ${phaseLevels(mp).length ? `<div class="block"><h3>Worauf achten</h3>${phaseLevels(mp).map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
    <div class="block"><h3>Ausblick für die nächsten 3 Monate</h3>${oddsBar(mp.code)}</div>
    <div class="block"><h3>Was bisher folgte (seit 1991)</h3><p>${esc(PHASE_FACTS[mp.code])}</p></div>
  </div>`;
  sheet.hidden = false;
  document.body.style.overflow = "hidden";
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
  const span = (PHASE_RANGES.find((r) => r[0] === rangeKey) || PHASE_RANGES[1])[2];
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - span * 864e5).toISOString().slice(0, 10);
  const out = all.filter((r) => r[0] >= from);
  return { rows: out, short: out.length && out[0][0] > addDays(from, 45) ? out[0][0].slice(0, 4) : null, loading: !longCharts && span > 365 };
}
const chartRangeButtons = () => `<div class="pranges">${PHASE_RANGES.map(([k, t]) =>
  `<button type="button" data-action="chart-range" data-range="${k}" aria-pressed="${k === ui.chartRange}">${t}</button>`).join("")}</div>`;
function openChart(model, kind) {
  const c = CHARTS[kind]?.(model.raw);
  if (!c) return;
  if (!longCharts) loadLongCharts()?.then(() => { if (!$("chartSheet").hidden && $("chartSheet").dataset.kind === kind) openChart(model, kind); });
  const rr = rangeRows(c.rows, kind, ui.chartRange, zurichToday());
  c.rows = rr.rows;
  c.title = c.title.replace(/ · \d+ (Jahre|Jahr)/, "") + (rr.short ? ` · ab ${rr.short}` : "");
  $("chartSheet").dataset.kind = kind;
  const legend = [["Verlauf", "var(--text)", "solid"]]
    .concat(c.avg ? [[c.avg, "var(--blue)", "dashed"]] : [])
    .concat((c.lines || []).filter((l) => l[3] === "Hoch").map(() => ["Hoch", "var(--red)", "dotted"]))
    .concat(c.legend || []);
  const sheet = $("chartSheet");
  sheet.innerHTML = `<div class="sheet__box" role="dialog" aria-modal="true" aria-label="${esc(c.title)}">
    <div class="sheet__head"><span>${esc(c.title)}</span><button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${chartRangeButtons()}
    ${rr.loading && c.rows.length < 20 ? `<p class="loading">Lade Verlauf…</p>` : chartSvg(c)}
    <div class="legend">${legend.map(([t, col, s]) => `<span style="--c:${col};--s:${s}">${esc(t)}</span>`).join("")}</div>
    <p>${esc(c.text)}</p>
  </div>`;
  sheet.hidden = false;
  document.body.style.overflow = "hidden";        // Seite dahinter scrollt nicht mit
}
function closeChart() {
  $("chartSheet").hidden = true;
  document.body.style.overflow = "";
}

/* ── Tabs ───────────────────────────────────────────────────── */

function renderTabs() {
  $("tablist").innerHTML = TABS.map((t) =>
    `<button type="button" class="tab" role="tab" data-tab="${t.id}" aria-selected="${t.id === ui.tab}">${t.label}</button>`).join("");
}

// Wischen in der Tab-Kachel: ein Tab weiter oder zurück, nach dem letzten kommt wieder der erste (27.12.2026)
function swipeTab(step, model) {
  const i = TABS.findIndex((t) => t.id === ui.tab), card = $("tabsCard"), panel = $("tabPanel"), top = Math.max(0, card.getBoundingClientRect().top);
  ui.tab = TABS[(i + step + TABS.length) % TABS.length].id;
  ui.group = ui.focus = null;
  panel.style.minHeight = "";
  renderTabs();
  renderPanel(model);
  // Kachel bleibt unter dem Daumen: kurze Tabs bekommen unten so viel Luft, dass nichts verrutscht
  const want = card.getBoundingClientRect().top + scrollY - top, lack = want - (document.documentElement.scrollHeight - innerHeight);
  if (lack > 0) panel.style.minHeight = `${Math.ceil(panel.offsetHeight + lack)}px`;
  scrollTo(0, want);
}

// Hinweis über dem Gemini-Text. Keine Standardtexte: ohne Gemini-Antwort gibt es kein Fazit.
const analysisNote = () => ui.analysisState === "nodata"
  ? `<p class="error-text">Noch keine Marktdaten. Starte auf GitHub unter Actions den Workflow „Marktdaten aktualisieren“.</p>`
  : ui.analysisState === "loading"
  ? `<p class="loading">Gemini vergleicht Zahlen und News… ${jobTimer(ui.analysisJob)}</p><p class="muted fs12">Abbrechen mit der Stop-Taste oben</p>`
  : ui.analysisState === "error"
  ? `<p class="error-text">${esc(ui.analysisError)}</p>`
  : ui.analysis ? ""
  : ui.aiMode === "off"
  ? `<p class="muted">KI-Analyse ist gestoppt. Aktivieren über die Tasten Play oder Wiederholen in der Kopfzeile.</p>`
  : `<p class="muted">Noch keine Analyse.</p>`;

// [7] im Text wird ein Link zur Schlagzeile
const newsHref = (s) => esc(/^https:\/\//.test(s.link) ? s.link : "#");
const withRefs = (text, sources) => esc(text).replace(/\s*\[(\d+)\]/g, (_, n) => {
  const s = sources.find((x) => x.n === Number(n));
  return s ? `&nbsp;<a class="ref" href="${newsHref(s)}" target="_blank" rel="noopener" title="${esc(s.title)}" aria-label="Quelle ${n}: ${esc(s.title)}">[${n}]</a>` : "";
});
const sourceList = (sources) => sources.map((s) => `<p class="src">${s.n ? `[${s.n}] ` : ""}<a href="${newsHref(s)}" target="_blank" rel="noopener">${esc(s.title)}</a> <span class="muted">${esc(s.source)}</span></p>`).join("");


// Meldungen der Datenprüfung (fehlend, veraltet, auffälliger Sprung)
const dataWarnings = (model) => model.raw.errors?.length
  ? `<p class="error-text fs12">Datenprüfung: ${esc(model.raw.errors.map((e) => e.split(":")[0]).join(", "))}</p>` : "";

// Fazit in Abschnitten: Titel fett, Text auf neuer Zeile. Altes Fazit (ein Block) bleibt lesbar
const fazitText = (t, sources) => Array.isArray(t)
  ? t.map((part, i) => `<p class="sec"><b>${SECTIONS[i]}</b><br>${withRefs(part, sources)}</p>`).join("")
  : `<p>${withRefs(t, sources)}</p>`;

// Offene Klappen merken, damit sie beim automatischen Neuladen (alle 5 Min.) offen bleiben
const openKeeps = new Set();
const keepOpen = (id) => openKeeps.has(id) ? " open" : "";

const PANELS = {
  // Lage = Sprachstufe, Lagebild (Regeln), Gemini "Was auffällt" und "Worauf achten", Abgleich Cockpit und News
  lage(model) {
    const d = model.diag, x = ui.analysis;
    const parts = x && Array.isArray(x.texts[ui.style]) ? x.texts[ui.style] : null;
    // Abgleich News und Cockpit: ✓ deckt sich (grün), ~ teilweise (gelb), ✗ widerspricht (rot) – bewusst keine Ampelpunkte
    const mark = (r) => `<span class="mark" data-r="${r}" aria-hidden="true">${{ match: "✓", partly: "~", news: "✗", numbers: "✗" }[r] || "–"}</span>`;
    // Titel älterer gespeicherter Analysen in die neue Sprache übersetzen
    const OLD_TITLE = { "Zahlen sind schlimmer als die News": "Widerspruch: Zahlen schlimmer als die News", "News sind schlimmer als die Zahlen": "Widerspruch: News schlimmer als die Zahlen",
      "Zahlen und News passen teilweise": "News und Cockpit decken sich teilweise", "Zahlen und News passen zusammen: angespannt": "News und Cockpit decken sich: angespannt",
      "Zahlen und News passen zusammen: ruhig": "News und Cockpit decken sich: ruhig" };
    const title = x ? OLD_TITLE[x.title] || x.title : "";
    const sumKind = /^Widerspruch/.test(title) ? "news" : /teilweise/.test(title) ? "partly" : /decken sich/.test(title) ? "match" : "none";
    // Bei "deckt sich" die Richtung nennen: beide angespannt oder beide ruhig
    const both = (t) => t.result !== "match" ? "" : t.tone === "SCHLECHT" ? ", beide angespannt" : ", beide ruhig";
    const tone = { GUT: "gut", NEUTRAL: "neutral", SCHLECHT: "schlecht", KEINE: "keine Schlagzeile" };
    return `
      <div class="seg" role="group" aria-label="Sprachniveau">${STYLE_LEVELS.map((st, i) =>
        `<button type="button" data-style="${i}" aria-pressed="${i === ui.style}">${st.label}</button>`).join("")}</div>
      ${x ? `<p class="muted fs12">Stand ${shortDate(new Date(ui.analysisAt))} ${hhmm(new Date(ui.analysisAt))}</p>
        <details class="lage" data-keep="news"${keepOpen("news")}><summary>${mark(sumKind)}<span>${esc(title)}</span><span></span></summary>
          ${x.topics.map((t) => `<div class="news-row">${mark(t.result)}<span><b>${esc(t.name)}:</b> ${COMPARE_TEXT[t.result]}${both(t)}</span><span>News: ${tone[t.tone]}. Cockpit: ${esc(t.text)}.</span></div>`).join("")}
          ${x.tip ? `<p class="tip">${esc(x.tip)}.</p>` : ""}
          ${sourceList(x.sources)}
        </details>` : ""}
      ${analysisNote()}
      <div data-focus-id="lage">
        <div class="verdict" data-level="${d.level}">${esc(d.title)}</div>
        ${lageItems(model, ui.style).map((it) => `<p class="sec"><b>${esc(it.head)}</b><br>${esc(it.text).replace(/\n/g, "<br>")}</p>`).join("")}
      </div>${dataWarnings(model)}
      ${x ? `${parts ? parts.slice(-SHOWN).map((t, i) => `<p class="sec"><b>${SECTIONS.slice(-SHOWN)[i]}</b><br>${withRefs(t, x.sources)}</p>`).join("") : fazitText(x.texts[ui.style], x.sources)}
` : ""}`;
  },

  frage() {
    return `<h3>Frage an Gemini</h3>
      <form class="ask" data-action="ask">
        <input type="text" name="q" placeholder="z. B. Was bedeutet ein MOVE über 110?" aria-label="Frage an Gemini" value="${esc(ui.draft)}" ${ui.askJob ? "readonly" : ""}>
        ${ui.askJob ? `<button type="button" data-action="ask-cancel">Abbrechen</button>` : `<button type="submit">Fragen</button>`}
      </form>
      ${ui.askJob ? `<p class="loading">Gemini antwortet… ${jobTimer(ui.askJob)}</p><p class="muted fs12">Automatischer Abbruch nach 1:35</p>` : ui.answer?.error ? `<p class="error-text">${esc(ui.answer.error)}</p>`
        : ui.answer ? `<p><b>${esc(ui.answer.question)}</b></p><p>${withRefs(ui.answer.text, ui.answer.sources)}</p><p class="muted fs12">${ui.answer.general ? "Allgemeines KI-Wissen, nicht geprüft" : "Zahlen mit dem Cockpit abgeglichen, Deutung von Gemini"} · ${ui.answer.took}</p>${sourceList(ui.answer.sources)}` : ""}`;
  },

  action(model) {
    const p = currentPlan(model), ctx = p.ctx;
    const d = (iso) => dayDate(new Date(`${iso}T12:00:00Z`));
    return `${TEST_MODE ? `<p class="error-text">Testansicht, nichts wird gespeichert</p>` : ""}
      <div class="buy__next"><span>${p.due ? `<b>Kauftag ${d(buyDay(p.dueMonth))}</b>` : `Nächster Kauf: ${d(p.next)}`}</span><b>${p.due ? "offen" : p.inDays === 1 ? "in 1 Tag" : `in ${p.inDays} Tagen`}</b></div>
      <div class="buy__bar" data-kind="${p.kind}" data-now="${p.pulse}"><b>${p.title}</b><span>${p.amount}</span></div>
      <p>${esc(actionReason(p, ctx))}</p>
      <div class="kv">${dot({ solide: "green", angespannt: "yellow", Krise: "red" }[ctx.basis] || "none")}<span>Fundament</span><span>${ctx.basis || "keine Daten"}</span></div>
      <div class="kv">${dot({ ruhig: "green", nervös: "yellow", Panik: "red", überhitzt: "yellow", "dünn getragen": "yellow" }[ctx.mood] || "none")}<span>Stimmung</span><span>${ctx.mood || "keine Daten"}</span></div>
      <details class="lage" data-keep="boll"${keepOpen("boll")}><summary>${dot({ günstig: "green", teuer: "yellow" }[ctx.price] || "none")}<span>Kurs (Bollinger)</span><span>${ctx.price || "keine Daten"}${ctx.turn ? ", zurück im Band" : ""}</span></summary>
        ${bollDetail(model)}
      </details>
      ${buyButtonRow(p)}
      ${pushRow()}`;
  },

  ind(model) {
    if (ui.group != null) return renderGroupDetail(model, ui.group);
    return `<div>${[...model.groups, { id: "bottom", name: "S&P 500 Bottom Finder", level: model.mphase ? MPHASE[model.mphase.code].level : "none" }].map((g) =>
      `<button type="button" class="row-btn" data-group="${g.id}"${g.alert ? ' data-alert="true"' : ""}>${dot(g.level)}<span>${esc(g.name)}</span>${icon("right", 14, "#6B7480")}</button>`).join("")}</div>${dataWarnings(model)}`;
  },


};

// Push ein/aus (27.12.2026). Der Schalter schreibt «ein» oder «aus» in den Kanal «<Name>-schalter» bei ntfy, der nächste Datenlauf
// liest ihn (scripts/notify.py) und merkt sich die Stellung in data/notify.json. Der Kanalname steht nur in diesem Browser.
const PUSH_KEY = "pushTopic";
const push = { muted: null, busy: false, ask: false, note: "" };   // ask: "schalten" (danach umstellen) oder "ändern" (nur speichern)
const pushTopic = (s) => { const t = String(s || "").trim().replace(/\/+$/, "").split("/").pop(); return /^[-_A-Za-z0-9]{1,55}$/.test(t) ? t : ""; };
const loadPush = () => fetchJSON(`data/notify.json?t=${Date.now()}`).then((s) => { push.muted = Boolean(s?.muted); });
function pushRow() {
  if (push.muted === null && !push.load) push.load = loadPush().catch(() => {}).then(() => { if (ui.tab === "action" && model) renderPanel(model); });
  const on = push.muted === false, topic = pushTopic(store.get(PUSH_KEY));
  return `<div class="push"><span>Push-Meldungen</span><button type="button" class="push__sw" role="switch" aria-checked="${on}" aria-label="Push-Meldungen" data-action="push"${push.busy || push.muted === null ? " disabled" : ""}><i></i><b>${push.busy ? "…" : push.muted === null ? "–" : on ? "Ein" : "Aus"}</b></button></div>
    ${topic && !push.ask && !push.busy ? `<div class="push__key"><span>Kanal ${topic.length > 6 ? `…${esc(topic.slice(-3))}` : "gespeichert"}</span><button type="button" class="linkbtn" data-action="push-edit">Ändern</button><button type="button" class="linkbtn" data-action="push-delete">Löschen</button></div>` : ""}
    ${push.ask ? `<form class="push__ask" data-push-form><label>${push.ask === "ändern" ? "Neuer Name deines Kanals in der ntfy-App" : "Name deines Kanals in der ntfy-App (nur einmal nötig)"}<input name="topic" autocomplete="off" autocapitalize="none" spellcheck="false" required></label><button type="submit" class="buy__btn">Speichern</button><button type="button" class="linkbtn" data-action="push-cancel">Abbrechen</button></form>` : ""}
    ${push.note ? `<p class="muted fs13" role="status">${esc(push.note)}</p>` : ""}`;
}
// Gespeicherten Kanal ändern oder löschen: betrifft nur diesen Browser, die Meldungen selbst laufen weiter wie eingestellt
function editPush(what) {
  if (what === "delete") {
    if (!confirm("Kanalname auf diesem Gerät löschen?")) return;
    try { localStorage.removeItem(PUSH_KEY); } catch { /* gesperrt */ }
  }
  Object.assign(push, { ask: what === "edit" && "ändern", note: what === "delete" ? "Kanal gelöscht. Die Meldungen laufen weiter wie eingestellt." : "" });
  renderPanel(model);
  if (push.ask) document.querySelector("[data-push-form] input").focus();
}
async function togglePush() {
  const topic = pushTopic(store.get(PUSH_KEY)), want = !push.muted;   // want = nachher ausgeschaltet
  const show = (o) => { Object.assign(push, o); if (ui.tab === "action" && model) renderPanel(model); };
  if (!topic) { show({ ask: "schalten", note: "" }); return; }
  show({ busy: true, ask: false, note: "Wird umgestellt, das dauert 1 bis 3 Minuten." });
  try {
    const r = await fetch(`https://ntfy.sh/${topic}-schalter`, { method: "POST", body: want ? "aus" : "ein" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (CONFIG.refreshUrl) await fetch(CONFIG.refreshUrl, { method: "POST" });   // Datenlauf starten, er liest den Schalter
    for (let i = 0; i < 20 && push.muted !== want; i++) { await new Promise((r) => setTimeout(r, push.wait || 15000)); await loadPush().catch(() => {}); }
    const ok = push.muted === want;
    if (!ok) store.set(PUSH_KEY, null);                                           // falscher Name: beim nächsten Mal neu fragen
    show({ busy: false, note: ok ? "" : "Hat nicht geklappt. Stimmt der Kanalname? Tippe nochmals auf den Schalter." });
  } catch { show({ busy: false, note: "Keine Verbindung. Bitte später nochmals versuchen." }); }
}
document.addEventListener("submit", (ev) => {
  const f = ev.target.closest("[data-push-form]"); if (!f) return;
  ev.preventDefault();
  const t = pushTopic(f.topic.value);
  if (!t) { push.note = "Der Name darf nur Buchstaben, Zahlen, - und _ enthalten."; renderPanel(model); return; }
  store.set(PUSH_KEY, t);
  if (push.ask === "ändern") { Object.assign(push, { ask: false, note: "Neuer Kanal gespeichert." }); renderPanel(model); } else togglePush();
});

// Bollinger-Bänder (früher eigener Tab): Detail im Tab Action, Zeile Kurs
function bollDetail(model) {
  const b = model.raw.bollinger;
  if (!b || b.ticker !== "VWRA.SW") return `<p class="muted">Keine Bollinger-Daten.</p>`;
  const pb = b.percentB;
  // Position auf der Skala: 0 % = deutlich unter dem Band, 100 % = deutlich darüber
  const marker = Math.max(2, Math.min(98, ((pb + 0.5) / 2) * 100));
  const zone = pb < 0 ? { lvl: "green", t: "Stark gefallen: günstig", d: "Der Kurs liegt unter seinem üblichen Bereich der letzten 20 Tage. Das ist selten und oft folgt eine Gegenbewegung. Ein Boden ist damit aber nicht bestätigt." }
    : pb < 0.2 ? { lvl: "none", t: "Am unteren Rand", d: "Der Kurs liegt am unteren Rand seines üblichen Bereichs." }
    : pb <= 0.8 ? { lvl: "none", t: "Mittlerer Bereich", d: "Der Kurs liegt im mittleren Teil seiner Spanne der letzten 20 Tage. Das sagt nichts darüber, wie ruhig der Markt ist." }
    : pb <= 1 ? { lvl: "none", t: "Am oberen Rand", d: "Der Kurs liegt am oberen Rand seines üblichen Bereichs." }
    : { lvl: "yellow", t: "Stark gestiegen: teuer", d: "Der Kurs liegt über seinem üblichen Bereich. Oft folgt eine Verschnaufpause." };
  const bw = rd(b.bandwidthPct, 1);
  const swingLevel = !isNum(bw) ? "none" : bw > 8 ? "red" : bw > 6 ? "yellow" : "green";
  const swing = { red: "hoch", yellow: "erhöht", green: "normal", none: "keine Daten" }[swingLevel];
  return `
    <p class="muted fs12">Vanguard All-World (VWRA, CHF), letzte 20 Tage. Nur zur Information, zählt nicht für Zusatztranchen.</p>
    <div class="boll">
    <div class="boll__bar"><span class="boll__marker" style="left:${marker}%"></span></div>
    <div class="boll__labels"><span>stark gefallen</span><span>mittlerer Bereich</span><span>stark gestiegen</span></div>
    </div>
    <div class="kv">${dot(zone.lvl)}<span class="verdict" data-level="${zone.lvl}">${zone.t}</span><span></span></div>
    <p>${zone.d}</p>
    <div class="kv">${dot(swingLevel)}<span>Schwankung</span><span>${swing} (${fmt(bw, 1)} %${isNum(b.usualPct) ? `, üblich ${fmt(b.usualPct, 1)} %` : ""})</span></div>
    ${b.returnedIntoBand
    ? (isNum(b.price) && isNum(b.middle) && b.price > b.middle
      ? `<div class="kv">${dot("green")}<span>Erholung bestätigt</span><span>über 20-Tage-Schnitt</span></div>`
      : `<div class="kv">${dot("yellow")}<span>Erstes Erholungszeichen</span><span>zurück im Band</span></div>`)
    : ""}
    <a class="button-link" href="${CONFIG.tradingViewUrl}" target="_blank" rel="noopener">Chart in TradingView öffnen ↗</a>`;
}

// Wochencheck (24.12.2026): nur Information, zählt nicht für Smileys, Lagebild und Action
const weekLevel = (n) => !isNum(n) ? "none" : n >= 3 ? "green" : n >= 1 ? "yellow" : "red";
// Beschreibt die Lage am letzten Wochenschluss statt die Rechenregeln (24.12.2026)
function weekText(w) {
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const say = [[w.trend, "die Börse lag über ihrem langfristigen Trend", "die Börse lag unter ihrem langfristigen Trend"],
    [w.rates, "die Zinsen halfen den Aktien", "die Zinsen bremsten die Aktien"],
    [w.curve, "akute Angst gab es nicht", "die Anleger hatten akute Angst"]];
  const good = say.filter((x) => x[0]).map((x) => x[1]), bad = say.filter((x) => !x[0]).map((x) => x[2]);
  const head = ["Gegenwind", "Wenig Rückenwind", "Etwas Rückenwind", "Viel Rückenwind"][w.score];
  const lv = (w.weeks || []).map((x) => weekLevel(x[1])), now = lv[lv.length - 1];
  let n = 0;
  while (n < lv.length && lv[lv.length - 1 - n] === now) n++;
  const word = { green: "grün", yellow: "gelb", red: "rot" }[now];
  const since = !word ? "" : n >= lv.length ? ` Seit mindestens ${n} Wochen ${word}.` : n > 1 ? ` Seit ${n} Wochen ${word}.` : ` Neu ${word}.`;
  const text = !bad.length ? `${cap(andList(good))}.` : `${cap(andList(bad))}.${good.length ? ` Positiv: ${cap(andList(good))}.` : " Kein Verkaufssignal: Früher stand die Börse ein halbes Jahr später meist höher."}`;
  return `${head}. ${text}${since}`;
}
function weekCheckRow(w) {
  const head = (lvl, value) => `<div class="ind-row" data-focus-id="Wochencheck">${dot(lvl)}<span class="ind-row__name">Wochencheck</span><span class="ind-row__val num">${value}</span><span class="arrow-gap"></span>`;
  if (!isNum(w?.score)) return `${head("none", "Keine Daten")}<span class="ind-row__desc">Werte fehlen, nächster Versuch beim nächsten Daten-Update.</span></div>`;
  const part = (ok, name) => `<span>${dot(ok ? "green" : "red")}${name}</span>`;
  return `${head(weekLevel(w.score), `${w.score} von 3`)}
        <div class="wcheck"><div class="wcheck__parts">${part(w.trend, "Trend")}${part(w.curve, "VIX-Kurve")}${part(w.rates, "Zinsumfeld")}</div>
          <div class="wcheck__weeks" aria-hidden="true">${(w.weeks || []).map((x) => `<i data-level="${weekLevel(x[1])}"></i>`).join("")}</div>
          <div class="wcheck__ends"><span>vor ${(w.weeks || []).length} Wochen</span><span>${isoToDayMonth(w.date)}</span></div></div>
        <span class="ind-row__desc">${esc(weekText(w))}</span></div>`;
}

function renderGroupDetail(model, id) {
  const back = `<button type="button" class="back-btn" data-action="back">${icon("left", 14)}Alle Indikatoren</button>`;
  if (id === "bottom") {
    return `${back}
      <div class="kv">${dot(model.mphase ? MPHASE[model.mphase.code].level : "none")}<span><b>Marktphase: ${esc(model.mphase ? MPHASE[model.mphase.code].label : "–")}</b></span><span>${model.mphase ? `seit ${longDate(model.mphase.since)}` : ""}</span></div>
      <p class="muted fs13">Angst & Gier ${fmt(model.raw.sentiment?.fearGreed?.value, 0)} / 100 · Marktbreite ${fmt(model.raw.sentiment?.parts?.stock_price_breadth?.score, 0)} / 100</p>
      <div class="block"><h3>Pre-Bottom-Signal (blau)</h3><p class="muted fs13">Weniger als 20 % der S&P-500-Aktien über ihrem 50-Tage-Schnitt (S5FI &lt; 20). Extrem schwache Breite, Gegenbewegung möglich.</p></div>
      <div class="block"><h3>Bottom-Signal (grün)</h3><p class="muted fs13">50-Tage-Schnitt der NYSE-Advance-Decline-Differenz steigt ggü. vor 10 Tagen, plus blaues Signal in den letzten 10 Bars.</p></div>
      <a class="button-link" href="${CONFIG.bottomFinderUrl}" target="_blank" rel="noopener">Script in TradingView öffnen ↗</a>`;
  }
  const g = model.groups.find((x) => x.id === id);
  return `${back}
    <div class="kv">${dot(g.level)}<span><b>${esc(g.name)}</b></span><span></span></div>
    <div>${g.rows.map((r) => `
      <div class="ind-row" data-focus-id="${esc(r.name)}"${r.alert ? ' data-alert="true"' : ""}${r.chart ? ` data-action="chart" data-chart="${r.chart}" role="button" aria-label="${esc(r.name)}: Chart öffnen"` : ""}>${dot(r.level)}<span class="ind-row__name">${esc(r.name)}${r.chart ? ` ${icon("trend", 12)}` : ""}</span>
        <span class="ind-row__val num">${esc(r.level === "none" ? "Keine Daten" : r.value)}</span>${arrowFor(r)}
        <span class="ind-row__desc">${esc(r.level === "none" ? "Werte fehlen, nächster Versuch beim nächsten Daten-Update." : descText(r.desc, ui.style))}</span></div>`).join("")}${id === "weitere" ? weekCheckRow(model.raw.weekcheck) : ""}</div>`;
}

function renderPanel(model) {
  $("tabPanel").innerHTML = PANELS[ui.tab](model);
  focusTarget()?.classList.add("focused");   // Hinterlegung bleibt auch nach dem Aktualisieren
}

const focusTarget = () => ui.focus ? $("tabPanel").querySelector(`[data-focus-id="${CSS.escape(ui.focus)}"]`) : null;

/* ── Kaufhinweis: Logo, Tab und ETF-Rahmen ─────────────────── */
function buyButtonRow(p) {
  const ack = currentAck(), today = p.today, b = buyButtons(p, ack, today), u = ack?.undo?.date === today && !p.due && !p.extra ? ack.undo : null;
  if (!b.length) return "";
  return `${u ? `<p class="muted fs13">Notiert: ${u.bought ? "gekauft" : "nicht gekauft"}. Vertippt?</p>` : ""}
      <div class="buy__btns">${b.map((k) => `<button type="button" class="buy__btn" data-action="buy-${k}">${k === "yes" ? "Gekauft" : "Nicht gekauft"}</button>`).join("")}</div>`;
}
const currentAck = () => TEST_MODE ? ui.testAck || (["zukauf", "krise"].includes(TEST_MODE) ? { month: "2027-01" } : null) : store.get(CONFIG.storage.buy);
function currentPlan(model) {
  if (!TEST_MODE) { const t = zurichToday(); return { ...buyPlan(model.raw.action, currentAck(), t, actionContext(model)), today: t }; }
  const today = TEST_MODE === "countdown" ? addDays(buyDay("2027-01"), -3) : TEST_MODE === "kauf" ? buyDay("2027-01") : "2027-01-20";
  const phase = { kauf: "HOCH", zukauf: "ABSTIEG", krise: "CRASH", countdown: "HOCH" }[TEST_MODE];
  const a = model.raw.action ? { ...model.raw.action, phase, date: today } : null;
  const drop = { zukauf: 6.5, krise: 11 }[TEST_MODE] || 1;
  const etf = { price: 162.38 * (1 - drop / 100), high: 162.38, highDate: "2026-10-06", date: today };
  const ctx = { kauf: { basis: "solide", mood: "ruhig", price: "normal" }, countdown: { basis: "solide", mood: "ruhig", price: "normal" },
    zukauf: { basis: "solide", mood: "nervös", price: "normal" }, krise: { basis: "Krise", mood: "Panik", price: "günstig" } }[TEST_MODE];
  return { ...buyPlan(a, currentAck(), today, { ...ctx, etf }), today };
}

function saveAck(ack) { if (TEST_MODE) ui.testAck = ack; else store.set(CONFIG.storage.buy, ack); }
function answerBuy(model, bought) {
  const p = currentPlan(model);
  saveAck(buyAnswer(p, currentAck(), bought, p.today));
}
// Steigt der Kurs über eine ausgelassene Stufe, gilt sie beim nächsten Rückfall wieder als neu (auch untertags)
function rememberRise(p) {
  const ack = currentAck(), st = ack?.steps;
  if (p.dip && st?.skip > p.dip.skip && st.high === p.dip.highDate) saveAck({ ...ack, steps: { ...st, skip: p.dip.skip } });
}

// Logo wechselt ruhig: MARKT COCKPIT 6 s, dann die ganze Meldung 4 s
let logoRun = 0, logoKey = "";
async function runLogo(words, kind) {
  const key = words ? `${kind}|${words.join("|")}` : "";
  if (key === logoKey) return;
  logoKey = key;
  const me = ++logoRun, wm = document.querySelector(".wm"), main = wm.querySelector(".wm__main"), claim = wm.querySelector(".wm__claim"), box = wm.querySelector(".wm__text");
  const wait = async (ms) => { await new Promise((r) => setTimeout(r, ms)); return me === logoRun; };
  const show = (text, word, sub = "ohne Bullshit") => { main.textContent = text; claim.textContent = sub; if (word) wm.dataset.word = word; else delete wm.dataset.word; wm.style.opacity = 1; };
  box.style.width = "";
  show("COCKPIT", "");
  if (!words) return;
  await document.fonts?.ready;
  if (me !== logoRun) return;
  box.style.width = `${box.offsetWidth}px`;       // Breite festhalten, damit nichts springt
  while (await wait(6000)) {
    wm.style.opacity = 0;
    if (!await wait(300)) return;
    show(words[0], kind, words[1]);
    if (!await wait(4000)) return;
    wm.style.opacity = 0;
    if (!await wait(300)) return;
    show("COCKPIT", "");
  }
}

function renderAlert(model) {
  const p = currentPlan(model), title = $("appTitle");
  rememberRise(p);
  if (p.pulse) document.body.dataset.alert = p.wordKind; else delete document.body.dataset.alert;
  if (p.words) title.dataset.tab = "action"; else delete title.dataset.tab;       // Tipp aufs Logo öffnet Action
  title.setAttribute("aria-label", p.words ? `Markt-Cockpit: ${p.words.join(" ").toLowerCase()}` : "Markt-Cockpit");
  runLogo(p.words, p.wordKind);
}

function renderAll(model) {
  renderHeader(model);
  renderSignals(model);
  renderPhase(model);
  renderTabs();
  renderPanel(model);
  renderAlert(model);
  if (!$("front").hidden) fitPhaseHeight(model);   // umgeblättert lässt sich die Höhe nicht messen
  if (!etfUi.form) etfPage(model);   // angefangene Eingabe nicht überschreiben
  if (curPage === "ind") openSheet(model, $("indSheet").dataset.key);   // offenes Smiley-Fenster mit neuen Daten füllen
}

/* ════════════════════════════════════════════════════════════
   EREIGNISSE
   ════════════════════════════════════════════════════════════ */
function bindEvents() {
  let lastW = innerWidth;
  // Wischen: links/rechts blättert, auf der Hauptseite ganz oben nach unten ziehen holt neue Zahlen (wie die Refresh-Taste)
  const PULL = 70, pull = $("pull");
  let touch = null;
  const setPull = (h) => { pull.style.height = `${h}px`; pull.toggleAttribute("data-drag", h > 0); };
  const app = $("book").parentElement;
  app.addEventListener("touchstart", (e) => {
    const free = e.touches.length === 1 && !e.target.closest("input, textarea, select");
    touch = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY, top: scrollY <= 0 && curPage !== "ind", h: 0, tabs: Boolean(e.target.closest("#tabsCard")) } : null;
  }, { passive: true });
  app.addEventListener("touchmove", (e) => {
    if (!touch?.top || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touch.x, dy = e.touches[0].clientY - touch.y;
    touch.h = dy > 12 && dy > 1.5 * Math.abs(dx) && scrollY <= 0 ? Math.min((dy - 12) * 0.6, PULL + 14) : 0;
    const ready = touch.h >= PULL;
    pull.toggleAttribute("data-ready", ready);
    $("pullText").textContent = $("refreshBtn").disabled ? "Zahlen werden schon geholt" : ready ? "Loslassen: neue Zahlen holen" : "Ziehen für neue Zahlen";
    setPull(touch.h);
  }, { passive: true });
  const endTouch = (e) => {
    const s = touch;
    touch = null; setPull(0); pull.removeAttribute("data-ready");
    if (!s || !model || e.type === "touchcancel") return;
    if (s.h >= PULL) { manualRefresh(); return; }
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) (s.tabs ? swipeTab : swipePage)(dx < 0 ? 1 : -1, model);
  };
  app.addEventListener("touchend", endTouch, { passive: true });
  app.addEventListener("touchcancel", endTouch, { passive: true });
  // Am PC blättern die Pfeiltasten wie das Wischen, ausser beim Tippen und bei offenem Chart
  addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || !model || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !$("chartSheet").hidden || e.target.closest?.("input, textarea, select")) return;
    e.preventDefault(); swipePage(step, model);
  });
  addEventListener("popstate", () => {   // Zurück-Taste: zuerst den Chart schliessen, dann zurückblättern
    if (curPage === "etf") return;
    if (!$("chartSheet").hidden) { closeChart(); pushPage(curPage); return; }
    if ($("book").dataset.turn) { setTimeout(goBack, 700); return; }   // mitten im Umblättern: danach zurück
    goBack();
  });
  addEventListener("resize", () => {   // nur bei neuer Breite (Drehen); Ein-/Ausblenden der Adresszeile ändert nur die Höhe
    if (innerWidth === lastW || !model) return;
    lastW = innerWidth; if (curPage === "etf" && !etfUi.form) etfPage(model); if ($("front").hidden) return; renderPhase(model); fitPhaseHeight(model);
  });
  // "toggle" steigt nicht auf: deshalb in der Capture-Phase abhören
  document.addEventListener("toggle", (ev) => {
    const id = ev.target.dataset?.keep;
    if (id) ev.target.open ? openKeeps.add(id) : openKeeps.delete(id);
  }, true);
  document.addEventListener("click", (ev) => {
    const sh = ev.target.closest("[data-sheet]");
    if (sh && model) {
      if ($("book").dataset.turn) return;
      openSheet(model, sh.dataset.sheet); if (showPage("ind", "on")) pushPage("ind");
      return;
    }
    const nav = ev.target.closest(".pcnav");
    if (nav) { if (model) swipePage(Number(nav.dataset.step), model); return; }
    if (ev.target.closest("[data-sheet-close]")) { leavePage("back"); return; }
    if (ev.target.closest("[data-action='refresh']")) { manualRefresh(); return; }
    if (ev.target.closest("[data-action='push']")) { togglePush(); return; }
    const pk = ev.target.closest("[data-action^='push-']");
    if (pk) { editPush(pk.dataset.action.slice(5)); return; }
    if (ev.target.closest("[data-action='phase-cycle']") && model) {   // Knopf im Kachelkopf: 6 M → 1 J → 3 J → 10 J
      const keys = PHASE_RANGES.map((r) => r[0]);
      ui.phaseRange = keys[(keys.indexOf(ui.phaseRange) + 1) % keys.length];
      store.set(CONFIG.storage.phaseRange, ui.phaseRange);
      renderPhase(model);
      return;
    }
    const rng = ev.target.closest("[data-action='phase-range']");
    if (rng && model) {   // Knopf 6 M / 1 J / 3 J: gilt für Kachel und Fenster
      ui.phaseRange = rng.dataset.range;
      store.set(CONFIG.storage.phaseRange, ui.phaseRange);
      renderPhase(model);
      if (!$("chartSheet").hidden && $("chartSheet").dataset.kind === "phase") openPhaseChart(model);
      return;
    }
    const crng = ev.target.closest("[data-action='chart-range']");
    if (crng && model) {   // Zeitraum in den übrigen Chart-Fenstern (22.12.2026), gilt für alle
      ui.chartRange = crng.dataset.range;
      store.set(CONFIG.storage.chartRange, ui.chartRange);
      openChart(model, $("chartSheet").dataset.kind);
      return;
    }
    const chart = ev.target.closest("[data-action='chart']");
    if (chart && model) { chart.dataset.chart === "phase" ? openPhaseChart(model) : openChart(model, chart.dataset.chart); return; }
    if (ev.target.closest("[data-action='chart-close']") || ev.target.id === "chartSheet") { closeChart(); return; }
    if (ev.target.closest("[data-action='ai-info']")) { renderAiErrorBox($("aiErrorBox").hidden); return; }
    if (ev.target.closest("[data-action='ai-info-close']")) { renderAiErrorBox(false); return; }
    const buy = ev.target.closest("[data-action='buy-yes'], [data-action='buy-no']");
    if (buy && model) {
      answerBuy(model, buy.dataset.action === "buy-yes");
      renderPanel(model); renderAlert(model);
      return;
    }
    if (ev.target.closest("[data-action='ask-cancel']")) { ui.askJob?.ctrl.abort(); return; }
    const key = ev.target.closest("[data-ai-mode]");
    if (key?.dataset.aiMode === "off" && ui.analysisBusy) ui.analysisJob.ctrl.abort();   // Stop bricht das laufende Fazit ab
    if (key) {                                  // Stop · Play · Wiederholen direkt wählen
      if (key.dataset.aiMode === ui.aiMode) return;
      setAiMode(key.dataset.aiMode);
      if (model) { if (ui.aiMode === "off") loadAnalysis(true); else refresh(true); }   // zuerst neuste Marktdaten laden
      return;
    }
    const el = ev.target.closest("[data-tab], [data-group], [data-action='back'], [data-style]");
    if (!el || !model) return;
    if (el.dataset.tab) {
      ev.preventDefault();
      ui.tab = el.dataset.tab;
      $("tabPanel").style.minHeight = "";
      ui.group = el.dataset.open || null;      // Smiley: passende Kachel direkt öffnen
      ui.focus = el.dataset.focus || null;     // Wert, der hinterlegt bleibt
      renderTabs();
      renderPanel(model);
      const target = focusTarget();
      if (target) {                             // zum Wert springen, 2x blinken
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.classList.add("flash");
      } else if (!el.classList.contains("tab")) {
        $("tabsCard").scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    } else if (el.dataset.group) {
      ui.group = el.dataset.group;
      ui.focus = null;
    } else if (el.dataset.action === "back") {
      ui.group = null;
      ui.focus = null;
    } else if (el.dataset.style) {
      if (Number(el.dataset.style) === ui.style) return;
      ui.style = Number(el.dataset.style);
      store.set(CONFIG.storage.style, ui.style);
    }
    renderPanel(model);
  });

  document.addEventListener("submit", async (ev) => {
    if (ev.target.dataset.action !== "ask") return;
    ev.preventDefault();
    const question = new FormData(ev.target).get("q")?.toString().trim();
    if (!question || !model) return;   // Frage ist eine bewusste Aktion und geht auch bei Stop
    if (ui.askJob) return;
    const job = ui.askJob = newJob();
    ui.draft = question; renderPanel(model);
    try { ui.answer = { ...await askQuestion(model, question, ui.style, job), question, took: jobTime(Date.now() - job.start) }; }
    catch (err) {
      ui.answer = err?.cancelled ? null : { error: geminiErrorText(err) };
    }
    ui.askJob = null; renderPanel(model);
  });

  document.addEventListener("input", (ev) => { if (ev.target.matches(".ask input")) ui.draft = ev.target.value; });
}

/* ════════════════════════════════════════════════════════════
   ZUSTAND UND START
   ════════════════════════════════════════════════════════════ */
let model = null;
const ui = {
  tab: "lage",
  group: null,               // geöffnete Kachel im Indikatoren-Tab
  analysis: null,            // letztes gutes Fazit, bleibt auch nach dem Neuladen stehen
  analysisAt: null,
  analysisFor: null,         // market.json "updated", auf dem das Fazit beruht
  analysisState: "idle",     // idle | loading | ok | error | nodata
  analysisError: "",
  analysisBusy: false,
  triedKey: null,            // "updated" der letzten Anfrage (Modus An: nur bei neuen Daten)
  answer: null,
  draft: "",                 // Text im Fragefeld, bleibt beim Neuzeichnen stehen
  askJob: null,              // laufende Frage
  analysisJob: null,         // laufendes Fazit
  style: Number.isInteger(store.get(CONFIG.storage.style)) ? store.get(CONFIG.storage.style) : 1,
  phaseRange: ["6M", "12M", "3J", "10J"].includes(store.get(CONFIG.storage.phaseRange)) ? store.get(CONFIG.storage.phaseRange) : "12M",   // Zeitleiste Marktphase
  chartRange: ["6M", "12M", "3J", "10J"].includes(store.get(CONFIG.storage.chartRange)) ? store.get(CONFIG.storage.chartRange) : "12M",   // übrige Chart-Fenster (22.12.2026)
  aiMode: "off",             // Gemini startet nie von selbst: beim Öffnen/Neuladen immer Stop
  geminiState: null,         // ok | fail nach dem letzten Aufruf
  geminiOkAt: null,
  geminiInfo: "",            // Modell und Verbrauch der letzten Antwort, Tipp auf "Gemini" zeigt sie
  focus: null,               // per Smiley angesprungener Wert (bleibt hinterlegt)
  testAck: null,
  geminiError: null,         // letzter Fehler: { at, summary, code, detail }
};

// Testansicht: ?test=kauf | zukauf | krise | countdown
const TEST_MODE = ((t) => ["kauf", "zukauf", "krise", "countdown"].includes(t) ? t : null)(new URLSearchParams(location.search).get("test"));

// Wann Gemini gefragt wird:
//   Stop        → nie automatisch
//   Play        → sofort einmal; nach erfolgreicher Antwort springt die Taste auf Stop
//   Wiederholen → nur wenn neue Marktdaten da sind (market.json "updated" geändert)
// force = Tipp auf eine Taste: bei Wiederholen sofort neu fragen
async function loadAnalysis(force = false) {
  if (!model?.raw?.updated) { renderPanel(model); return; }
  const key = model.raw.updated;
  const due = ui.aiMode === "once" || (ui.aiMode === "on" && (force || ui.triedKey !== key));
  if (!due || ui.analysisBusy) { renderPanel(model); return; }

  ui.analysisBusy = true;
  ui.triedKey = key;                 // auch bei Fehler: im Modus An erst bei neuen Daten wieder versuchen
  const forUpdated = model.raw.updated;
  ui.analysisState = "loading";
  ui.analysisJob = newJob();
  renderPanel(model);
  try {
    ui.analysis = await getAnalysis(model, ui.analysisJob);
    ui.analysisAt = Date.now();
    ui.analysisFor = forUpdated;
    store.set(CONFIG.storage.analysis, { v: ui.analysis, at: ui.analysisAt, for: forUpdated });
    ui.analysisState = "ok";
    if (ui.aiMode === "once") setAiMode("off");
  } catch (err) {
    console.warn("[Cockpit] Gemini:", err);
    ui.analysisState = err?.cancelled ? "idle" : "error";
    ui.analysisError = geminiErrorText(err);
    if (ui.aiMode !== "off") setAiMode("off");   // bei Fehler/keiner Antwort zurück auf Stop
  } finally {
    ui.analysisBusy = false;
  }
  renderPanel(model);
}

async function refresh(force = false) {
  try {
    model = buildModel(await loadMarket());
  } catch (err) {
    console.error("[Cockpit] Daten:", err);
    if (!model) model = buildModel({});
  }
  if (!model.raw.updated) ui.analysisState = "nodata";
  else if (ui.analysisState === "nodata") ui.analysisState = "idle";
  renderAll(model);
  if (model.raw.updated) loadAnalysis(force);
}

// Knopf "Aktualisieren": startet über den Worker die GitHub Action und wartet auf neue Daten
async function manualRefresh() {
  const btn = $("refreshBtn");
  if (btn.disabled) return;
  btn.disabled = true;
  btn.dataset.busy = "true";
  const before = model?.raw?.updated;
  try {
    if (CONFIG.refreshUrl) {
      $("liveInfo").textContent = "holt Daten… (1–3 Min.)";
      Object.assign($("liveInfo").dataset, { busy: "true", error: "false" });
      const res = await fetch(CONFIG.refreshUrl, { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // alle 15 s prüfen, ob neue Daten da sind (höchstens 5 Minuten)
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 15000));
        const m = await loadMarket().catch(() => null);
        if (m?.updated && m.updated !== before) break;
      }
    }
    await refresh();
  } catch (err) {
    console.warn("[Cockpit] Aktualisieren:", err);
    $("liveInfo").textContent = "Refresh fehlgeschlagen";
    Object.assign($("liveInfo").dataset, { busy: "false", error: "true" });
  } finally {
    btn.disabled = false;
    btn.dataset.busy = "false";
  }
}

const savedFazit = store.get(CONFIG.storage.analysis);
if (savedFazit?.v?.texts?.length === 3) Object.assign(ui, { analysis: savedFazit.v, analysisAt: savedFazit.at, analysisFor: savedFazit.for });
try { history.scrollRestoration = "manual"; history.replaceState(null, ""); } catch { /* Vorschau ohne Verlauf */ }   // Start immer auf der ETF-Seite
bindEvents();
renderAiSwitch();
refresh();
setInterval(() => refresh(), CONFIG.refreshMinutes * 60000);
