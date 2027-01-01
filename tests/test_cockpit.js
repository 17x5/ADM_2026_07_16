// Feste Tests fürs Markt-Cockpit. Start: node tests/test_cockpit.js [index.html] [data/market.json]
// Jeder gefundene Fehler bekommt hier einen eigenen Test.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const [, , htmlPath = "index.html", dataPath = "data/market.json"] = process.argv;

const base = path.dirname(htmlPath), read = (f) => fs.readFileSync(path.join(base, f), "utf8").replace(/\r\n/g, "\n");
const page = read(path.basename(htmlPath)), FILES = [...page.matchAll(/<script src="(js\/[^"?]+)/g)].map((m) => m[1]);
// Jede Datei und alle zusammen müssen sich übersetzen lassen (doppelte Namen fallen nur zusammen auf)
const mainScript = FILES.map(read).join("\n");
for (const [name, code] of [...FILES.map((f) => [f, read(f)]), ["alle Dateien", mainScript]])
  try { new vm.Script(code); } catch (e) { console.log(`FEHLER  ${name} übersetzt nicht: ${e.message}`); process.exit(1); }
// Ganzer Text der Seite für Prüfungen am Quelltext
const html = `${page.replace(/<link rel="stylesheet" href="(css\/[^"?]+)[^>]*>/g, (_, f) => `<style>${read(f)}</style>`).replace(/<script src="js[^>]*><\/script>\n?/g, "").replace("</body>", "")}<script>\n${mainScript}</script>\n</body>`;
// Logik und Gemini-Prüfung laufen ohne Browser
const C = vm.runInNewContext(`${read("js/logik.js")}\n${read("js/gemini.js")}
;({ T, actionContext, buildModel, dayScore, overallScore, diagnose, fruehwarnerLevel, bitcoinLevel, SCORE_WEIGHTS, buyPlan, buyAnswer, buyButtons, actionReason, buyDay, buyReason, easterSunday, compareTopic, newsVerdict, cockpitTopics, tippingPoint, fwSig, btcLight, erLight, parseFazit, fazitPrompt, parseAnswer, checkFacts, lageItems, MPHASE, phaseAt, longDate, daysSince })`, { console, Intl, Date, setInterval: () => 0 });

let failed = 0, count = 0;
const test = (name, fn) => {
  count++;
  try { const bad = fn(); if (bad) throw new Error(bad); console.log("ok     ", name); }
  catch (e) { failed++; console.log("FEHLER ", name, "→", e.message); }
};

// Musterdaten: ruhiger Markt, alles grün
const fw = (n) => ({ smallCaps: { red: n > 0, diffPct: 1 }, breadth: { red: n > 1, diffPct: 1 }, credit: { red: n > 2, value: 3, sma50: 3 } });
const er = (n) => ({ fearTurn: { green: n > 0 }, vixCurve: { green: n > 1 }, credit: { green: n > 2 } });
const day = (o = {}) => ({ fearGreed: 50, vix: 15, putCall: 0.55, breadth: 60, fruehwarner: fw(0), below200: false, ...o });
function market(o = {}) {
  const d = day(o);
  const part = (score) => ({ score });
  return {
    updated: new Date().toISOString(),
    sentiment: { fearGreed: { value: d.fearGreed, prev: 50 }, vix: { value: d.vix, prev: 15 }, putCall: { value: d.putCall, prev: 0.55 },
      parts: { stock_price_breadth: part(d.breadth), market_momentum_sp500: part(80), stock_price_strength: part(80) } },
    quotes: { sp500: { value: 7000, below200: d.below200 }, move: { value: 60, prev: 60 }, gold: { value: 4000, prev: 4000, diffPct: 0 },
      oil: { value: 80, prev: 80, avg1y: 80 }, goldOil: { avg1y: 50 }, bitcoin: { value: 1e5, prev: 1e5, changePct: 0, pct7d: 0, pct30d: 0 }, ...o.quotes },
    rates: { yieldCurve: { value: 1, prev: 1 }, hySpread: { value: 3, prev: 3 } },
    fruehwarner: d.fruehwarner, erholung: o.erholung || er(0), history: "history" in o ? o.history : [day(), day()],
  };
}
const overall = (o) => C.buildModel(market(o)).overall;
const row = (m, name) => m.groups.flatMap((g) => g.rows).find((r) => r.name.startsWith(name));
const expect = (got, want) => got === want ? "" : `${got} statt ${want}`;

// Alle Marktlagen durchspielen
const all = [];
for (const fearGreed of [10, 24, 29, 35, 44, 50, 60, 80]) for (const vix of [15, 22, 24.5, 35]) for (const putCall of [0.5, 0.7, 0.9])
  for (const breadth of [20, 40, 60]) for (const f of [0, 1, 2, 3]) for (const e of [0, 1, 2, 3]) for (const below200 of [false, true])
    all.push({ fearGreed, vix, putCall, breadth, below200, fruehwarner: fw(f), erholung: er(e) });
const models = all.map((o) => [o, C.buildModel(market(o))]);
const none = (cond) => { const hit = models.find(([o, m]) => cond(m, o)); return hit ? JSON.stringify(hit[0]) : ""; };

test("Aufteilung: feste Reihenfolge, app zuletzt", () => expect(FILES.join(), "js/logik.js,js/gemini.js,js/charts.js,js/etf.js,js/markt.js,js/raketen.js,js/app.js"));
// Trennung der Seiten (29.12.2026): Eine Seite nutzt nie Code einer anderen Seite, die gemeinsamen Bausteine kennen keine Seite. Neue Seite: hier eintragen.
const PAGE_FILES = ["js/etf.js", "js/markt.js", "js/raketen.js"];
const namesOf = (f) => [...read(f).matchAll(/^(?:async )?function (\w+)|^(?:const|let) (\w+)/gm)].map((m) => m[1] || m[2]).filter((n) => n.length > 2);   // kurze Namen kommen auch als lokale Variablen vor
const usesOf = (f, g) => { const code = read(f).replace(/^\s*\/\/.*$|\s\/\/\s.*$/gm, ""); return namesOf(g).filter((n) => new RegExp(`(?<![\\w.$"'-])${n}(?![\\w"':-])`).test(code)); };
for (const g of PAGE_FILES) for (const f of ["js/charts.js", ...PAGE_FILES]) if (f !== g)
  test(`Trennung: ${f} nutzt nichts aus ${g}`, () => usesOf(f, g).join(", "));
