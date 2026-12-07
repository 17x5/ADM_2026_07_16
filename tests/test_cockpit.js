// Feste Tests fürs Markt-Cockpit. Start: node tests/test_cockpit.js [index.html] [data/market.json]
// Jeder gefundene Fehler bekommt hier einen eigenen Test.
"use strict";
const fs = require("fs");
const vm = require("vm");
const [, , htmlPath = "index.html", dataPath = "data/market.json"] = process.argv;

const html = fs.readFileSync(htmlPath, "utf8").replace(/\r\n/g, "\n");
const start = html.indexOf("const CONFIG = {"), end = html.lastIndexOf("/*", html.indexOf("5. GEMINI (über"));
const C = vm.runInNewContext(`${html.slice(start, end)}
;({ T, PHASES, buildModel, dayScore, overallScore, diagnose, fruehwarnerLevel, bitcoinLevel, SCORE_WEIGHTS })`, { console, Intl, Date });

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

test("Ruhiger Markt ist grün", () => expect(overall(), "green"));
test("Grüne Diagnose nur bei Gesamt Grün", () => none((m) => m.diag.level === "green" && m.overall !== "green"));
test("Keine grüne Diagnose bei Welle C, B oder 5", () => none((m) => m.diag.level === "green" && ["C", "B", "W5"].includes(m.phase.code)));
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
test("07.12.2026: Gold-Öl-Ratio nicht dauerrot", () => expect(row(C.buildModel(market({ quotes: { gold: { value: 3776, diffPct: 0 }, oil: { value: 82, avg1y: 70 }, goldOil: { avg1y: 55 } } })), "Gold-Öl").level, "green"));
test("07.12.2026: Ölpreis-Absturz ist rot", () => expect(row(C.buildModel(market({ quotes: { oil: { value: 30, avg1y: 60 } } })), "Öl").level, "red"));
test("Angezeigte Zahl und Farbe passen (Put/Call 0,797 zeigt 0,80)", () => { const r = row(C.buildModel(market({ putCall: 0.797 })), "Put/Call"); return expect(`${r.value} ${r.level}`, "0,80 red"); });
test("Angezeigte Zahl und Farbe passen (Angst & Gier 44,6 zeigt 45)", () => { const r = row(C.buildModel(market({ fearGreed: 44.6 })), "Angst"); return expect(`${r.value} ${r.level}`, "45 / 100 green"); });
test("Extreme Gier ist gelb, extreme Angst rot", () => expect([80, 20].map((v) => row(C.buildModel(market({ fearGreed: v })), "Angst").level).join(), "yellow,red"));

if (fs.existsSync(dataPath)) {
  const m = C.buildModel(JSON.parse(fs.readFileSync(dataPath, "utf8")));
  test("Aktuelle Marktdaten ergeben eine Gesamtampel", () => m.overall === "none" ? "keine Farbe" : "");
  console.log(`        Aktuell: Gesamt ${m.overall} ${m.score.pct} % · Welle ${m.phase.code} · ${m.diag.title} (${m.diag.level}) ${m.score.reason}`);
}
console.log(`\n${count - failed} von ${count} Tests bestanden`);
process.exit(failed ? 1 : 0);
