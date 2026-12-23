// Feste Tests fürs Markt-Cockpit. Start: node tests/test_cockpit.js [index.html] [data/market.json]
// Jeder gefundene Fehler bekommt hier einen eigenen Test.
"use strict";
const fs = require("fs");
const vm = require("vm");
const [, , htmlPath = "index.html", dataPath = "data/market.json"] = process.argv;

const html = fs.readFileSync(htmlPath, "utf8").replace(/\r\n/g, "\n");
// Ganzes Skript muss sich übersetzen lassen (15.12.2026: Syntaxfehler ausserhalb des getesteten Teils fiel nicht auf)
const mainScript = html.slice(html.indexOf("<script>", html.indexOf("const APP_VERSION")) + 8, html.lastIndexOf("</script>"));
try { new vm.Script(mainScript); } catch (e) { console.log(`FEHLER  Skript übersetzt nicht: ${e.message}`); process.exit(1); }
const start = html.indexOf("const CONFIG = {"), end = html.lastIndexOf("/*", html.indexOf("5. GEMINI (über"));
const C = vm.runInNewContext(`${html.slice(start, end)}
;({ T, buildModel, dayScore, overallScore, diagnose, fruehwarnerLevel, bitcoinLevel, SCORE_WEIGHTS, buyPlan, buyDay, buyReason, easterSunday, compareTopic, newsVerdict, cockpitTopics, tippingPoint, fwSig, btcLight, erLight, parseFazit, fazitPrompt, parseAnswer, lageItems, MPHASE, phaseAt, longDate, daysSince })`, { console, Intl, Date });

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
test("07.12.2026: Gold-Öl-Ratio nicht dauerrot", () => expect(row(C.buildModel(market({ quotes: { gold: { value: 3776, diffPct: 0 }, oil: { value: 82, avg1y: 70 }, goldOil: { avg1y: 55 } } })), "Gold-Öl").level, "green"));
test("07.12.2026: Ölpreis-Absturz ist rot", () => expect(row(C.buildModel(market({ quotes: { oil: { value: 30, avg1y: 60 } } })), "Öl").level, "red"));
test("Angezeigte Zahl und Farbe passen (Put/Call 0,797 zeigt 0,80)", () => { const r = row(C.buildModel(market({ putCall: 0.797 })), "Put/Call"); return expect(`${r.value} ${r.level}`, "0,80 red"); });
test("Angezeigte Zahl und Farbe passen (Angst & Gier 44,6 zeigt 45)", () => { const r = row(C.buildModel(market({ fearGreed: 44.6 })), "Angst"); return expect(`${r.value} ${r.level}`, "45 / 100 green"); });
test("Extreme Gier ist gelb, extreme Angst rot", () => expect([80, 20].map((v) => row(C.buildModel(market({ fearGreed: v })), "Angst").level).join(), "yellow,red"));