test("Aufteilung: alle Dateien tragen die Version der Seite", () => { const v = page.match(/APP_VERSION = "([^"]*)"/)[1].replace(" | ", "_").replace(":", "");
  return expect([...new Set([...page.matchAll(/(?:css|js)\/[\w-]+\.(?:css|js)\?v=([^"]*)/g)].map((m) => m[1]))].join(), v); });
test("Aufteilung: Logik zeichnet nichts", () => /document\.(?!createElement)|innerHTML/.exec(read("js/logik.js").replace(/^const \$ = .*$/m, ""))?.[0] || "");
test("Ruhiger Markt ist grün", () => expect(overall(), "green"));
test("Grüne Diagnose nur bei Gesamt Grün", () => none((m) => m.diag.level === "green" && m.overall !== "green"));
test("Keine grüne Diagnose bei Panik, Überhitzung oder dünner Basis", () => none((m) => m.diag.level === "green" && ["Panik", "überhitzt", "dünn getragen"].includes(m.diag.parts[0]?.word)));
test("Keine rote Diagnose bei Gesamt Grün", () => none((m) => m.diag.level === "red" && m.overall === "green"));
test("Nie eine Kaufempfehlung in der Diagnose", () => none((m) => /kauf|tranche/i.test(m.diag.title + m.diag.text)));
test("Unter der 200-Tage-Linie nie Gesamt Grün", () => none((m, o) => o.below200 && m.overall === "green"));
test("Prozentwert passt zur Farbe", () => none((m) => ({ green: [67, 100], yellow: [34, 66], red: [0, 33] })[m.overall].some((x, i) => i ? m.score.pct > x : m.score.pct < x)));
test("Gesamt kann grün, gelb und rot werden", () => expect(new Set(models.map(([, m]) => m.overall)).size, 3));
test("Erholung ändert Gesamt nicht", () => expect(new Set([0, 1, 2, 3].map((n) => JSON.stringify(C.buildModel(market({ fearGreed: 35, vix: 22, erholung: er(n) })).score))).size, 1));

const bad = day({ fearGreed: 10, vix: 40, putCall: 1, fruehwarner: fw(3) });
test("Verschlechterung wirkt sofort", () => expect(overall(bad), "red"));
test("Besserung nach 1 Tag zählt noch nicht", () => expect(overall({ history: [bad, bad] }), "red"));
test("Besserung nach 2 Tagen zählt noch nicht", () => expect(overall({ history: [bad, day()] }), "red"));
test("Besserung nach 3 Tagen zählt", () => expect(overall({ history: [bad, day(), day()] }), "green"));

for (const k of ["fearGreed", "vix", "putCall"]) test(`Fehlt ${k}: Gesamt nicht grün`, () => overall({ [k]: null }) === "green" ? "grün" : "");
test("Fehlen Vortage: Gesamt nicht grün", () => expect(overall({ history: null }), "yellow"));
test("Fehlt 200-Tage-Linie: Gesamt nicht grün", () => expect(overall({ below200: null }), "yellow"));
test("Fehlt ein Frühwarner-Signal: grau, Diagnose ohne Farbe, Gesamt nicht grün", () => {
  const m = C.buildModel(market({ fruehwarner: { smallCaps: { red: false }, breadth: { red: false } } }));
  return expect([m.fwLevel, m.diag.level, m.overall].join(), "none,none,yellow");
});
test("Ganz ohne Daten: keine Ampel grün", () => {
  const m = C.buildModel({});
  return [...m.signals, ...m.groups.flatMap((g) => g.rows), ...m.groups, m.diag, m.score].some((x) => x.level === "green") ? "grün gefunden" : "";
});

test("07.12.2026: Bitcoin nie grün nach Absturz trotz Tagesplus", () => expect(C.bitcoinLevel({ changePct: 2.1, pct7d: -20, pct30d: -37 }), "red"));
test("Bitcoin ohne 7-Tage-Wert ist grau", () => expect(C.bitcoinLevel({ changePct: 2.1, pct30d: 5 }), "none"));
// 24.12.2026: Smiley-Fenster und Shiller-KGV
test("Shiller-KGV: 26 grün, 30 gelb, 35 rot", () => expect([26, 30, 35].map((value) => row(C.buildModel({ ...market(), valuation: { value } }), "Shiller").level).join(), "green,yellow,red"));
test("MOVE: 82 grün, 90 gelb, 120 rot", () => expect([82, 90, 120].map((value) => row(C.buildModel(market({ quotes: { move: { value, prev: value } } })), "MOVE").level).join(), "green,yellow,red"));
test("Indikatorseiten: Zeilen wachsen mit dem Text (Gold war abgeschnitten)", () => /\.irow \{[^}]*flex: 0 0 auto/.test(html) ? "" : "feste Zeilenhöhe");
// 24.12.2026: Pfeil, Lagetext und Balken je Zeile
const pageCode = html.slice(html.indexOf("const SHEET = {"), html.indexOf("const ROW_ARROW"));
const PG = vm.runInNewContext(`const isNum = Number.isFinite, FW_BAND = 1, T = ${JSON.stringify(C.T)}, rd = (v, d = 0) => Number(v.toFixed(d)), fmt = (v, d = 0) => v.toFixed(d), fmtPct = (v, d = 0) => v.toFixed(d) + " %", putCallLimits = () => ({ yellow: 0.77, red: 0.85 }), moodWord = (v) => v < 25 ? "extreme Angst" : "neutral";` + pageCode + "({ SHEET, ROWS, rowTrend, rowScale })", {});
test("Indikatorseiten: jede Zeile hat Regeln", () => Object.values(PG.SHEET).flat().filter(([n]) => !PG.ROWS[n]).map(([n]) => n).join());
const vixDay = (v) => ({ sentiment: { vix: { value: v } } });
test("Pfeil: VIX sinkt = grün runter, steigt = rot hoch, kaum = gelb", () => expect([14, 26, 20.5].map((v) => { const x = PG.rowTrend(PG.ROWS.VIX, { ...vixDay(v), week: vixDay(20) }); return x.dir + x.level; }).join(), "runtergreen,hochred,gleichyellow"));
test("Pfeil: ohne Wochenwert keiner", () => PG.rowTrend(PG.ROWS.VIX, vixDay(14)) === null ? "" : "Pfeil trotz fehlender Daten");
test("Balken: nur wenn die Farbe zur Ampel passt", () => expect([PG.rowScale(PG.ROWS.VIX, vixDay(14), "green") !== "", PG.rowScale(PG.ROWS.VIX, vixDay(14), "red") === ""].join(), "true,true"));
test("PC: Pfeiltasten und Pfeile blättern wie das Wischen", () => /ArrowLeft: -1, ArrowRight: 1/.test(html) && (page.match(/class="pcnav" data-step="-?1"/g) || []).length === 2 && /\.pcnav \{ display: none; \}/.test(html) ? "" : "fehlt");
test("27.12.2026: Push-Schalter entfernt, ntfy sperrt Webseiten", () => /ntfy\.sh|pushRow|class="push/.test(html) ? "Rest vorhanden" : "");
test("Wischen in der Tab-Kachel wechselt den Tab, nicht die Seite", () => /tabs: Boolean\(e\.target\.closest\("#tabsCard"\)\)/.test(html) && /\(s\.tabs \? swipeTab : swipePage\)/.test(html) ? "" : "Tab-Wischen fehlt");
test("Wischen: ETF und Markt wechseln, Smileys blättern unter sich", () => /function swipePage/.test(html) && /function showPage/.test(html) && !/function closePage/.test(html) ? "" : "Wischlogik fehlt");
// 24.12.2026: Wochencheck beschreibt die Lage
const WT = vm.runInNewContext("const isNum = Number.isFinite;" + html.match(/^const andList = .*$/m)[0] + html.slice(html.indexOf("const weekLevel ="), html.indexOf("function weekCheckRow")) + "weekText", {});
const wk = (trend, curve, rates, before) => { const score = trend + curve + rates; return WT({ trend: !!trend, curve: !!curve, rates: !!rates, score, weeks: [...before, score].map((n) => ["d", n]) }); };
test("Wochencheck: 1 von 3, seit 3 Wochen gelb", () => expect(wk(0, 1, 0, [3, 2, 1]), "Wenig Rückenwind. Die Börse lag unter ihrem langfristigen Trend und die Zinsen bremsten die Aktien. Positiv: Akute Angst gab es nicht. Seit 3 Wochen gelb."));
test("Wochencheck: Kein Verkaufssignal nur bei 0 von 3", () => expect([wk(0, 0, 0, [1]), wk(1, 0, 0, [1]), wk(1, 1, 1, [1])].map((s) => s.includes("Kein Verkaufssignal")).join(), "true,false,false"));
test("Umblättern: Kopfzeile bleibt, Indikatorenseite liegt neben der Vorderseite im Buch", () => {
  const i = (s) => html.indexOf(s), ok = i('<header class="header">') < i('id="book"') && i('id="book"') < i('id="front"') && i('id="etfSheet"') < i('id="front"') && i('id="front"') < i('id="indSheet"') && i('id="indSheet"') < i('id="tabsCard"');
  return ok ? "" : "Reihenfolge falsch";
});
test("Smiley-Fenster: jede Zeile hat einen Indikator", () => {
  const src = html.slice(html.indexOf("const SHEET = {"), html.indexOf("};", html.indexOf("const SHEET = {")) + 2);
  const SHEET = vm.runInNewContext(src.replace("const SHEET =", "SHEET =") + "SHEET", {}), m = C.buildModel(market());
  const names = [...m.groups.flatMap((g) => g.rows).map((r) => r.name), "S&P 500"];   // S&P 500 braucht Kursverlauf, fehlt in den Testdaten
  return expect([Object.keys(SHEET).join(), SHEET.Stimmung.length, Object.entries(SHEET).filter(([k]) => k !== "Stimmung").flatMap(([, v]) => v).filter(([n]) => !names.includes(n)).map(([n]) => n).join()].join("|"),
    m.signals.map((s) => s.key).join() + "|7|");
});
// 26.12.2026: Seite «Mein ETF»
const etfCode = html.slice(html.indexOf("const ETF_KEY ="), html.indexOf("// Kurve in zwei Farben"));
const E = vm.runInNewContext(`const isNum = Number.isFinite; let longCharts = null; const fmt = (v, d = 0) => v.toFixed(d);` + etfCode + "({ etfPnl, etfStats, etfSum, etfPriceAt, etfTax, etfClean, etfMerge, signed, ETF_TAX })", {});
const B = [{ d: "2025-05-05", n: 10, p: 100 }, { d: "2025-09-01", n: 5, p: 120 }];
test("Mein ETF: Plus/Minus mit Gebühr", () => { const s = E.etfSum(B, 110); return expect([s.n, s.paid, s.value, s.gain].join(), "15,1606,1650,44"); });
test("Mein ETF: Kurs am Wochenende ist der letzte davor, zu alt gibt nichts", () => { const r = [["2026-01-02", 150]]; return expect([E.etfPriceAt(r, "2026-01-02").exact, E.etfPriceAt(r, "2026-01-04").price, E.etfPriceAt(r, "2026-01-04").exact, E.etfPriceAt(r, "2026-01-20"), E.etfPriceAt(r, "2025-12-31")].join("|"), "true|150|false||"); });
test("Mein ETF: Steuer zählt Anteile am 30. Juni und 31. Dezember", () => { const x = E.etfTax(B, 2025, 999); return expect([x.n, x.end, x.income.toFixed(2), x.value.toFixed(2), x.est].join(), "10,15,17.73,2028.75,false"); });
test("Mein ETF: ohne amtliche Zahl Schätzung, kein Ertrag bei Kauf nach dem Stichtag", () => { const x = E.etfTax([{ d: "2026-07-01", n: 4, p: 1 }], 2026, 150); return expect([x.n, x.income, x.value, x.est].join(), "0,0,600,true"); });
test("Mein ETF: Sicherung laden verdoppelt nichts, kaputte Einträge fallen weg", () => expect([E.etfMerge(B, B).length, E.etfMerge([], [...B, { d: "x", n: 1, p: 1 }, null]).length, E.etfMerge(B, [B[0], B[0]]).length, E.etfClean("Quatsch").length].join(), "2,2,3,0"));
const PR = [["2025-12-31", 100], ["2026-06-30", 120], ["2026-12-30", 130]], PB = [{ d: "2025-05-05", n: 10, p: 80 }, { d: "2026-06-30", n: 5, p: 120 }];
test("Statistik: laufendes Jahr zählt nur die Bewegung seit Neujahr", () => { const r = E.etfPnl(PB, PR, 130, "2025-12-31"); return expect([r.gain, r.pct.toFixed(2)].join(), "347,21.65"); });   // 1950 − 1000 − 603
test("Statistik: seit Einstieg gleich wie der grosse Betrag oben", () => { const r = E.etfPnl(PB, PR, 130, ""), s = E.etfSum(PB, 130); return expect([r.gain, r.pct.toFixed(6)].join(), [s.gain, s.pct.toFixed(6)].join()); });
test("Statistik: Kurs am Start fehlt → keine Zahl, Einstieg später → wie seit Einstieg", () => { const n = [{ d: "2026-06-30", n: 5, p: 120 }]; return expect([E.etfPnl(PB, PR, 130, "2025-10-01"), E.etfPnl(n, PR, 130, "2024-01-01").gain, E.etfPnl(n, PR, 130, "").gain].join("|"), "|47|47"); });
test("Statistik: drei Zeiträume mit ETF-Vergleich", () => expect(E.etfStats([PB[1]], PR, 130, "2026-12-30").map(([l, r, q]) => `${l} ${r.gain} ${q === null ? "–" : q.toFixed(1)}`).join("|"), "2026 47 30.0|1 Jahr 47 –|seit Einstieg 47 8.3"));
test("Mein ETF: gerundete Null ohne Vorzeichen", () => expect([E.signed(-0.04, 1), E.signed(-0.06, 1), E.signed(3)].join(), "0.0,−0.1,+3"));
test("Mein ETF: Aussichten ergeben je 100 %", () => { const o = vm.runInNewContext(`(${html.match(/const ETF_ODDS = (\{.*\});/)[1]})`); return expect(Object.values(o).map(([a]) => a.reduce((x, y) => x + y)).join(), "100,100,100,100,100"); });
const TT = vm.runInNewContext(`const isNum = Number.isFinite;` + html.slice(html.indexOf("function twoTone("), html.indexOf("function etfChart(")) + "({ twoTone, spread })", {});
test("Zweifarbige Kurve: Wechsel genau am Schnittpunkt", () => expect(JSON.stringify(TT.twoTone([[0, 12, 10], [10, 8, 10], [20, 7, 10]]).map((g) => [g.up, g.pts.map((p) => p.slice(0, 2))])), "[[true,[[0,12],[5,10]]],[false,[[5,10],[10,8],[20,7]]]]"));
test("Zweifarbige Kurve: ohne Vergleichswert keine Farbe", () => expect(TT.twoTone([[0, 1, null], [1, 2, 1]]).length, 1));
test("Chart-Beschriftungen überdecken sich nie", () => { const a = TT.spread([{ y: 98 }, { y: 101 }, { y: 103 }, { y: 95 }], 100, 15).map((l) => l.at).concat(100).sort((p, q) => p - q); return expect(a.slice(1).every((v, i) => v - a[i] >= 15), true); });
const OW = vm.runInNewContext("(" + html.slice(html.indexOf("function oddsWord("), html.indexOf("const ODDS_TEXT")) + ")", {});
test("Aussicht: gleich, besser oder schlechter", () => expect([OW([35, 49, 16], [34, 50, 16]), OW([45, 45, 10], [34, 50, 16]), OW([39, 33, 28], [34, 50, 16])].join(), "gleich,hoch,runter"));
const KI = vm.runInNewContext("(fmt) => " + html.match(/const kilo = (.*);/)[1], {})((v, d = 0) => v.toFixed(d));
test("Beträge kurz: Grenzen bei 1000, 100k und 1 Mio", () => expect([355, 999.4, 999.6, 1271, 99949, 99950, 110250, 999499, 999500, 1260000].map(KI).join("|").replace(/\u00a0/g, " "), "355|999|1.0k|1.3k|99.9k|100k|110k|999k|1.00 Mio|1.26 Mio"));
test("Dezimalpunkt: Zahlen, Prozent und Gemini-Texte", () => { const f = vm.runInNewContext("const isNum = Number.isFinite;" + html.slice(html.indexOf("const fmt = "), html.indexOf(";", html.indexOf("const fmtPct = ")) + 1) + html.match(/^const dotNumbers = .*;/m)[0] + "({ fmt, fmtPct, dotNumbers })", {});
  return expect([f.fmt(1271.5, 2), f.fmtPct(-2.64), f.dotNumbers("VIX 14,8 am 3. Oktober, 2,6 % und 1, 2 oder 3")].join("|").replace(/[\u2019']/g, "'"), "1'271.50|−2.6 %|VIX 14.8 am 3. Oktober, 2.6 % und 1, 2 oder 3"); });
test("30.12.2026: Start auf der Marktseite, ETF dahinter, Tabs für beide nur einmal", () => expect([/id="etfSheet"[^>]*hidden/.test(html), /id="front" hidden/.test(html), html.split('id="tabsCard"').length - 1, /MAIN_PAGES = \["markt", "etf", "raketen"\], HOME = MAIN_PAGES\[0\]/.test(html)].join(), "true,false,1,true"));
test("30.12.2026: Alle Charts starten mit 6 Monaten, nichts wird gemerkt", () => expect([/phaseRange: "6M",/.test(html), /chartRange: "6M",/.test(html), /edit: null, range: 182,/.test(html), /etfUi\.range = ETF_RANGES\[1\]\[1\]/.test(html), /RANGE_START = "6M"/.test(html), /storage\.(phase|chart)Range/.test(html)].join(), "true,true,true,true,true,false"));
test("07.12.2026: Ölpreis-Absturz ist rot", () => expect(row(C.buildModel(market({ quotes: { oil: { value: 30, avg1y: 60 } } })), "Öl").level, "red"));
test("Angezeigte Zahl und Farbe passen (Put/Call 0,797 zeigt 0,80)", () => { const r = row(C.buildModel(market({ putCall: 0.797 })), "Put/Call"); return expect(`${r.value} ${r.level}`, "0.80 red"); });
test("Angezeigte Zahl und Farbe passen (Angst & Gier 44.6 zeigt 45)", () => { const r = row(C.buildModel(market({ fearGreed: 44.6 })), "Angst"); return expect(`${r.value} ${r.level}`, "45 / 100 green"); });
test("Extreme Gier ist gelb, extreme Angst rot", () => expect([80, 20].map((v) => row(C.buildModel(market({ fearGreed: v })), "Angst").level).join(), "yellow,red"));

// Kaufplan
const act = (phase, date, extra = null) => ({ phase, date, extra, drawdownPct: -8 });
// ctx = Pyramide (15.12.2026, Begriffe 22.12.2026): basis solide | angespannt | Krise, mood, er = Erholungs-Radar, etf = VWRA (Zusatztranchen ab 23.12.2026)
const etf = (drop, date = "2027-01-20", o = {}) => ({ price: 200 * (1 - drop / 100), high: 200, highDate: "2026-10-06", date, chart: [], ...o });
const OK = { basis: "angespannt", mood: "nervös" }, SICK = { basis: "Krise", mood: "Panik" };
const CALM = { basis: "solide", mood: "ruhig" };
const plan = (phase, today, ack, ctx = OK) => { const p = C.buyPlan(act(phase, today), ack, today, ctx); return [p.title, p.amount, p.words?.join(" ") || "-", p.pulse ? p.wordKind : "ruhig", p.pulse ? C.buyButtons(p, ack, today).join("+") : "-"].join("|"); };
test("Ostern 2027 und 2030", () => expect([C.easterSunday(2027), C.easterSunday(2030)].join(), "2027-03-28,2030-04-21"));
test("Kauftag: 24. des Vormonats, Wochenende und Feiertage verschieben, Januar 2027 am 5.", () => expect(["2027-01", "2027-02", "2027-03", "2027-05", "2028-01", "2030-06"].map(C.buyDay).join(), "2027-01-05,2027-01-25,2027-02-24,2027-04-26,2027-12-27,2030-05-24"));
test("30.12.2026: jeder Tag 2027/28 kennt genau den nächsten Kauftag, nie einer übersprungen", () => { const seen = [];
  for (let d = "2026-12-30"; d < "2028-12-31"; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) {
    const p = C.buyPlan(act("HOCH", d), null, d);
    if (p.next <= d || (seen.length && p.next < seen.at(-1))) return `${d}: nächster Kauf ${p.next}`;
    if (p.next !== seen.at(-1)) seen.push(p.next);
  }
  return expect(`${seen.length}|${seen.slice(0, 4).join()}`, "26|2027-01-05,2027-01-25,2027-02-24,2027-03-24"); });
test("Vor dem Start (Dezember 2026) ist alles ruhig", () => expect(plan("ABSTIEG", "2026-12-07", null, SICK), "PLAN LÄUFT|Heute: nichts tun|-|ruhig|-"));
test("3 Tage vorher: Countdown ohne Pulsieren", () => expect(plan("HOCH", "2027-01-02", null), "PLAN LÄUFT|Heute: nichts tun|NÄCHSTER KAUF in 3 Tagen|ruhig|-"));
test("1 Tag vorher: Einzahl", () => expect(plan("HOCH", "2027-01-04", null).split("|")[2], "NÄCHSTER KAUF in 1 Tag"));
test("Kauftag: grün", () => expect(plan("HOCH", "2027-01-05", null), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|yes+no"));
test("Kauftag verpasst: blinkt weiter", () => expect(plan("HOCH", "2027-01-20", null), "JETZT KAUFEN|1 Tranche|JETZT KAUFEN 1 Tranche|buy|yes+no"));
test("22.12.2026: Kauftag in der Krise: Monatstranche kaufen, grün", () => expect(plan("CRASH", "2027-01-05", null, SICK), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|yes+no"));
test("22.12.2026: Krise ohne Kauftag: gelber Rahmen, nichts tun", () => { const p = C.buyPlan(act("CRASH", "2027-01-20"), { month: "2027-01" }, "2027-01-20", SICK); return expect(`${p.title}|${p.amount}|${p.kind}|${p.pulse}`, "PLAN LÄUFT|Heute: nichts tun|hold|false"); });
test("22.12.2026: Nie HALTEN, auch nicht in der Krise", () => ["2027-01-05", "2027-01-20"].some((d) => /HALTEN/.test(plan("CRASH", d, null, SICK))) ? "HALTEN" : "");
test("15.12.2026: Kauftag im Abstieg, Fundament angeschlagen: Plan läuft", () => expect(plan("ABSTIEG", "2027-01-05", null), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|yes+no"));
test("Quittiert: ruhig bis zum nächsten Termin", () => expect(plan("HOCH", "2027-01-05", { month: "2027-01" }), "PLAN LÄUFT|Heute: nichts tun|-|ruhig|-"));
test("Nächster Monat meldet sich wieder", () => expect(plan("HOCH", "2027-01-25", { month: "2027-01" }).split("|")[2], "HEUTE KAUFEN 1 Tranche"));
// 23.12.2026: Zusatztranchen in 5-%-Stufen unter dem Hoch
const J = { month: "2027-01" }, D = "2027-01-20";
const dip = (drop, ack = J, day = D, o = {}, c = OK) => C.buyPlan(act("ABSTIEG", day), ack, day, { ...c, etf: etf(drop, day, o) });
// 27.12.2026: Tranchen-Zeile auf der ETF-Seite, gleiche Regel wie im Tab Action
const EA = vm.runInNewContext("(function (isTradingDay, buyDay, daysBetween, fmt) {" + html.slice(html.indexOf("function etfAction("), html.indexOf("function etfForm(")) + "return { etfAction, etfCounts }; })", {})((d) => ![0, 6].includes(new Date(d).getUTCDay()), C.buyDay, (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5), (v, d = 0) => v.toFixed(d));
const eRow = (p, today) => { const a = EA.etfAction({ ...p, today }); return `${a.buy}|${a.text}|${a.info.join("|")}`.replace(/\u00a0/g, " "); };
test("Tranchen-Zeile: nichts fällig", () => expect(eRow(dip(3, null, "2026-12-29"), "2026-12-29"), "false|Heute: nichts tun|Tranche in 7 Tagen|1 extra bei 190.00"));
test("Tranchen-Zeile: Kauftag", () => expect(eRow(dip(3, null, "2027-01-05"), "2027-01-05"), "true|Kaufen: 1 Tranche|Monatstranche|eintragen ›"));
test("Tranchen-Zeile: Extra-Tranche", () => expect(eRow(dip(6), D), "true|Extra kaufen: 1 Tranche|ETF −6.0 %|eintragen ›"));
test("Tranchen-Zeile: Kauftag und zwei Stufen", () => expect(eRow(dip(11, null, "2027-01-05"), "2027-01-05"), "true|Kaufen: 4 Tranchen|davon 3 extra, ETF −11.0 %|eintragen ›"));
test("Tranchen-Zeile: am Wochenende Börse zu", () => expect(eRow(dip(6, J, "2027-01-23"), "2027-01-23").split("|")[3], "Börse heute zu"));
test("Tranchen-Zeile: ohne Daten kein Kaufhinweis", () => expect(eRow(C.buyPlan(null, null, "2027-01-05"), "2027-01-05"), "false|Kaufplan|Börsendaten fehlen"));
test("Eintrag quittiert nur frische Käufe", () => { const p = { ...dip(3, null, "2027-01-07"), today: "2027-01-07" }, q = { ...dip(6), today: D }, n = { ...dip(3), today: D };
  return expect([EA.etfCounts(p, "2027-01-05"), EA.etfCounts(p, "2027-01-04"), EA.etfCounts(p, "2026-09-07"), EA.etfCounts(q, "2027-01-19"), EA.etfCounts(q, "2027-01-05"), EA.etfCounts(n, D)].join(), "true,false,false,true,false,false"); });
const say = (p) => `${p.title}|${p.amount}`;
const ans = (drop, ack, yes, day = D, o) => C.buyAnswer(dip(drop, ack, day, o), ack, yes, day);
test("Stufen: Anzahl Tranchen je Rückgang, ohne Untergrenze", () => expect([0, 3, 4.99, 5, 9.99, 10, 15, 57].map((x) => dip(x).extra).join(), "0,0,0,1,1,3,6,38"));
test("30.12.2026: Käufe wachsen mit: 1, 2, 3, 4 Tranchen, darunter je 4", () => { let k = J; const n = [5, 10, 15, 20, 25, 30].map((x) => { const e = dip(x, k).extra; k = ans(x, k, true); return e; }); return expect(n.join(), "1,2,3,4,4,4"); });
test("30.12.2026: Text nennt Stufe und Anzahl der nächsten Tranchen", () => { const k = ans(6, J, true), p = dip(11, k); return expect([p.extra, /Stufe −10 % offen\. Nächste Stufe: 170(\.00)? CHF \(−15 %, 3 Tranchen\)/.test(C.actionReason(p, p.ctx))].join(), "2,true"); });
test("Stufe −5 %: grün, 1 Tranche extra", () => expect(`${say(dip(6.5))}|${dip(6.5).words.join(" ")}|${dip(6.5).pulse}`, "HEUTE ZUKAUFEN|1 Tranche extra|ZUKAUFEN 1 Tranche extra|true"));
test("Auslöser 23.12.2026: Erholungs-Radar grün, Nervosität oder Bollinger lösen nichts mehr aus", () => expect(
  [{ ...OK, er: "green" }, { ...SICK, er: "green" }, { basis: "solide", mood: "Panik", turn: true }].map((c) => dip(3, J, D, {}, c).extra).join(), "0,0,0"));
test("Stufe gilt bei jedem Fundament", () => expect([OK, SICK, CALM].map((c) => dip(6, J, D, {}, c).extra).join(), "1,1,1"));
test("Gekauft: ruhig bis zur nächsten Stufe", () => { const k = ans(6, J, true); return expect([6, 9, 3, 6, 10.5, 16].map((x) => dip(x, k).extra).join(), "0,0,0,0,2,5"); });
test("Nicht gekauft: ruhig, bei der nächsten Stufe 3 Tranchen", () => { const k = ans(6, J, false); return expect([6, 9, 10.5].map((x) => dip(x, k).extra).join(), "0,0,3"); });
test("Nicht gekauft: Kurs erholt sich und fällt wieder: Meldung kommt erneut", () => { const k = ans(6, J, false);
  return expect([[["2027-01-21", 192]], [["2027-01-21", 189]], []].map((chart) => dip(6, k, "2027-01-22", { chart }).extra).join(), "1,0,0"); });
test("Nicht gekauft bei −11 %, Erholung auf −6 %: ruhig, erst unter −10 % wieder", () => { const k = ans(11, J, false), o = { chart: [["2027-01-21", 188]] };
  return expect([dip(6, k, "2027-01-22", o).extra, dip(11, k, "2027-01-22", o).extra].join(), "0,3"); });
test("Neues Hoch setzt die Stufen zurück", () => { const k = ans(11, J, true); return expect([dip(6, k).extra, dip(6, k, D, { highDate: "2027-01-10" }).extra].join(), "0,1"); });
test("Vertippt: Gekauft → Nicht gekauft holt die Meldung zurück", () => { const k = ans(6, J, true), z = C.buyAnswer(dip(6, k), k, false, D);
  return expect([C.buyButtons(dip(6, k), k, D).join(), dip(6, z).extra, C.buyButtons(dip(6, z), z, D).join("+")].join("|"), "no|1|yes+no"); });
test("Vertippt: Nicht gekauft → Gekauft", () => { const k = ans(6, J, false), z = C.buyAnswer(dip(6, k), k, true, D);
  return expect([C.buyButtons(dip(6, k), k, D).join(), z.steps.bought, dip(6, z).extra, dip(10.5, z).extra].join("|"), "yes|1|0|2"); });
test("Ausgelassene Stufe lässt sich Tage später noch als gekauft melden", () => { const k = ans(6, J, false), d = "2027-01-21", z = C.buyAnswer(dip(7, k, d), k, true, d);
  return expect([C.buyButtons(dip(7, k, d), k, d).join(), z.steps.bought, C.buyButtons(dip(7, z, "2027-01-22"), z, "2027-01-22").join()].join("|"), "yes|1|"); });
test("Kauftag mit Stufe: Tranchen zusammengezählt, eine Antwort für beides", () => { const d = "2027-01-05", p = dip(6, null, d), k = C.buyAnswer(p, null, true, d);
  return expect(`${say(p)}|${k.month}|${k.steps.bought}`, "HEUTE ZUKAUFEN|2 Tranchen|2027-01|1"); });
test("Kauftag Nicht gekauft: Monat ausgelassen, nächster Monat meldet sich", () => { const d = "2027-01-05", k = C.buyAnswer(dip(1, null, d), null, false, d);
  return expect([dip(1, k, d).due, C.buyButtons(dip(1, k, d), k, d).join(), dip(1, k, "2027-02-05").due].join(), "false,yes,true"); });
test("Alte Quittung (extra pro Monat) stört nicht", () => expect(dip(6, { month: "2027-01", extra: "2027-01" }).extra, 1));
test("ETF-Kurs fehlt, veraltet oder alt: keine Zusatztranche und ehrlicher Text", () => [{ stale: true }, { date: "2027-01-01" }, { high: null }].some((o) => { const p = dip(20, J, D, o); return p.extra || !/nicht geprüft/.test(C.actionReason(p, p.ctx)); }) ? "Signal" : "");
test("Börse zu: ohne HEUTE", () => expect(dip(6, J, "2027-01-23").title, "ZUKAUFEN"));
test("Texte: Kaufgrenze auf den Rappen, wie im echten Fall", () => { const o = { price: 157.56, high: 162.38 }, p = dip(0, J, D, o);
  return expect([/Keine Zusatztranche: ETF 3\.0 % unter dem Hoch\. Nächste Stufe: 154\.26 CHF \(−5 %, 1 Tranche\)/.test(C.actionReason(p, p.ctx)), dip(0, J, D, { ...o, price: 154.26 }).extra, dip(0, J, D, { ...o, price: 154.27 }).extra].join(), "true,1,0"); });
test("15.12.2026: Ohne fälligen Kauf nie \"KAUFEN\" und nichts gefüllt", () => { const p = C.buyPlan(act("HOCH", "2026-12-15"), { month: "2026-12" }, "2026-12-15", CALM); return p.pulse || /KAUFEN/.test(p.title) ? `${p.title} ${p.pulse}` : expect(`${p.title}|${p.amount}`, "KAUFLAGE GUT|Heute: nichts tun"); });
test("Fehlende oder veraltete Daten: kein Kaufsignal", () => [C.buyPlan(null, null, "2027-01-05"), C.buyPlan(act("HOCH", "2026-12-20"), null, "2027-01-05")].some((p) => p.pulse || p.kind !== "none") ? "Signal ohne Daten" : "");
test("Nie Verkaufen empfehlen", () => ["HOCH", "ABSTIEG", "CRASH", "ERHOLUNG"].some((p) => !C.buyReason(act(p, "2027-01-05")).includes("Nicht verkaufen")) ? "fehlt" : "");

// Fazit: Zahlen gegen News
const okText = "Die Börse gab nach, die Nachrichten nennen Sorgen um Technologiefirmen [1]. || Das Cockpit zeigt ein mittleres Risiko. || Sonst fällt nichts weiter auf. || Wichtig ist, ob die Anleger ruhig bleiben.";
const facts = { cockpit: "VIX 23,5", titles: "Yields top 18%" };
const answer = (o = {}) => `TON: aktien=SCHLECHT, breite=KEINE, zinsen=NEUTRAL, kredit=KEINE\nEINSTEIGER: ${o.e || okText}\nERFAHREN: ${o.f || okText}\nPROFI: ${o.p || okText}`;
const parse = (o) => { try { return C.parseFazit(answer(o), facts, 12).sources.join(); } catch (e) { return e.invalid ? "verworfen" : e.message; } };
test("Fazit: gute Antwort wird gelesen", () => expect(parse({ p: okText + " Auch Kredite leiden [2, 3]." }), "1,2,3"));
test("Fazit: bekannte Zahl erlaubt", () => expect(parse({ f: okText + " Der VIX liegt bei 23,5." }), "1"));
test("Fazit: Unbrauchbares wird verworfen", () => expect([{ f: okText + " Der VIX liegt bei 31,2." }, { p: okText + " Jetzt nachkaufen." }, { f: okText.replace("Cockpit", "Bild") }, { p: okText + " x".repeat(900) }, { f: okText + " text_check_needed" }, { e: "kurz" }, { f: okText + " Auch Kredite leiden [99]." }, { p: okText.replace(" [1]", "") }].map(parse).join(), Array(8).fill("verworfen").join()));
test("27.12.2026: Fachwort bei Einsteiger verwirft nichts mehr", () => expect(parse({ e: okText + " Der VIX steigt." }), "1"));
test("14.12.2026: Fazit hat genau 4 Abschnitte", () => expect([okText, okText.split(" || ").slice(0, 3).join(" || "), okText + " || Noch ein Satz zu viel."].map((e) => parse({ e })).join(), "1,verworfen,verworfen"));
const multi = "TON: aktien=SCHLECHT, breite=KEINE, zinsen=NEUTRAL, kredit=KEINE\n" + ["EINSTEIGER", "ERFAHREN", "PROFI"].map((k) => `${k}:\nWas passiert: ${okText.split(" || ").join("\n**Was passt:** ")}`).join("\n");
test("14.12.2026: Abschnitte auf mehreren Zeilen, mit Titeln oder einfachem | werden gelesen", () => expect([multi, answer({ e: okText.replace(/ \|\| /g, " | ") })].map((x) => C.parseFazit(x, facts, 12).texts.map((t) => t.length).join()).join(" "), "2,2,2 2,2,2"));
const lined = "TON: aktien=SCHLECHT, breite=KEINE, zinsen=NEUTRAL, kredit=KEINE\n" + ["EINSTEIGER", "ERFAHREN", "PROFI"].map((k) => okText.split(" || ").map((x, i) => `${k} ${i + 1}: ${x}`).join("\n")).join("\n");
// 23.12.2026: Elliott-Wellen entfernt. Auslöser: "Überhitzt" bei Angst & Gier 49 und Marktbreite 49 (Welle A → B)
const mood = (fearGreed, breadth, vix, extra = {}) => C.buildModel({ ...market({ fearGreed, breadth, vix }), ...extra }).diag;
test("23.12.2026: Angst & Gier 49 ist nicht überhitzt, auch wenn market.json noch Welle B oder 5 enthält", () =>
  ["B", "W5"].map((code) => mood(49, 49, 17.3, { wave: { code } })).filter((d) => d.parts[0].word !== "ruhig" || d.title === "Überhitzt").map((d) => d.title).join());
test("23.12.2026: Grenzen für Panik, Überhitzt und dünne Basis", () => expect(
  [[29, 50, 28], [29, 50, 28.1], [30, 50, 28.1], [75, 50, 15], [76, 50, 15], [50, 34, 15], [50, 35, 15], [35, 34, 15], [34, 34, 15]].map((x) => mood(...x).parts[0].word).join(),
  "nervös,Panik,nervös,ruhig,überhitzt,dünn getragen,ruhig,dünn getragen,ruhig"));
test("23.12.2026: Dünne Basis hat eigenen Titel", () => expect(mood(50, 30, 15).title, "Dünne Basis"));
test("23.12.2026: Keine Elliott-Welle mehr in Berechnung und Anzeige", () => /detectPhase|PHASE_STATUS|m\.wave|Welle [1-5ABC]\b/.exec(html)?.[0] || "");
test("14.12.2026: eine Zeile je Abschnitt wird gelesen", () => expect(C.parseFazit(lined, facts, 12).texts.map((t) => t[1]).join("|"), Array(3).fill("Wichtig ist, ob die Anleger ruhig bleiben.").join("|")));
test("14.12.2026: 4 Sätze am Stück werden aufgeteilt, 5 nicht", () => expect([okText.replace(/ \|\| /g, " "), okText.replace(/ \|\| /g, " ") + " Noch ein Satz."].map((e) => parse({ e })).join(), "1,verworfen"));
test("14.12.2026: Abschnitte bleiben getrennt", () => expect(C.parseFazit(answer(), facts, 12).texts[1].join("|"), "Sonst fällt nichts weiter auf.|Wichtig ist, ob die Anleger ruhig bleiben."));
test("Fazit: Müll ohne Zeilenformat wird verworfen", () => { try { C.parseFazit("Trend continuation. High volume.", facts, 5); return "angenommen"; } catch (e) { return e.invalid ? "" : e.message; } });
const answerOf = (x) => { try { const r = C.parseAnswer(x, facts, 5, "Was heisst ein VIX über 30?"); return `${r.general}:${r.refs.join()}`; } catch (e) { return e.invalid ? "verworfen" : e.message; } };
test("Frage: Marktantwort nur mit bekannten Zahlen und Quellen", () => expect(["ART: MARKT\nANTWORT: Der VIX ist bei 23,5 [2].", "ART: MARKT\nANTWORT: Unter 30.", "ART: MARKT\nANTWORT: Der VIX ist bei 41,2.", "ART: MARKT\nANTWORT: Krise [9].", "ART: ALLGEMEIN\nANTWORT: Ein ETF ist ein Fonds.", "irgendwas"].map(answerOf).join("|"), "false:2|false:|verworfen|verworfen|true:|verworfen"));
// 27.12.2026: gleiche Zahl in anderer Schreibweise und heutiges Datum sind keine erfundenen Zahlen
const f27 = { cockpit: "Kredit 3.50 %, S&P 500 7’431, Vortag 7'102", titles: "", dates: "27.12.\n24.12.", year: "2026" };
const fact = (x) => { try { return C.checkFacts(x, f27, 5).text; } catch (e) { return e.invalid ? "verworfen" : e.message; } };
test("Zahlen: Schreibweise egal, Wert zählt", () => expect(["3.5 %", "3,5 %", "3,50 %", "7431", "7'431", "7,431"].map(fact).join("|"), "3.5 %|3.5 %|3.50 %|7431|7'431|7'431"));
test("Zahlen: bekannte Daten erlaubt", () => expect(["am 27. Dezember 2026", "am 24.12.", "Ende 2026"].map(fact).join("|"), "am 27. Dezember 2026|am 24.12.|Ende 2026"));
test("Zahlen: erfundene bleiben verworfen", () => expect(["3.6 %", "743", "431", "7'432", "am 23. Dezember", "am 27. Dezember 2025", "VIX 27", "27 %", "24.12 %"].map(fact).join(), Array(9).fill("verworfen").join()));
test("Fazit: Fehler in unsichtbaren Abschnitten verwerfen nichts", () => expect(parse({ e: okText.replace("Die Börse", "Der VIX stieg um 99 %, die Börse") }), "1"));
test("Gemini: wenig Denken, mit Ausweg bei HTTP 400", () => /thinkingLevel: "low"/.test(html) && /err\?\.status === 400 && \/thinking\/i/.test(html) ? "" : "fehlt");
test("Gemini: abgeschnitten, Pause und Lampe", () => [/finishReason/, /await pause\(CONFIG\.retryPauseMs/, /setGeminiStatus\("cancel"\)/].filter((r) => !r.test(html)).join());
test("Vergleich News gegen Zahlen", () => expect([["SCHLECHT", "green"], ["SCHLECHT", "red"], ["GUT", "red"], ["KEINE", "red"], ["GUT", "green"], ["GUT", "none"]].map((x) => C.compareTopic(...x)).join(), "news,match,numbers,numbers,match,none"));
// 18.12.2026: Kursschub wird im Erholungs-Radar angezeigt, zählt aber nicht
const th = (pct, active, n = 1) => { const m = market({ erholung: er(n) }); m.phase = { code: "ruecksetzer", since: "2026-11-19", history: [["2026-11-19", "ruecksetzer"]], chart: [], thrust: { pct, active, target: 7735, signalDate: null } }; return C.buildModel(m); };
test("Kursschub: aktiv grün, Anstieg gelb, sonst rot", () => expect([[6.4, true], [2, false], [-2.8, false]].map(([p, a]) => row(th(p, a), "Kursschub").level).join(), "green,yellow,red"));
test("Kursschub ändert den Smiley Erholung nicht", () => expect([1, 2, 3].map((n) => th(6.4, true, n).erLevel).join(), "red,yellow,green"));
test("Indikatoren alphabetisch, S&P 500 und Bitcoin zuoberst", () => {
  const m = market(); m.action = { phase: "ABSTIEG", price: 7197, high: 7819, drawdownPct: -8, highDate: "2026-10-06" };
  const names = C.buildModel(m).groups.map((g) => g.rows.map((r) => r.name)), top = (n) => /^(S&P 500|Bitcoin)/.test(n);
  if (names[0][0] !== "S&P 500" || !names[1][0].startsWith("Bitcoin")) return `${names[0][0]}, ${names[1][0]}`;
  return names.map((n) => n.filter((x) => !top(x))).filter((n) => n.join() !== [...n].sort((x, y) => x.localeCompare(y, "de")).join()).join(" | ");
});
// 18.12.2026: Schutz misst Put/Call am eigenen 1-Jahres-Schnitt (grün darunter, rot ab 10 % darüber)
const pcDay = (value, avg1y) => { const m = market({ putCall: value }); m.sentiment.putCall.avg1y = avg1y; m.history = [day({ putCall: value }), day({ putCall: value })]; return C.buildModel(m); };
const schutz = (value, avg1y) => { const x = pcDay(value, avg1y).signals.find((z) => z.key === "Schutz"); return `${x.level} ${x.range}`; };
test("Schutz: unter dem Jahresschnitt grün", () => expect(schutz(0.75, 0.764), "green 0.76 - 0.84"));
test("Schutz: am Jahresschnitt gelb", () => expect(schutz(0.76, 0.764), "yellow 0.76 - 0.84"));
test("Schutz: 10 % darüber rot", () => expect(schutz(0.84, 0.764), "red 0.76 - 0.84"));
test("Schutz: ohne Jahresschnitt gelten die alten Grenzen", () => expect(schutz(0.7, null), "yellow 0.60 - 0.80"));
test("Schutz: Vortage mit demselben Schnitt, keine falsche Haltefrist", () => expect(pcDay(0.75, 0.764).overall, "green"));
test("Schutz: Prozent fällt, wenn Put/Call steigt", () => { const p = [0.6, 0.7, 0.8, 0.9, 1.1].map((v) => pcDay(v, 0.764).score.pct); return p.every((v, i) => !i || v <= p[i - 1]) && p[0] > p[4] ? "" : p.join(" "); });
test("Schutz: Erklärtext nennt die aktuellen Grenzen", () => { const t = row(pcDay(0.75, 0.764), "Put/Call").desc; return t.includes("0.76 - 0.84") && !/0\.6\b|0\.8\b/.test(t) ? "" : t; });
test("Kippt wenn: VIX 25 bei rotem Put/Call", () => expect(C.tippingPoint(C.buildModel(market({ vix: 23.5, putCall: 0.8, fearGreed: 32, fruehwarner: fw(2), below200: true }))), "Gesamt wird rot, wenn der VIX auf 25 steigt"));
test("Fazit-Anfrage auch ohne Daten möglich", () => C.fazitPrompt(C.buildModel({}), "heute").includes("undefined") ? "undefined im Text" : "");

test("09.12.2026: Marktbreite +0,14 % knapp, nicht grün", () => expect([0.14, -0.5, 2, -2, null].map((d) => C.fwSig({ diffPct: d, red: d < 0 })).join(), "yellow,yellow,green,red,green"));

// 10.12.2026: Prozent stufenlos statt in Sprüngen, Farbe unverändert
const pctOf = (o) => C.buildModel(market(o)).score.pct;
test("10.12.2026: Ampelfarbe hängt nicht von der Feinberechnung ab", () => none((m, o) => {
  const lv = Object.fromEntries(m.signals.map((x) => [x.key, x.level]));
  return C.overallScore(lv, o.below200, market(o).history).level !== m.overall;
}));
test("10.12.2026: Knapp rot ergibt mehr Prozent als tief rot", () => pctOf({ vix: 25.5, putCall: 0.82, fearGreed: 24, fruehwarner: fw(3) }) > pctOf({ vix: 40, putCall: 1.2, fearGreed: 5, fruehwarner: fw(3) }) ? "" : "gleich oder kleiner");
test("10.12.2026: Extreme Gier ergibt weniger Prozent als neutral", () => pctOf({ fearGreed: 90 }) < pctOf({ fearGreed: 50 }) ? "" : "nicht kleiner");
test("10.12.2026: Ruhiger Markt nicht automatisch 100 %", () => pctOf({ vix: 19.5, putCall: 0.59, fearGreed: 46 }) < 100 ? "" : "100 %");

if (fs.existsSync(dataPath)) {
  const m = C.buildModel(JSON.parse(fs.readFileSync(dataPath, "utf8")));
  test("Aktuelle Marktdaten ergeben eine Gesamtampel", () => m.overall === "none" ? "keine Farbe" : "");
  console.log(`        Aktuell: Gesamt ${m.overall} ${m.score.pct} % · Phase ${m.mphase?.code || "–"} · ${m.diag.title} (${m.diag.level}) ${m.score.reason}`);
}

// ── Marktphase (17.12.2026) ─────────────────────────────────
const PH = { code: "ruecksetzer", since: "2026-11-19", peak: 7819, low: 6344, fromPeakPct: -8, symbol: null, signals: [],
  history: [["2025-06-27", "aufwaerts"], ["2026-03-27", "ruecksetzer"], ["2026-04-13", "erholung"], ["2026-04-15", "aufwaerts"], ["2026-11-19", "ruecksetzer"]], historyFrom: "2023-10-10" };
test("Marktphase: Phase an einem Datum aus dem Verlauf", () => expect([C.phaseAt(PH, "2026-04-14"), C.phaseAt(PH, "2026-11-18"), C.phaseAt(PH, "2026-12-01"), C.phaseAt(PH, "2020-01-01"), C.phaseAt(null, "2026-01-01")].join(), "erholung,aufwaerts,ruecksetzer,,"));
test("Marktphase: Farben grün / gelb / rot / gelb, kein Blau", () => expect(["aufwaerts", "ruecksetzer", "abwaerts", "erholung"].map((k) => C.MPHASE[k].level).join(), "green,yellow,red,yellow"));
test("Marktphase: Datum lang und Dauer in Kalendertagen", () => expect(`${C.longDate("2026-11-19")} · ${C.daysSince("2026-11-19", "2026-12-17")}`, "19. Nov 2026 · 28"));
test("Marktphase: Smiley Phase ersetzt Welle, Score zählt Phase mit 0,5", () => {
  const mm = C.buildModel({ ...market(), phase: PH }), sig = mm.signals.find((x) => x.key === "Phase");
  return !sig ? "kein Smiley" : sig.level !== "yellow" ? sig.level : mm.signals.some((x) => x.key === "Welle") ? "Welle noch da"
    : C.SCORE_WEIGHTS.Phase !== 0.5 || "Welle" in C.SCORE_WEIGHTS ? "Gewicht" : sig.range !== "seit 19.11." ? sig.range : "";
});
test("Marktphase: Abwärtstrend senkt den Score, Aufwärtstrend nicht", () => {
  const up = C.buildModel({ ...market(), phase: { ...PH, code: "aufwaerts" } }).score.pct, down = C.buildModel({ ...market(), phase: { ...PH, code: "abwaerts" } }).score.pct;
  return down < up ? "" : `${down} vs ${up}`;
});
test("Marktphase: Vortage bekommen ihre Phase aus dem Verlauf", () => {
  const hist = [{ ...day(), date: "2026-11-18" }, { ...day(), date: "2026-11-19" }];
  C.buildModel({ ...market({ history: hist }), phase: PH });
  return hist.map((h) => h.mphase).join() === "aufwaerts,ruecksetzer" ? "" : hist.map((h) => h.mphase).join();
});
test("Marktphase: Lage-Text mit Datum, Dauer und Wetter", () => {
  const mm = C.buildModel({ ...market({ history: [{ ...day(), date: "2026-04-14" }] }), phase: { ...PH, code: "aufwaerts", symbol: "gewitter", signals: ["VIX steigt", "Credit Spreads steigen"] } });
  const it = C.lageItems(mm, 1).find((i) => i.head.startsWith("Marktphase"));
  return !it ? "kein Eintrag (Phase wechselte gestern)" : !/seit \d+\. \w+ 2026/.test(it.text) || !it.text.includes("Wetter: Gewitter (VIX steigt und Credit Spreads steigen)") ? it.text : "";
});
test("Marktphase: fehlt in market.json → Smiley ohne Farbe, kein Absturz", () => expect(C.buildModel(market()).signals.find((x) => x.key === "Phase").level, "none"));

// Erholungs-Radar: VIX-Sprung darf nicht gelb sein (Fall 10.12.2026: VIX 20,7 → 26,2)
const erM = (vix, vixPrev, fg, fgPrev, cr, crPrev) => ({ sentiment: { vix: { prev: vixPrev }, fearGreed: { prev: fgPrev } }, rates: { hySpread: { prev: crPrev } },
  erholung: { vixCurve: { vix, green: false }, fearTurn: { value: fg, green: false }, credit: { value: cr, green: false } } });
test("Erholung: VIX +26 % → rot", () => C.erLight("vixCurve", erM(26.2, 20.7)) === "red" ? "" : "nicht rot");
test("Erholung: VIX über 30 → rot", () => C.erLight("vixCurve", erM(31, 32)) === "red" ? "" : "nicht rot");
test("Erholung: VIX fällt, über Ziel → gelb", () => C.erLight("vixCurve", erM(26, 28)) === "yellow" ? "" : "nicht gelb");
test("Erholung: Angst fällt → rot, steigt → gelb", () => C.erLight("fearTurn", erM(0, 0, 24, 29)) === "red" && C.erLight("fearTurn", erM(0, 0, 24, 21)) === "yellow" ? "" : "falsch");
test("Erholung: Spreads steigen → rot, fallen → gelb", () => C.erLight("credit", erM(0, 0, 0, 0, 3.65, 3.6)) === "red" && C.erLight("credit", erM(0, 0, 0, 0, 3.6, 3.65)) === "yellow" ? "" : "falsch");
test("Erholung: erfüllt → grün, keine Daten → none", () => C.erLight("credit", { erholung: { credit: { green: true } } }) === "green" && C.erLight("credit", {}) === "none" ? "" : "falsch");

// 14.12.2026: Bitcoin als 4. Frühwarner (zählt nur mit Bestätigung durch VIX oder Angst & Gier)
const btc = (red, confirms = red ? 1 : 0) => ({ below: confirms > 0 || red, confirms, red, diffPct: -5 });
test("Frühwarner: ohne Bitcoin unverändert (2 rot = gelb)", () => expect(C.fruehwarnerLevel(fw(2)), "yellow"));
test("Frühwarner: 2 rot + Bitcoin bestätigt = rot", () => expect(C.fruehwarnerLevel({ ...fw(2), bitcoin: btc(true) }), "red"));
test("Frühwarner: 1 rot + Bitcoin bestätigt = gelb", () => expect(C.fruehwarnerLevel({ ...fw(1), bitcoin: btc(true) }), "yellow"));
test("Frühwarner: Bitcoin unbestätigt zählt nicht", () => expect(C.fruehwarnerLevel({ ...fw(1), bitcoin: { below: true, confirms: 0, red: false } }), "green"));
test("Frühwarner: nur Bitcoin vorhanden reicht nicht", () => expect(C.fruehwarnerLevel({ bitcoin: btc(true) }), "none"));
test("Bitcoin-Anzeige: grün / gelb / rot", () => expect([C.btcLight({ below: false, confirms: 0 }), C.btcLight({ below: true, confirms: 0 }),
  C.btcLight({ below: true, confirms: 1 }), C.btcLight({ below: true, confirms: 2 }), C.btcLight(null)].join(), "green,green,yellow,red,none"));
test("Smiley zeigt Bitcoin-Kurs statt Anzahl Signale", () => {
  const sg = (v) => C.buildModel(market({ quotes: { bitcoin: { value: v } }, fruehwarner: { ...fw(0), bitcoin: btc(false) } })).signals.find((x) => x.key === "Fruehwarner");
  return expect([46907, 105400, null].map((v) => `${sg(v).src} ${sg(v).btcValue}`).join(" / "), "Bitcoin 46.9k / Bitcoin 105k / 4 Signale ");
});
test("Bitcoin-Kurs hat die Farbe der 4. Ampel", () => {
  const lv = (b) => C.buildModel(market({ quotes: { bitcoin: { value: 46907 } }, fruehwarner: { ...fw(0), bitcoin: b } })).signals.find((x) => x.key === "Fruehwarner").btcLevel;
  return expect([lv(btc(false)), lv({ below: true, confirms: 1, red: true }), lv({ below: true, confirms: 2, red: true }), lv(undefined)].join(), "green,yellow,red,none");
});

// Blinken (14.12.2026): nur rot UND (heute neu rot ODER weiter schlechter); Erholung nie
const sig = (o, key) => C.buildModel(market(o)).signals.find((x) => x.key === key);
test("Blinken nur bei Rot", () => none((m) => m.signals.some((x) => x.alert && x.level !== "red")));
test("Erholung blinkt nie", () => none((m) => m.signals.find((x) => x.key === "Erholung").alert));
test("Frühwarner blinkt, wenn heute neu rot", () => expect(sig({ fruehwarner: fw(3), history: [day(), day()] }, "Fruehwarner").alert, true));
test("Frühwarner blinkt nicht, wenn schon gestern rot", () => expect(sig({ fruehwarner: fw(3), history: [day({ fruehwarner: fw(3) }), day({ fruehwarner: fw(3) })] }, "Fruehwarner").alert, false));
test("Puls blinkt bei Rot und steigendem VIX", () => expect(sig({ vix: 30 }, "Puls").alert, true));
test("Indikator-Wert blinkt nur bei Rot und Verschlechterung", () => {
  const m = C.buildModel(market({ vix: 30 }));
  return expect([row(m, "VIX").alert, row(m, "Angst & Gier").alert].join(), "true,false");
});

// Lagebild (14.12.2026): drei Fragen → ein Lagebild
const lage = (o, extra = {}) => C.buildModel({ ...market(o), ...extra }).diag;
const calm = { vix: 15, fearGreed: 50, putCall: 0.55 };
test("Lagebild: alles ruhig → Normal", () => expect(lage(calm).title, "Normal"));
test("Lagebild: nervös, Fundament stabil → Nervosität", () => expect(lage({ vix: 24, fearGreed: 35, putCall: 0.7 }).title, "Nervosität"));
// 24.12.2026: Risse erst bei deutlichem Signal; Lage und Action mit gleicher Antwort; Erholung ohne Rückschlag grün
test("Lagebild: nervös, Frühwarner gelb allein → keine Risse", () => expect(lage({ vix: 24, fearGreed: 35, fruehwarner: fw(2) }).title, "Nervosität"));
test("Lagebild: nervös, Frühwarner rot → Nervosität mit Rissen", () => expect(lage({ vix: 24, fearGreed: 35, fruehwarner: fw(3) }).title, "Nervosität mit Rissen"));
const fwCredit = (value) => ({ ...fw(0), credit: { red: true, value, sma50: 3.5 } });
test("Lagebild: Kredit knapp über Schnitt → stabil, ab 5 % → wackelt", () => expect([3.6, 3.75].map((v) =>
  C.buildModel(market({ fruehwarner: fwCredit(v) })).diag.parts[1].word).join(), "stabil,wackelt"));
test("Credit Spreads: über 50-Tage-Schnitt rot wie im Frühwarner", () => expect(row(C.buildModel(market({ fruehwarner: fwCredit(3.6) })), "Credit").level, "red"));
test("Lage und Action: gleiche Antwort zum Fundament", () => expect([3.6, 3.75].map((v) =>
  C.actionContext(C.buildModel(market({ fruehwarner: fwCredit(v) }))).basis).join(), "solide,angespannt"));
const erSmiley = (code, pct) => { const m = market({ erholung: er(1) }); m.phase = { code, since: "2026-12-01", fromPeakPct: pct, history: [["2026-12-01", code]] };
  return C.buildModel(m).signals.find((x) => x.key === "Erholung").level; };
test("Erholung: Aufwärtstrend nahe Hoch → grün, sonst Radar", () => expect([erSmiley("aufwaerts", -1), erSmiley("aufwaerts", -6), erSmiley("ruecksetzer", -1)].join(), "green,red,red"));
test("Lagebild: nie Normal in Gelb", () => { const d = lage({ fruehwarner: fw(2), below200: true }); return d.level === "yellow" && d.title === "Normal" ? "Normal in Gelb" : ""; });
test("Lagebild: Rezessionssignal → Bärenmarkt-Gefahr", () => expect(lage({ vix: 24, fearGreed: 35 }, { macro: { sahm: { value: 0.6 } } }).title, "Bärenmarkt-Gefahr"));
test("Lagebild: Finanzstress über 1 → Bärenmarkt-Gefahr", () => expect(lage({ vix: 24, fearGreed: 35 }, { macro: { stress: { value: 1.2 } } }).title, "Bärenmarkt-Gefahr"));
test("Lagebild: ruhige Börse, Zinskurve invertiert → Ruhe mit Rissen", () => expect(lage(calm, { rates: { yieldCurve: { value: -0.3 }, hySpread: { value: 3, prev: 3 } } }).title, "Ruhe mit Rissen"));
test("Lagebild hat immer drei Fragen, wenn Daten da sind", () => none((m) => m.diag.level !== "none" && m.diag.parts.length !== 3));

// Tab Lage: nur auffällige Smileys (15.12.2026)
const heads = (o, style = 1) => C.lageItems(C.buildModel(market(o)), style).map((i) => i.head).join("|");
test("Lage: ruhiger Markt → keine besonderen Signale", () => expect(heads(calm).split("|")[0], "Smileys"));
test("Lage: Stimmung heute neu rot wird genannt", () => heads({ fearGreed: 20 }).includes("Stimmung, heute neu rot") ? "" : heads({ fearGreed: 20 }));
test("Lage: rote Erholung wird nie genannt", () => none((m) => C.lageItems(m, 1).some((i) => i.head === "Erholung") && m.erLevel === "red"));
test("Lage: Texte ohne undefined oder NaN", () => none((m) => [0, 1, 2].some((st) => C.lageItems(m, st).some((i) => /undefined|NaN/.test(i.head + i.text)))));

// Geteilte Kaufpunkte (28.12.2026): öffentliche Datei, darf keine Rückschlüsse auf Beträge zulassen
const PT = vm.runInNewContext("(" + html.slice(html.indexOf("function etfPoints("), html.indexOf("function etfLoadShared(")) + ")", {});
test("Kaufpunkte: Stückzahl und Beträge fallen weg, sortiert nach Datum", () => expect(JSON.stringify(PT([{ d: "2026-12-03", p: 157, t: "v", n: 5 }, { d: "2026-08-06", p: 155, t: "k", n: 10, paid: 1550 }, { d: "x", p: 1, t: "k" }])), '[{"d":"2026-08-06","p":155,"t":"k"},{"d":"2026-12-03","p":157,"t":"v"}]'));
test("Kaufpunkte: Datei data/trades.json enthält nur Datum, Art und Kurs", () => { const v = JSON.parse(fs.readFileSync(path.join(base, "data/trades.json"), "utf8")); return Array.isArray(v) && v.every((b) => Object.keys(b).sort().join() === "d,p,t") && PT(v).length === v.length ? "" : "falsches Format"; });

// Crash-Links (28.12.2026): jedes Stichwort hat genau eine Wikipedia-Adresse
const CE = vm.runInNewContext(html.slice(html.indexOf("const CRASH_EVENTS = ["), html.indexOf("const crashEvent =")) + ";CRASH_EVENTS", {});
test("Crashs: jeder hat einen Wikipedia-Artikel", () => CE.length === 4 && CE.every((c) => c.length === 5 && /^[\w#:~=%-]+$/.test(c[4])) ? "" : "Adresse fehlt");

// Kursraketen (29.12.2026): Börsenkalender und Zeitstrahl
const RK = vm.runInNewContext(`${read("js/logik.js")}\n${read("js/raketen.js").replace(/^\$\("raketenSheet"\)[\s\S]*$/m, "")}\n;({ rkUsHolidays, rkYear, rkYears, rkSum, rkShape, rkTone, rkMoves, rkLegend, rkHidden, rkGrowth, rkTrend, rkTrade, rkTest, rkChart, rkField, rkQuad, rkSorted, rkSwing, rkSwingSvg, rkScore })`, { Intl, Date, console, document: { getElementById: () => null }, localStorage: { getItem: () => null, setItem() {} }, location: { search: "" }, URLSearchParams });
test("Kursraketen: US-Feiertage 2026 bis 2028 wie von der NYSE publiziert", () => expect([2026, 2027, 2028].map((y) => Object.keys(RK.rkUsHolidays(y)).sort().map((d) => d.slice(5)).join()).join("|"),
  "01-01,01-19,02-16,04-03,05-25,06-19,07-03,09-07,11-26,12-25|01-01,01-18,02-15,03-26,05-31,06-18,07-05,09-06,11-25,12-24|01-17,02-21,04-14,05-29,06-19,07-04,09-04,11-23,12-25"));
test("Kursraketen: Tage 2026 je Filter", () => expect(["all", "six", "us", "max"].map((f) => RK.rkSum(RK.rkYear(2026), f)).join("|"), "365 Tage|251 Tage offen|251 Tage offen|245 gemeinsame Börsentage in 52 Wochen"));
test("Kursraketen: neues Jahr kommt am 1. Januar dazu", () => expect([RK.rkYears("2026-12-31"), RK.rkYears("2027-01-01")].join("|"), "2026|2027,2026"));
test("Kursraketen: jedes Jahr bis 2040 vollständig", () => { for (let y = 2026; y <= 2040; y++) { const n = RK.rkYear(y).flatMap((w) => w.days).filter(Boolean).length; if (n !== (y % 4 ? 365 : 366)) return `${y}: ${n} Tage`; } return ""; });
test("Kursraketen: Kalenderwochen am Jahreswechsel", () => expect([2026, 2027, 2028].map((y) => { const w = RK.rkYear(y); return [w[0].kw, w[1].kw, w.at(-1).kw].join(); }).join("|"), "1,2,53|53,1,52|52,1,52"));
test("Kursraketen: Rechteck am ersten und letzten gemeinsamen Tag, Ostermontag ist ein Strich", () => { const w = RK.rkYear(2026).find((q) => q.days[0]?.d === "2026-04-06"); return expect(w.days.map((x) => RK.rkShape(x, w.days, "max")).join(), "flat,edge,,,edge,flat,flat"); });
const RKJ = JSON.parse(fs.readFileSync(path.join(base, "data/raketen.json"), "utf8")), RKD = { six: RK.rkMoves(RKJ.basisindex), us: RK.rkMoves(RKJ.us) };
test("Kursraketen: Plus und Minus, Ausschüttung zählt mit", () => expect(JSON.stringify(RK.rkMoves({ schlusskurse: { 2025: { "2025-12-30": 100 }, 2026: { "2026-01-05": 101, "2026-01-06": 101, "2026-01-07": 100.5, "2026-01-08": 100.2 } }, ausschuettungen: { "2026-01-08": 0.5 } })), '{"2026-01-05":1,"2026-01-06":0,"2026-01-07":-1,"2026-01-08":1}'));
test("Kursraketen: Farben je Ansicht", () => { const x = { d: "a", six: true, us: true, max: true }, T = (f, a, b) => RK.rkTone(x, f, { six: { a }, us: { a: b } });
  return expect([T("all", 1, 1), T("six", 1, -1), T("us", 1, -1), T("max", 1, -1), T("max", 1, 1), T("max", -1, -1), T("max", 0, 1), T("max", 1, undefined), RK.rkTone({ ...x, us: false }, "us", { six: {}, us: {} })].join(),
    "day,up,dn,mix,up,dn,none,day,off"); });
test("Kursraketen: Plus und Minus blenden alles andere aus, der Kalender bleibt", () => expect([RK.rkHidden("up", "six", "up"), RK.rkHidden("dn", "six", "up"), RK.rkHidden("off", "us", "dn"), RK.rkHidden("mix", "max", "up"), RK.rkHidden("mix", "max", "both"), RK.rkHidden("day", "all", "up")].join(), "false,true,true,true,false,false"));
test("Kursraketen: Zähler decken sich mit den offenen Tagen", () => { for (const f of ["six", "us"]) { const y = RK.rkYear(2026), n = RK.rkLegend(y, f, "both", RKD).map(([, l]) => parseInt(l, 10)), wait = y.flatMap((w) => w.days).filter((x) => x?.[f] && !(x.d in RKD[f])).length; if (n[0] + n[1] + n[2] + wait !== 251 || n[3] !== 114) return `${f}: ${n}, ${wait} ohne Kurs`; } return ""; });
test("Kursraketen: Kurse nur an Tagen, an denen die Börse offen war", () => { const y = RK.rkYear(2026).flatMap((w) => w.days).filter(Boolean); return ["six", "us"].flatMap((k) => y.filter((x) => !x[k] && x.d in RKD[k]).map((x) => `${k} ${x.d}`)).join(); });
const RKG = (n, f, from = Date.UTC(2026, 11, 1) - 250 * 864e5) => Object.fromEntries(Array.from({ length: n }, (_, i) => [new Date(from + i * 864e5).toISOString().slice(0, 10), f(i - 250)]));   // Tag 0 = Kauf am 1.12.2026
test("Ruhige Aktien: Vorsprung, Korb und Rangfolge", () => { const S = { A: { name: "A", growth: RKG(262, (i) => i > 0 ? 1.2 : 1) }, B: { name: "B", growth: RKG(262, (i) => i > 0 ? 1.1 : 1) } }, r = RK.rkTest(S, RKG(262, (i) => i > 0 ? 1.1 : 1));
  return expect([r.days[0], r.days.length, r.basket.at(-1).toFixed(3), r.list.map((s) => `${s.key} ${s.lead}`)].join(), "2026-12-01,12,1.150,A 9.1,B 0"); });
test("Ruhige Aktien: Verkauf am Tag nach dem Schluss unter dem 200-Tage-Schnitt, danach eingefroren", () => { const g = RKG(262, (i) => i < 3 ? 1 : i === 3 ? 0.9 : i === 4 ? 0.8 : 2), d = Object.keys(g).slice(250), r = RK.rkTrade(g, d); return expect([r.sold, r.value.at(-1)].join(), "2026-12-05,0.8"); });
test("Ruhige Aktien: ohne Kaufkurs kein Test", () => expect(RK.rkTest({ A: { name: "A", growth: {} } }, RKG(262, () => 1)), null));
test("Ruhige Aktien: zehn Aktien, keine am Auswahltag im gebrochenen Trend, Chart ohne ungültige Zahlen", () => { const keys = Object.keys(RKJ).filter((k) => !["basisindex", "us"].includes(k)), e = RK.rkGrowth(RKJ.us), S = Object.fromEntries(keys.map((k) => [k, { name: RKJ[k].name, growth: RK.rkGrowth(RKJ[k]) }])), r = RK.rkTest(S, e);
  if (keys.length !== 10 || !r) return `${keys.length} Aktien`;
  const until = (g) => Object.fromEntries(Object.entries(g).filter(([d]) => d <= "2026-12-28")), off = keys.filter((k) => RK.rkTrend(until(S[k].growth), until(e)).level === "dn");
  return off.join() || (/NaN|undefined|Infinity/.exec(RK.rkChart([{ name: "Korb", color: "red", rows: r.days.map((d, i) => [d, (r.basket[i] - 1) * 100]) }])) || [""])[0]; });
test("Ruhige Aktien: Quadrant ordnet nach Vorsprung und letzter Woche, Verkauftes fehlt", () => { const days = Array.from({ length: 11 }, (_, i) => `${i}`), S = (name, a, b, c, sold = "") => ({ key: name, name, sold, value: days.map((_, i) => i === 0 ? a : i < 6 ? b : c) });
  const f = RK.rkField({ days, etf: days.map(() => 1), list: [S("A", 1, 1.1, 1.2), S("B", 1, 1.2, 1.1), S("C", 1, 0.8, 0.9), S("D", 1, 0.9, 0.8), S("E", 1, 1.1, 0.7, "9")] });
  const svg = RK.rkQuad(f, "A"); return expect([f.map((p) => p.key + p.field).join(), /NaN|undefined|Infinity/.test(svg), (svg.match(/<circle/g) || []).length, /NaN|undefined/.test(RK.rkQuad([], ""))].join(), "Aup,Bwarn,Cback,Ddn,false,4,false"); });
test("Ruhige Aktien: Liste nach dem Lauf der letzten Woche, Verkaufte am Schluss", () => { const days = Array.from({ length: 11 }, (_, i) => `${i}`), S = (key, b, c, sold = "") => ({ key, name: key, sold, value: days.map((_, i) => i < 6 ? b : c) });
  return expect(RK.rkSorted({ days, etf: days.map(() => 1), list: [S("alt", 1.5, 1.5), S("weg", 2, 2, "9"), S("tief", 1.2, 1.1), S("lauf", 1, 1.1)] }).map((s) => `${s.key} ${s.score}`).join(), "lauf 10,alt 0,tief -8.3,weg null"); });
test("Ruhige Aktien: Quotient der Ausschläge, Rückschlag und Plustage", () => { const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), G = (m) => { let v = 1; return Object.fromEntries(Array.from({ length: 30 }, (_, i) => [day(i), v *= i ? 1 + m(i) / 100 : 1])); };
  const etf = G((i) => i % 2 ? 1 : -1), s = RK.rkSwing(G((i) => i % 2 ? 2 : -2), etf), one = RK.rkSwing(etf, etf), drop = RK.rkSwing(G((i) => i === 15 || i === 16 ? -10 : 1), etf);
  return expect([s.own.length, s.ratio.toFixed(2), s.word, one.ratio.toFixed(2), one.word, drop.fall.pct.toFixed(1), drop.plus, drop.word, RK.rkSwing({}, etf), /NaN|undefined|Infinity/.test(RK.rkSwingSvg(drop, "red"))].join(), "20,2.00,unruhig,1.00,ruhig,-19.0,18,mittel,,false"); });
test("Ruhige Aktien: Quotient für alle zehn berechenbar", () => { const e = RK.rkGrowth(RKJ.us); return Object.keys(RKJ).filter((k) => !["basisindex", "us"].includes(k)).filter((k) => { const s = RK.rkSwing(RK.rkGrowth(RKJ[k]), e); return !s || !(s.ratio > 0.2 && s.ratio < 20) || /NaN|undefined|Infinity/.test(RK.rkSwingSvg(s, "red")); }).join(); });
test("Ruhige Aktien: Ausschläge kosten bei Plus und Minus Punkte", () => expect([RK.rkScore(3, 1), RK.rkScore(3, 2), RK.rkScore(-3, 1), RK.rkScore(-3, 2), RK.rkScore(3, undefined), RK.rkScore(3, 0.1)].join(), "3,1.5,-3,-6,3,6"));
test("Fenster: alle öffnen über showSheet, damit sie genau über der Kachel liegen", () => ["js/charts.js", "js/markt.js", "js/raketen.js", "js/etf.js"].filter((f) => { const c = read(f); return (c.match(/class="sheet__box/g) || []).length !== (c.match(/showSheet\(\(grow\) => `<div class="sheet__box/g) || []).length; }).join());
test("Fenster: Kacheln mit data-window vorhanden", () => /id="indSheet"[^>]*data-window/.test(page) && /rk--top" data-window/.test(read("js/raketen.js")) ? "" : "data-window fehlt");
test("Ruhige Aktien: Namen im Quadranten überdecken sich nie", () => { const N = ["Disney", "Motorola", "Quest", "Regeneron", "SharkNinja", "Live Nation", "Biogen", "Verisign", "Tyson Foods", "P&G"]; let seed = 7, bad = 0, gone = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.4;
  for (let k = 0; k < 150; k++) { const f = N.map((n) => { const x = rnd() * 20, y = rnd() * 8; return { key: n, name: n, x, y, field: x >= 0 ? (y >= 0 ? "up" : "warn") : y >= 0 ? "back" : "dn" }; });
    const B = [...RK.rkQuad(f, "").matchAll(/class="rk__name"[^>]*? x="([\d.-]+)" y="([\d.-]+)">([^<]+)</g)].map((m) => [+m[1], +m[2], m[3].replace("&amp;", "&").length * 8]); gone += 10 - B.length;
    B.forEach((a, i) => B.slice(i + 1).forEach((b) => { if (Math.abs(a[1] - b[1]) < 13.8 && a[0] < b[0] + b[2] && b[0] < a[0] + a[2]) bad++; })); }
  return bad || gone > 45 ? `${bad} überdeckt, ${gone} von 1500 weggelassen` : ""; });
test("Kursraketen: Trend-Sätze", () => { const days = Array.from({ length: 240 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)), G = (f) => Object.fromEntries(days.map((d, i) => [d, f(i)])), E = G(() => 1);
  const T = (f) => { const t = RK.rkTrend(G(f), E); return `${t.level} ${t.text.split(" ").slice(0, 3).join(" ")}`; }, up = (i) => 100 + i;
  return expect([T(up), T((i) => i > 230 ? 320 : up(i)), T((i) => i > 225 ? 280 + i - 225 : up(i)), T((i) => i > 237 ? 150 : up(i)), T((i) => i > 200 && i < 230 ? 250 : up(i)), RK.rkTrend(Object.fromEntries(Object.entries(G(up)).slice(0, 30)), E).word].join("|"),
    "up höchster Kurs seit|warn 3.0 % unter|warn unter 50-Tage-Schnitt seit|dn unter 200-Tage-Schnitt|up aber erst seit|Noch zu wenig Kurse"); });
test("Kursraketen: heute und der angetippte Tag sind umrandet", () => ["data-today", "data-pick"].filter((k) => !new RegExp(`\\.rk__week i\\[${k}\\] \\{ outline`).test(html) || !read("js/raketen.js").includes(k)).join());
test("Kursraketen: Ausfall stoppt ETF und Markt nicht", () => /try \{ raketenPage\(model\); \}\s*catch/.test(html) && /<script src="js\/raketen\.js[^>]*"><\/script>/.test(page) ? "" : "Absicherung fehlt");

// 1 Monat (31.12.2026)
test("31.12.2026: Alle Charts bieten 1 M an", () => expect([/PHASE_RANGES = \[\["1M", "1 M", 31\]/.test(html), /ETF_RANGES = \[\["1 M", 31\]/.test(html)].join(), "true,true"));

// Kreuze (01.01.2027)
test("Kreuze: nur im gezeigten Zeitraum, fehlende Daten stören nicht", () => { const f = vm.runInNewContext("const longDate = (d) => d;" + html.slice(html.indexOf("const CROSS = {"), html.indexOf("// x-Position für ein Datum auf")) + ";crossMarks", {});
  const n = (l) => (f(l, "2026-01-01", () => [5, 5]).match(/data-kreuz="(gold|tod)"/g) || []).join(); return expect([n([["2025-07-01", "gold"], ["2026-12-29", "tod"]]), n(undefined)].join("|"), 'data-kreuz="tod"|'); });

test("Kurven: 50 und 200 Tage in allen vier Charts direkt beschriftet", () => expect([(read("js/markt.js").match(/avgLabels\(/g) || []).length, /c\.avg2 \? avgLabels\(/.test(read("js/charts.js")), /trend \? avgLabels\(/.test(read("js/etf.js"))].join(), "2,true,true"));
test("Kurven: kein lokaler Name verdeckt eine gemeinsame Chart-Funktion", () => { const names = [...read("js/charts.js").matchAll(/^function (\w+)\(/gm)].map((m) => m[1]);
  return ["js/markt.js", "js/etf.js", "js/charts.js"].flatMap((f) => names.filter((n) => new RegExp(`[ ,(]${n} = (?!=)`).test(read(f))).map((n) => `${f}: ${n}`)).join(); });
test("Wochencheck rot: Satz nur bei offener Zusatztranche", () => { const t = (drop, weekRed) => { const p = dip(drop, J, D, {}, { ...OK, weekRed }); return /Wochencheck rot: trotzdem kaufen, Warten war bisher nicht günstiger\./.test(C.actionReason(p, p.ctx)); };
  return expect([t(6, true), t(6, false), t(3, true)].join(), "true,false,false"); });
test("Wochencheck rot: nur 0 von 3 und nicht älter als 10 Tage", () => { const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), r = (weekcheck) => C.actionContext({ diag: { parts: [] }, raw: { weekcheck } }).weekRed;
  return expect([r({ date: day(2), score: 0 }), r({ date: day(2), score: 1 }), r({ date: day(20), score: 0 }), r(undefined)].join(), "true,false,false,false"); });

// Reserve (01.01.2027): letzte 3 Tranchen gesperrt
const L = (left, x = {}) => ({ month: "2027-01", left, ...x });
test("Reserve: ohne Eintrag oder mit viel Rest bleiben die Stufen wie bisher", () => expect([5, 10, 15, 30].map((x) => `${dip(x).extra}/${dip(x, L(30)).extra}`).join(), "1/1,3/3,6/6,18/18"));
test("Reserve: letzte 3 erst ab −20 %, je 10 % eine", () => expect([5, 10, 15, 19.9, 20, 25, 30, 40, 50].map((x) => dip(x, L(3)).extra).join(), "0,0,0,0,1,1,2,3,3"));
test("Reserve: nacheinander gekauft", () => { let k = L(3); const n = [20, 25, 30, 40, 50].map((x) => { const e = dip(x, k).extra; k = ans(x, k, true); return `${e}:${k.left}`; }); return expect(n.join(), "1:2,0:2,1:1,1:0,0:0"); });
test("Reserve: heutiger Crash mit 18 übrig, normale Stufen lassen 3 stehen", () => { let k = L(18, { steps: { high: etf(10, D).highDate, bought: 1, skip: 0 } }); const n = [10, 15, 20, 25, 30, 35, 40, 50].map((x) => { const e = dip(x, k).extra; k = ans(x, k, true); return `${e}:${k.left}`; }); return expect(n.join(), "2:16,3:13,4:9,4:5,2:3,0:3,1:2,1:1"); });
test("Reserve: Monatstranche ruht bei 3, läuft bei 4", () => expect([C.buyPlan(act("HOCH", "2027-01-05"), { left: 3 }, "2027-01-05", OK).due, C.buyPlan(act("HOCH", "2027-01-05"), { left: 4 }, "2027-01-05", OK).due].join(), "false,true"));
test("Reserve: Kauftag mit 5 übrig und −10 %: nie mehr als 2", () => { const p = dip(10, { left: 5 }, "2027-01-05"); return expect([p.due, p.extra, p.amount, C.buyAnswer(p, { left: 5 }, true, "2027-01-05").left].join(), "true,1,2 Tranchen,3"); });
test("Reserve: Rückgängig und doch gekauft zählen richtig", () => { const a = ans(6, L(10), true), b = C.buyAnswer(dip(6, a), a, false, D), c = ans(6, L(10), false), d = C.buyAnswer(dip(6, c), c, true, D); return expect([a.left, b.left, c.left, d.left].join(), "9,10,10,9"); });
test("Reserve: später doch gekauft", () => { const c = ans(6, L(10), false), t = "2027-01-21", d = C.buyAnswer(dip(6, c, t), c, true, t); return expect([dip(6, c, t).dip.silent, d.left].join(), "true,9"); });
test("Reserve: Texte", () => { const t = (x, n) => { const p = dip(x, L(n)); return `${p.title}|${C.actionReason(p, p.ctx)}`; };
  return expect([/^RESERVE HALTEN\|.*Reserve gesperrt: .*Die letzten 3 Tranchen erst ab −20 %.*Nächste Stufe: 160(\.00)? CHF \(−20 %, 1 Tranche\)/.test(t(6, 3)), /ZUKAUFEN\|.*Reserve: .*1 Tranche frei\. Nächste Stufe: 140/.test(t(21, 3)), /^INVESTIERT\|.*nur noch halten\.$/.test(t(21, 0)), /Die letzte Tranche erst/.test(t(6, 1))].join(), "true,true,true,true"); });
test("Reserve: Tranchen-Zeile auf der ETF-Seite", () => expect([eRow(dip(6, L(3)), D), eRow(dip(21, L(3)), D), eRow(dip(6, L(0)), D)].join(" # "), "false|Heute: nichts tun|Reserve: 3 Tranchen|1 extra bei 160.00 # true|Extra kaufen: 1 Tranche|Reserve, ETF −21.0 %|eintragen › # false|Heute: nichts tun|alles investiert|halten"));

test("Kursraketen: rot nur, wenn 5 und 20 Börsentage im Minus sind", () => { const G = (f) => Object.fromEntries(Array.from({ length: 240 }, (_, i) => [new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10), f(i)])), E = G(() => 1), up = (i) => 100 + i;
  const T = (f) => { const t = RK.rkTrend(G(f), E); return `${t.level} ${t.word}`; };
  return expect([T((i) => i > 237 ? 290 : up(i)), RK.rkTrend(G((i) => i > 237 ? 290 : up(i)), E).text, T((i) => i > 236 ? up(i) - 8 : up(i)).startsWith("dn"), T((i) => i > 222 ? 290 + i / 10 : up(i)).startsWith("dn"), T((i) => i > 200 ? 300 - (i - 200) * 0.0001 : up(i)).slice(0, 2) === "dn"].join("|"), "dn Fällt|−9.1 % in 20 Börsentagen|false|false|false"); });

test("Kursraketen: jede Aktie hat einen kurzen Satz, was die Firma macht", () => { const src = read("js/raketen.js"), box = src.slice(src.indexOf("const RK_ABOUT = {"), src.indexOf("const RK_LINE = {")), about = vm.runInNewContext(`${box};RK_ABOUT`, {});
  return Object.keys(JSON.parse(read("data/raketen.json"))).filter((k) => !["basisindex", "us"].includes(k) && !(about[k]?.length > 20 && about[k].length <= 90)).join(); });
test("Logo: führt von jeder Seite zur Hauptseite, dort zum Tab Action", () => expect([/closest\("#appTitle"\) && curPage !== HOME\)[^\n]*leavePage\("back"\)/.test(read("js/app.js")), /title\.dataset\.tab = "action";/.test(read("js/app.js"))].join(), "true,true"));

console.log(`\n${count - failed} von ${count} Tests bestanden`);
process.exit(failed ? 1 : 0);