// Kaufplan
const act = (phase, date, extra = null) => ({ phase, date, extra, drawdownPct: -8 });
// ctx = Pyramide (15.12.2026, Begriffe 22.12.2026): basis solide | angespannt | Krise, mood, er = Erholungs-Radar, turn = Rückkehr ins Bollinger-Band
const OK = { basis: "angespannt", mood: "nervös" }, SICK = { basis: "Krise", mood: "Panik" }, EXTRA = { basis: "solide", mood: "nervös", turn: true };
const EXTRA_OFF = { basis: "solide", mood: "ruhig" };
const plan = (phase, today, ack, ctx = OK) => { const p = C.buyPlan(act(phase, today), ack, today, ctx); return [p.title, p.amount, p.words?.join(" ") || "-", p.pulse ? p.wordKind : "ruhig", p.button || "-"].join("|"); };
test("Ostern 2027 und 2030", () => expect([C.easterSunday(2027), C.easterSunday(2030)].join(), "2027-03-28,2030-04-21"));
test("Kauftag: 5., Wochenende und Auffahrt/Ostermontag verschieben", () => expect(["2027-01", "2027-06", "2027-12", "2026-12", "2032-05", "2021-04"].map(C.buyDay).join(), "2027-01-05,2027-06-07,2027-12-06,2026-12-07,2032-05-05,2021-04-06"));
test("Vor dem Start (Dezember 2026) ist alles ruhig", () => expect(plan("ABSTIEG", "2026-12-07", null, SICK), "PLAN LÄUFT|Heute: nichts tun|-|ruhig|-"));
test("3 Tage vorher: Countdown ohne Pulsieren", () => expect(plan("HOCH", "2027-01-02", null), "PLAN LÄUFT|Heute: nichts tun|NÄCHSTER KAUF in 3 Tagen|ruhig|-"));
test("1 Tag vorher: Einzahl", () => expect(plan("HOCH", "2027-01-04", null).split("|")[2], "NÄCHSTER KAUF in 1 Tag"));
test("Kauftag: grün", () => expect(plan("HOCH", "2027-01-05", null), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|Gekauft"));
test("Kauftag verpasst: blinkt weiter", () => expect(plan("HOCH", "2027-01-20", null), "JETZT KAUFEN|1 Tranche|JETZT KAUFEN 1 Tranche|buy|Gekauft"));
test("22.12.2026: Kauftag in der Krise: Monatstranche kaufen, grün", () => expect(plan("CRASH", "2027-01-05", null, SICK), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|Gekauft"));
test("22.12.2026: Krise ohne Kauftag: gelber Rahmen, nichts tun", () => { const p = C.buyPlan(act("CRASH", "2027-01-20"), { month: "2027-01" }, "2027-01-20", SICK); return expect(`${p.title}|${p.amount}|${p.kind}|${p.pulse}`, "PLAN LÄUFT|Heute: nichts tun|hold|false"); });
test("22.12.2026: Krise oder angespannt + Erholungs-Radar grün: Zusatztranche", () => expect([{ ...SICK, er: "green" }, { ...OK, er: "green" }, { ...SICK, er: "yellow" }]
  .map((c) => plan("CRASH", "2027-01-20", { month: "2027-01" }, c).split("|")[0]).join(), "HEUTE ZUKAUFEN,HEUTE ZUKAUFEN,PLAN LÄUFT"));
test("22.12.2026: Nie HALTEN, auch nicht in der Krise", () => ["2027-01-05", "2027-01-20"].some((d) => /HALTEN/.test(plan("CRASH", d, null, SICK))) ? "HALTEN" : "");
test("15.12.2026: Kauftag im Abstieg, Fundament angeschlagen: Plan läuft", () => expect(plan("ABSTIEG", "2027-01-05", null), "HEUTE KAUFEN|1 Tranche|HEUTE KAUFEN 1 Tranche|buy|Gekauft"));
test("Quittiert: ruhig bis zum nächsten Termin", () => expect(plan("HOCH", "2027-01-05", { month: "2027-01" }), "PLAN LÄUFT|Heute: nichts tun|-|ruhig|-"));
test("Nächster Monat meldet sich wieder", () => expect(plan("HOCH", "2027-02-05", { month: "2027-01" }).split("|")[2], "HEUTE KAUFEN 1 Tranche"));
test("Zusatzsignal: grün, 1 Tranche extra", () => expect(plan("ABSTIEG", "2027-01-20", { month: "2027-01" }, EXTRA), "HEUTE ZUKAUFEN|1 Tranche extra|ZUKAUFEN 1 Tranche extra|buy|Gekauft"));
test("Zusatzsignal am Kauftag: 2 Tranchen", () => expect(plan("CRASH", "2027-01-05", null, EXTRA).split("|")[1], "2 Tranchen"));
test("Zusatz quittiert: höchstens einer pro Monat, nächster Monat wieder möglich", () => expect([plan("ABSTIEG", "2027-01-20", { month: "2027-01", extra: "2027-01" }, EXTRA), plan("ABSTIEG", "2027-02-20", { month: "2027-02", extra: "2027-01" }, EXTRA)].map((x) => x.split("|")[0]).join(), "KAUFLAGE GUT,HEUTE ZUKAUFEN"));
test("Kein Zusatz bei angespanntem Fundament ohne Erholung, ruhiger Börse oder ohne Rückkehr ins Band", () => expect([{ ...EXTRA, basis: "angespannt" }, { ...EXTRA, mood: "ruhig" }, { ...EXTRA, turn: false }]
  .map((c) => plan("ABSTIEG", "2027-01-20", { month: "2027-01" }, c).split("|")[0]).join(), "PLAN LÄUFT,KAUFLAGE GUT,KAUFLAGE GUT"));
test("15.12.2026: Ohne fälligen Kauf nie \"KAUFEN\" und nichts gefüllt", () => { const p = C.buyPlan(act("HOCH", "2026-12-15"), { month: "2026-12" }, "2026-12-15", EXTRA_OFF); return p.pulse || /KAUFEN/.test(p.title) ? `${p.title} ${p.pulse}` : expect(`${p.title}|${p.amount}`, "KAUFLAGE GUT|Heute: nichts tun"); });
test("Fehlende oder veraltete Daten: kein Kaufsignal", () => [C.buyPlan(null, null, "2027-01-05"), C.buyPlan(act("HOCH", "2026-12-20"), null, "2027-01-05")].some((p) => p.pulse || p.kind !== "none") ? "Signal ohne Daten" : "");
test("Nie Verkaufen empfehlen", () => ["HOCH", "ABSTIEG", "CRASH", "ERHOLUNG"].some((p) => !C.buyReason(act(p, "2027-01-05")).includes("Nicht verkaufen")) ? "fehlt" : "");

// Fazit: Zahlen gegen News
const okText = "Die Börse gab nach, die Nachrichten nennen Sorgen um Technologiefirmen [1]. || Das Cockpit zeigt ein mittleres Risiko. || Sonst fällt nichts weiter auf. || Wichtig ist, ob die Anleger ruhig bleiben.";
const facts = { cockpit: "VIX 23,5", titles: "Yields top 18%" };
const answer = (o = {}) => `TON: aktien=SCHLECHT, breite=KEINE, zinsen=NEUTRAL, kredit=KEINE\nEINSTEIGER: ${o.e || okText}\nERFAHREN: ${o.f || okText}\nPROFI: ${o.p || okText}`;
const parse = (o) => { try { return C.parseFazit(answer(o), facts, 12).sources.join(); } catch (e) { return e.invalid ? "verworfen" : e.message; } };
test("Fazit: gute Antwort wird gelesen", () => expect(parse({ p: okText + " Auch Kredite leiden [2, 3]." }), "1,2,3"));
test("Fazit: bekannte Zahl erlaubt", () => expect(parse({ f: okText + " Der VIX liegt bei 23,5." }), "1"));
test("Fazit: Unbrauchbares wird verworfen", () => expect([{ f: okText + " Der VIX liegt bei 31,2." }, { e: okText + " Der VIX steigt." }, { p: okText + " Jetzt nachkaufen." }, { f: okText.replace("Cockpit", "Bild") }, { p: okText + " x".repeat(900) }, { f: okText + " text_check_needed" }, { e: "kurz" }, { f: okText + " Auch Kredite leiden [99]." }, { p: okText.replace(" [1]", "") }].map(parse).join(), Array(9).fill("verworfen").join()));
test("14.12.2026: Fazit hat genau 4 Abschnitte", () => expect([okText, okText.split(" || ").slice(0, 3).join(" || "), okText + " || Noch ein Satz zu viel."].map((e) => parse({ e })).join(), "1,verworfen,verworfen"));
const multi = "TON: aktien=SCHLECHT, breite=KEINE, zinsen=NEUTRAL, kredit=KEINE\n" + ["EINSTEIGER", "ERFAHREN", "PROFI"].map((k) => `${k}:\nWas passiert: ${okText.split(" || ").join("\n**Was passt:** ")}`).join("\n");
test("14.12.2026: Abschnitte auf mehreren Zeilen, mit Titeln oder einfachem | werden gelesen", () => expect([multi, answer({ e: okText.replace(/ \|\| /g, " | ") })].map((x) => C.parseFazit(x, facts, 12).texts.map((t) => t.length).join()).join(" "), "4,4,4 4,4,4"));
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
test("14.12.2026: eine Zeile je Abschnitt wird gelesen", () => expect(C.parseFazit(lined, facts, 12).texts.map((t) => t[3]).join("|"), Array(3).fill("Wichtig ist, ob die Anleger ruhig bleiben.").join("|")));
test("14.12.2026: 4 Sätze am Stück werden aufgeteilt, 5 nicht", () => expect([okText.replace(/ \|\| /g, " "), okText.replace(/ \|\| /g, " ") + " Noch ein Satz."].map((e) => parse({ e })).join(), "1,verworfen"));
test("14.12.2026: Abschnitte bleiben getrennt", () => expect(C.parseFazit(answer(), facts, 12).texts[1].length, 4));
test("Fazit: Müll ohne Zeilenformat wird verworfen", () => { try { C.parseFazit("Trend continuation. High volume.", facts, 5); return "angenommen"; } catch (e) { return e.invalid ? "" : e.message; } });
const answerOf = (x) => { try { const r = C.parseAnswer(x, facts, 5, "Was heisst ein VIX über 30?"); return `${r.general}:${r.refs.join()}`; } catch (e) { return e.invalid ? "verworfen" : e.message; } };
test("Frage: Marktantwort nur mit bekannten Zahlen und Quellen", () => expect(["ART: MARKT\nANTWORT: Der VIX ist bei 23,5 [2].", "ART: MARKT\nANTWORT: Unter 30.", "ART: MARKT\nANTWORT: Der VIX ist bei 41,2.", "ART: MARKT\nANTWORT: Krise [9].", "ART: ALLGEMEIN\nANTWORT: Ein ETF ist ein Fonds.", "irgendwas"].map(answerOf).join("|"), "false:2|false:|verworfen|verworfen|true:|verworfen"));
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
test("Schutz: unter dem Jahresschnitt grün", () => expect(schutz(0.75, 0.764), "green 0,76 - 0,84"));
test("Schutz: am Jahresschnitt gelb", () => expect(schutz(0.76, 0.764), "yellow 0,76 - 0,84"));
test("Schutz: 10 % darüber rot", () => expect(schutz(0.84, 0.764), "red 0,76 - 0,84"));
test("Schutz: ohne Jahresschnitt gelten die alten Grenzen", () => expect(schutz(0.7, null), "yellow 0,60 - 0,80"));
test("Schutz: Vortage mit demselben Schnitt, keine falsche Haltefrist", () => expect(pcDay(0.75, 0.764).overall, "green"));
test("Schutz: Prozent fällt, wenn Put/Call steigt", () => { const p = [0.6, 0.7, 0.8, 0.9, 1.1].map((v) => pcDay(v, 0.764).score.pct); return p.every((v, i) => !i || v <= p[i - 1]) && p[0] > p[4] ? "" : p.join(" "); });
test("Schutz: Erklärtext nennt die aktuellen Grenzen", () => { const t = row(pcDay(0.75, 0.764), "Put/Call").desc; return t.includes("0,76 - 0,84") && !/0,6\b|0,8\b/.test(t) ? "" : t; });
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
  return expect([46907, 105400, null].map((v) => `${sg(v).src} ${sg(v).btcValue}`).join(" / "), "Bitcoin 46,9k / Bitcoin 105k / 4 Signale ");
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
test("Lagebild: nervös, Frühwarner gelb → Nervosität mit Rissen", () => expect(lage({ vix: 24, fearGreed: 35, fruehwarner: fw(2) }).title, "Nervosität mit Rissen"));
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

console.log(`\n${count - failed} von ${count} Tests bestanden`);
process.exit(failed ? 1 : 0);
