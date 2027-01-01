// Houston: Papiertest mit zehn ruhig steigenden Aktien gegen den Welt-ETF, darunter der Zeitstrahl der Börsentage. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

const RK_START = 2026;   // erstes Jahr im Zeitstrahl, jedes weitere kommt am 1. Januar von selbst dazu
const RK_FILTERS = [["all", "Alle Tage"], ["six", "Schweiz"], ["us", "USA"], ["max", "Beide offen"]];
const RK_MODES = [["up", "Plus"], ["dn", "Minus"], ["both", "Beides"]];   // welche Tage farbig sind, gilt für Schweiz, USA und Max
const RK_SOURCE = { six: "Kurs: Vanguard All-World (VWRA), SIX, CHF.", us: "Kurs: Vanguard Total World (VT), NYSE Arca, USD.", max: "Kurse: VWRA (SIX, CHF) und VT (NYSE Arca, USD)." };
const RK_HINT = "Kästchen antippen für Datum und Status.";
const RK_BUY = "2026-12-01";   // Kauf zum Schlusskurs, alle zehn Aktien mit gleich viel Geld. Bleibt fest. Ausgewählt wurden sie erst am 28.12.2026
const rkUi = { filter: "all", mode: "both", pick: "", stock: "", view: "line", h: 220 };   // view: Verlauf oder Quadrant. h: Höhe des Charts, passt sich dem Bildschirm an
let rkModel = null;   // letzter Stand vom Rahmen, für das Neuzeichnen nach einem Tipp
const rkData = { six: {}, us: {}, etf: {}, stocks: {}, at: 0, failed: false };   // je Börse: Datum → 1 Plus, -1 Minus, 0 unverändert

// Plus oder Minus gegenüber dem letzten Handelstag derselben Börse. Eine Ausschüttung zählt mit, sonst sähe der Ausschüttungstag wie ein Verlust aus
function rkMoves(part) {
  const closes = Object.assign({}, ...Object.values(part?.schlusskurse || {})), paid = part?.ausschuettungen || {}, days = Object.keys(closes).sort();
  return Object.fromEntries(days.slice(1).map((d, i) => [d, Math.sign(Math.round((closes[d] + (paid[d] || 0) - closes[days[i]]) * 1e4))]));
}

// Wertverlauf ab 1, Ausschüttungen eingerechnet
function rkGrowth(part) {
  const closes = Object.assign({}, ...Object.values(part?.schlusskurse || {})), paid = part?.ausschuettungen || {}, days = Object.keys(closes).sort();
  let v = 1;
  return Object.fromEntries(days.map((d, i) => [d, v *= i ? (closes[d] + (paid[d] || 0)) / closes[days[i - 1]] : 1]));
}

// Papiertest einer Aktie: Wert ab Kauf (1 = Einstand). Schliesst sie unter dem 200-Tage-Schnitt, wird am nächsten Handelstag verkauft und der Wert bleibt stehen
function rkTrade(growth, days) {
  const all = Object.keys(growth).sort(), v = all.map((d) => growth[d]), buy = growth[days[0]];
  const below = (d) => { const i = all.indexOf(d); return i >= 199 && v[i] < v.slice(i - 199, i + 1).reduce((a, b) => a + b, 0) / 200; };
  const signal = days.findIndex(below), out = signal >= 0 && signal + 1 < days.length ? signal + 1 : -1;
  return { value: days.map((d, i) => growth[out >= 0 && i > out ? days[out] : d] / buy), sold: out >= 0 ? days[out] : "" };
}

// Ganzer Test: Tage seit Kauf, ETF, Korb (Mittel aller Aktien, Verkauftes liegt als Geld da) und jede Aktie mit ihrem Vorsprung auf den ETF
function rkTest(stocks, etf) {
  const keys = Object.keys(stocks), days = Object.keys(etf).filter((d) => d >= RK_BUY && keys.every((k) => d in stocks[k].growth)).sort();
  if (!keys.length || days[0] !== RK_BUY) return null;
  const base = days.map((d) => etf[d] / etf[RK_BUY]), n = days.length - 1;
  const list = keys.map((key) => {
    const t = rkTrade(stocks[key].growth, days), at = t.sold ? days.indexOf(t.sold) : n;
    return { key, name: stocks[key].name, ...t, lead: Math.round((t.value[at] / base[at] - 1) * 1000) / 10 };
  }).sort((a, b) => b.lead - a.lead);
  return { days, etf: base, basket: days.map((_, i) => list.reduce((a, s) => a + s.value[i], 0) / list.length), list };
}

const rkDay = (d) => `${Number(d.slice(8))}. ${new Date(d).toLocaleDateString("de-CH", { timeZone: "UTC", month: "long" })}`;

// Läuft der Trend noch? Ein Satz je Aktie, nur aus den Kursen abgeleitet
const RK_FALL = [5, 20];   // Handelstage: in beiden Zeiträumen im Minus heisst "Fällt", roter Punkt (01.01.2027). Verkauft wird weiterhin nur unter dem 200-Tage-Schnitt
const RK_NEW = 20, RK_PAUSE = 5;   // Handelstage: so lange gilt der Trend als frisch, ab dann heisst es Pause
function rkTrend(growth, etf) {
  const days = Object.keys(growth).sort(), v = days.map((d) => growth[d]), n = v.length - 1;
  const avg = (len, i) => i + 1 < len ? null : v.slice(i + 1 - len, i + 1).reduce((a, b) => a + b, 0) / len, a50 = avg(50, n), a200 = avg(200, n);
  if (a50 === null) return { level: "", word: "Noch zu wenig Kurse", text: "" };
  if (a200 !== null && v[n] < a200) return { level: "dn", word: "Trend gebrochen", text: "unter 200-Tage-Schnitt" };
  const run = RK_FALL.map((k) => Math.round((v[n] / v[n - k] - 1) * 1000) / 10);   // gerundet wie angezeigt, damit nie "−0.0 %" als fallend gilt
  if (run.every((x) => x < 0)) return { level: "dn", word: "Fällt", text: `${rkNum(run[1])} % in ${RK_FALL[1]} Börsentagen` };
  let i = n;
  const above = v[n] >= a50;
  while (i > 49 && (v[i - 1] >= avg(50, i - 1)) === above) i--;
  if (!above) return { level: "warn", word: "Warnung", text: `unter 50-Tage-Schnitt seit ${Number(days[i].slice(8))}.${Number(days[i].slice(5, 7))}.` };
  const out = (text) => ({ level: "up", word: "Trend läuft", text });
  if (i > 49 && n - i + 1 < RK_NEW) return out(`aber erst seit ${rkDay(days[i])}`);
  if (v[n] >= Math.max(...v)) return out("höchster Kurs seit einem Jahr");
  const shared = days.filter((d) => d in etf), rel = shared.map((d) => growth[d] / etf[d]), top = rel.lastIndexOf(Math.max(...rel));
  if (rel.length - 1 - top < RK_PAUSE) return out("nahe am Hoch gegenüber dem ETF");
  return { level: "warn", word: `Pause seit ${rkDay(shared[top])}`, text: `${rkNum((1 - rel.at(-1) / rel[top]) * 100).replace("+", "")} % unter Hoch zum ETF` };   // kein neues Hoch zum ETF: gelber Punkt
}

function rkLoad() {
  if (Date.now() - rkData.at < 3e5) return;
  rkData.at = Date.now();
  fetch(`data/raketen.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((j) => { rkData.six = rkMoves(j.basisindex); rkData.us = rkMoves(j.us); rkData.failed = false;
      rkData.etf = rkGrowth(j.us);
      rkData.stocks = Object.fromEntries(Object.entries(j).filter(([k]) => !["basisindex", "us"].includes(k)).map(([k, p]) => [k, { name: p.name, growth: rkGrowth(p), news: p.meldung }])); })
    .catch(() => { rkData.failed = !Object.keys(rkData.six).length; })
    .finally(() => raketenPage(rkModel));
}

// Feiertage der US-Börsen. Fällt ein fester Tag auf Samstag, gilt der Freitag davor, bei Sonntag der Montag danach.
// Ausnahme Neujahr: Fällt es auf Samstag, bleibt die Börse am 31. Dezember offen.
function rkUsHolidays(y) {
  const wd = (iso) => new Date(iso).getUTCDay(), out = {};
  const fix = (md, name) => { const d = `${y}-${md}`, w = wd(d); if (w === 6 && md === "01-01") return; out[w === 6 ? addDays(d, -1) : w === 0 ? addDays(d, 1) : d] = name; };
  const nth = (month, day, n, name) => { const first = `${y}-${month}-01`; out[addDays(first, (day - wd(first) + 7) % 7 + 7 * (n - 1))] = name; };
  fix("01-01", "Neujahr"); nth("01", 1, 3, "Martin Luther King Day"); nth("02", 1, 3, "Presidents’ Day");
  out[addDays(easterSunday(y), -2)] = "Karfreitag";
  out[addDays(`${y}-05-31`, -((wd(`${y}-05-31`) + 6) % 7))] = "Memorial Day";   // letzter Montag im Mai
  fix("06-19", "Juneteenth"); fix("07-04", "Independence Day"); nth("09", 1, 1, "Labor Day"); nth("11", 4, 4, "Thanksgiving"); fix("12-25", "Weihnachten");
  return out;
}

function rkSixHoliday(iso) {
  const fixed = { "01-01": "Neujahr", "01-02": "Berchtoldstag", "05-01": "Tag der Arbeit", "08-01": "Bundesfeier", "12-24": "Heiligabend", "12-25": "Weihnachten", "12-26": "Stephanstag", "12-31": "Silvester" };
  const easter = easterSunday(Number(iso.slice(0, 4)));
  return fixed[iso.slice(5)] || { [addDays(easter, -2)]: "Karfreitag", [addDays(easter, 1)]: "Ostermontag", [addDays(easter, 39)]: "Auffahrt", [addDays(easter, 50)]: "Pfingstmontag" }[iso] || "";
}

// Kalenderwoche nach ISO: Der Donnerstag bestimmt das Jahr
function rkWeek(monday) {
  const thu = addDays(monday, 3);
  return Math.floor((Date.parse(thu) - Date.parse(`${thu.slice(0, 4)}-01-01`)) / 6048e5) + 1;
}

// Ein Jahr als Wochen mit je 7 Plätzen (Mo–So). Plätze ausserhalb des Jahres sind null.
function rkYear(y) {
  const us = rkUsHolidays(y), weeks = [];
  let mon = `${y}-01-01`;
  mon = addDays(mon, -((new Date(mon).getUTCDay() + 6) % 7));
  for (; mon <= `${y}-12-31`; mon = addDays(mon, 7)) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const d = addDays(mon, i);
      if (Number(d.slice(0, 4)) !== y) return null;
      const six = isTradingDay(d), open = i < 5 && !us[d];
      return { d, weekend: i > 4, six, us: open, max: six && open, sixName: rkSixHoliday(d), usName: us[d] || "" };
    });
    weeks.push({ kw: rkWeek(mon), days });
  }
  return weeks;
}

function rkYears(today) {
  const last = Math.max(RK_START, Number(today.slice(0, 4)));
  return Array.from({ length: last - RK_START + 1 }, (_, i) => last - i);   // neustes Jahr zuoberst
}

function rkSum(weeks, filter) {
  const days = weeks.flatMap((w) => w.days).filter(Boolean), n = filter === "all" ? days.length : days.filter((x) => x[filter]).length;
  if (filter === "all") return `${n} Tage`;
  if (filter === "max") return `${n} gemeinsame Börsentage in ${weeks.filter((w) => w.days.some((x) => x?.max)).length} Wochen`;
  return `${n} Tage offen`;
}

// Farbe je Tag: day = neutral (Kalender oder noch kein Schlusskurs), off = geschlossen, up = Plus, dn = Minus, mix = unterschiedlich, none = unverändert
// Max vergleicht beide Börsen: grün oder rot nur, wenn beide gleich lagen
const rkSign = (v) => v > 0 ? "up" : v < 0 ? "dn" : v === 0 ? "none" : "day";
function rkTone(x, filter, data) {
  if (filter === "all") return "day";
  if (!x[filter]) return "off";
  if (filter !== "max") return rkSign(data[filter][x.d]);
  const a = rkSign(data.six[x.d]), b = rkSign(data.us[x.d]);
  if (a === "day" || b === "day") return "day";
  return a === "none" || b === "none" ? "none" : a === b ? a : "mix";
}

// Bei "Plus" oder "Minus" werden alle übrigen Tage zum grauen Strich
const rkHidden = (tone, filter, mode) => filter !== "all" && mode !== "both" && tone !== mode;

// Form je Tag: "" = Viereck, flat = grauer Strich, edge = Rechteck am Anfang und Ende der Börsenwoche
function rkShape(x, days, filter) {
  if (filter !== "max") return "";
  if (!x.max) return "flat";
  const open = days.filter((q) => q?.max);
  return x === open[0] || x === open.at(-1) ? "edge" : "";
}

function rkLegend(weeks, filter, mode, data) {
  if (filter === "all") return [];
  const n = { up: 0, dn: 0, mix: 0, none: 0, off: 0 };
  for (const x of weeks.flatMap((w) => w.days).filter(Boolean)) n[rkTone(x, filter, data)]++;
  const list = filter === "max" ? [["up", `${n.up} beide Plus`], ["dn", `${n.dn} beide Minus`], ["mix", `${n.mix} verschieden`]]
    : [["up", `${n.up} Plus`], ["dn", `${n.dn} Minus`], ["none", `${n.none} unverändert`], ["off", `${n.off} zu`]];
  return list.filter(([t]) => !rkHidden(t, filter, mode));
}

function rkText(x) {
  const day = new Date(x.d).toLocaleDateString("de-CH", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" });
  if (x.weekend) return `${day}: Wochenende, beide Börsen geschlossen`;
  const word = (v) => v > 0 ? "im Plus" : v < 0 ? "im Minus" : v === 0 ? "unverändert" : "offen, noch kein Schlusskurs";
  const part = (name, k, why) => `${name} ${x[k] ? word(rkData[k][x.d]) : `geschlossen (${why})`}`;
  return `${day}: ${part("SIX", "six", x.sixName)}, ${part("NYSE", "us", x.usName)}`;
}

function rkYearHtml(y, today) {
  const weeks = rkYear(y), rows = [weeks.slice(0, 1)];   // erste Woche allein, danach 4 Wochen pro Zeile
  for (let i = 1; i < weeks.length; i += 4) rows.push(weeks.slice(i, i + 4));
  const cell = (x, days) => {
    if (!x) return "<b></b>";
    const tone = rkTone(x, rkUi.filter, rkData), hide = rkHidden(tone, rkUi.filter, rkUi.mode);
    return `<i data-rk-day="${x.d}" data-shape="${hide ? "flat" : rkShape(x, days, rkUi.filter)}" data-tone="${hide ? "off" : tone}"${x.d === today ? " data-today" : ""}${x.d === rkUi.pick ? " data-pick" : ""}></i>`;
  };
  return `<h3 class="rk__sum num">${y}: ${rkSum(weeks, rkUi.filter)}</h3><p class="rk__legend num">${rkLegend(weeks, rkUi.filter, rkUi.mode, rkData).map(([t, label]) => `<span>${t ? `<i data-tone="${t}"></i>` : ""}${label}</span>`).join("")}</p>${rows.map((r) =>
    `<div class="rk__row"><span class="num">KW ${r[0].kw}${r.length > 1 ? `–${r.at(-1).kw}` : ""}</span>${r.map((w) => `<div class="rk__week">${w.days.map((x) => cell(x, w.days)).join("")}</div>`).join("")}</div>`).join("")}`;
}

function rkInfo() {
  if (rkData.failed) return "Kurse gerade nicht verfügbar, darum fehlen Plus und Minus.";
  const x = rkUi.pick && rkYear(Number(rkUi.pick.slice(0, 4))).flatMap((w) => w.days).find((q) => q?.d === rkUi.pick);
  return x ? rkText(x) : `${RK_SOURCE[rkUi.filter] || ""} ${RK_HINT}`.trim();
}

const rkNum = (v, n = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(n)}`;

// Chart in % seit Kauf. lines: [{ name, color, rows: [[Datum, %], …] }]
function rkChart(lines) {
  const W = 360, H = rkUi.h, L = 46, R = 4, T = 8, B = 20, all = lines.flatMap((l) => l.rows.map((r) => r[1])), lo = Math.min(-1, ...all), hi = Math.max(1, ...all);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => (hi - lo) / s <= 6) || 1000, min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step;
  const days = lines[0].rows.map((r) => r[0]), x = (i) => L + (days.length > 1 ? i / (days.length - 1) : 0) * (W - L - R), y = (v) => T + (max - v) / (max - min) * (H - T - B);
  const date = (d) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.${d.slice(2, 4)}`, grid = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="Seit ${date(days[0])}: ${lines.map((l) => `${l.name} ${rkNum(l.rows.at(-1)[1])} %`).join(", ")}">
    ${grid.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" data-zero="${v === 0}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${rkNum(v, 0)} %</text>`).join("")}
    <text x="${L}" y="${H - 4}">${date(days[0])}</text>${days.length > 1 ? `<text x="${W - R}" y="${H - 4}" text-anchor="end">${date(days.at(-1))}</text>` : `<text x="${(W + L) / 2}" y="${y(0) - 12}" text-anchor="middle">Start. Erster Wert nach US-Börsenschluss</text>`}
    ${lines.map((l) => days.length > 1 ? `<polyline data-rk-line="${l.key || ""}" style="stroke:${l.color}" points="${l.rows.map((r, i) => `${x(i).toFixed(1)},${y(r[1]).toFixed(1)}`).join(" ")}"/>` : "").join("")}</svg>`;
}

// Quadrant: rechts = vor dem ETF seit Kauf, oben = Vorsprung in den letzten 5 Handelstagen gewachsen. Verkaufte Aktien fehlen, ihr Ergebnis steht fest
const RK_WEEK = 5, RK_VIEWS = [["line", "Verlauf"], ["quad", "Quadrant"]];
const RK_FIELD = { up: ["läuft", "#2DD4A7"], warn: ["lässt nach", "#FFC94A"], back: ["holt auf", "#FFC94A"], dn: ["fällt zurück", "#FF6B81"] };   // grün = beides besser als der ETF, gelb = eines von beiden, rot = keines
function rkField(t) {
  const n = t.days.length - 1, from = Math.max(0, n - RK_WEEK);
  return t.list.filter((s) => !s.sold).map((s) => {
    const lead = (i) => s.value[i] / t.etf[i], x = (lead(n) - 1) * 100, y = (lead(n) / lead(from) - 1) * 100;
    return { key: s.key, name: s.name, x, y, field: x >= 0 ? (y >= 0 ? "up" : "warn") : y >= 0 ? "back" : "dn" };
  });
}

// Liste: Lauf der letzten 5 Handelstage, gewichtet mit den Ausschlägen (Quotient aus dem Fenster). Ein Plus wird geteilt, ein Minus malgenommen:
// Unruhe kostet so in beiden Fällen Punkte. Verkaufte am Schluss
const rkScore = (run, ratio) => { const q = Math.max(ratio || 1, 0.5); return Math.round((run >= 0 ? run / q : run * q) * 10) / 10; };
function rkSorted(t, stocks = {}, etf = {}) {
  const pts = Object.fromEntries(rkField(t).map((p) => [p.key, rkScore(p.y, stocks[p.key] && rkSwing(stocks[p.key].growth, etf)?.ratio)])), rank = (s) => s.sold ? -Infinity : pts[s.key];
  return t.list.map((s) => ({ ...s, score: s.sold ? null : pts[s.key] })).sort((a, b) => rank(b) === rank(a) ? 0 : rank(b) - rank(a));
}

// Breite eines Namens in der Schrift des Quadranten, ohne Browser (Tests) geschätzt
let rkPen = null;
function rkWidth(text) {
  try { rkPen ||= document.createElement("canvas").getContext("2d"); rkPen.font = `14px ${getComputedStyle(document.body).fontFamily}`; return rkPen.measureText(text).width + 1; }
  catch { return text.length * 8; }
}

function rkQuad(points, sel) {
  const W = 360, H = rkUi.h, L = 1, R = W - 1, T = 4, B = H - 1, mx = (L + R) / 2, my = (T + B) / 2;
  const far = points.map((p) => Math.abs(p.x)).sort((a, b) => a - b), reach = far[Math.max(0, Math.ceil(far.length * 0.8) - 1)] || 1;   // Ausreisser kleben am Rand, sonst wären die anderen ein Klumpen
  const mxv = [5, 10, 20, 30, 50, 100, 200, 500].find((s) => s >= reach) || 1000, myv = Math.max(2, ...points.map((p) => Math.abs(p.y)));   // oben und unten bleibt Platz für die Feldnamen
  const area = (x, y, tx, ty, end, f) => `<rect class="rk__area" x="${x + (x === mx ? 2 : 0)}" y="${y + (y === my ? 2 : 0)}" width="${mx - L - 2}" height="${my - T - 2}" rx="8" style="stroke:${RK_FIELD[f][1]}"/><text class="rk__field" x="${tx}" y="${ty}"${end ? ' text-anchor="end"' : ""} style="fill:${RK_FIELD[f][1]}">${RK_FIELD[f][0]}</text>`;
  const taken = [[R - 80, T, R, T + 22], [R - 85, B - 22, R, B], [L, T, L + 70, T + 22], [L, B - 22, L + 90, B], [mx - 3, T, mx + 3, B], [L, my - 2, R, my + 2]];
  const free = (b) => !taken.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]);
  const dots = points.map((p) => {
    const px = Math.min(R - 11, Math.max(L + 11, mx + p.x / mxv * (mx - L))), at = my - p.y / myv * (my - T - 32), py = p.y >= 0 ? Math.min(at, my - 11) : Math.max(at, my + 11);   // Abstand zum Rahmen
    return { ...p, px, py, label: p.name };
  });
  // Liegen zwei Punkte fast auf gleicher Höhe, rücken sie auf eine Zeilenhöhe auseinander, damit jeder Name mittig neben seinem Punkt steht
  for (let k = 0; k < 40; k++) dots.forEach((a) => dots.forEach((b) => {
    if (a === b || a.py > b.py || (a.py === b.py && a.key > b.key) || (a.py < my) !== (b.py < my) || Math.abs(a.px - b.px) > 120 || b.py - a.py >= 15) return;
    const top = a.py < my ? T + 11 : my + 11, end = a.py < my ? my - 11 : B - 11, mid = Math.min(end - 7.6, Math.max(top + 7.6, (a.py + b.py) / 2));
    [a.py, b.py] = [mid - 7.6, mid + 7.6];
  }));
  dots.forEach((p) => taken.push([p.px - 6, p.py - 6, p.px + 6, p.py + 6]));
  // Namen: nächster freier Platz im Feld des Punkts. Ist keiner frei, bleibt der Name weg (steht in der Liste), statt einen anderen zu überdecken
  const names = [...dots].sort((a, b) => (b.key === sel) - (a.key === sel) || a.px - b.px).map((p) => {
    const w = rkWidth(p.label), x0 = p.px < mx ? L : mx, y0 = p.py < my ? T : my, gap = (a, b) => Math.hypot(Math.max(a - p.px, p.px - a - w, 0), Math.max(Math.abs(b - p.py) - 7, 0) * 1.4);
    const spots = [[p.px + 9, p.py], [p.px - 9 - w, p.py]];
    for (let b = y0 + 9; b <= y0 + my - T - 9; b += 3) for (let a = x0 + 8; a + w <= x0 + mx - L - 6; a += 4) spots.push([a, b]);
    const beside = (m) => m === spots[0] || m === spots[1] ? 0 : 1;   // direkt neben dem Punkt liest es sich am besten
    const ok = spots.filter(([a, b]) => a > x0 + 7 && a + w < x0 + mx - L - 2 && b > y0 + 8 && b < y0 + my - T - 8 && free([a, b - 7, a + w, b + 7])).sort((m, n) => beside(m) - beside(n) || gap(...m) - gap(...n))[0];
    if (!ok) return "";
    const [x, y] = ok, cx = Math.max(x, Math.min(x + w, p.px));
    taken.push([x, y - 7, x + w, y + 7]);
    return `${Math.hypot(cx - p.px, y - p.py) > 17 ? `<line x1="${p.px.toFixed(1)}" y1="${p.py.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(y + (y < p.py ? 8 : -8)).toFixed(1)}" data-link="true"/>` : ""}<text class="rk__name" data-rk-dot="${p.key}" x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}"${p.key === sel ? ' data-on="true"' : ""}>${esc(p.label)}</text>`;
  });
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(points.map((p) => `${p.name} ${RK_FIELD[p.field][0]}`).join(", "))}">
    ${area(L, T, L + 8, T + 16, false, "back")}${area(mx, T, R - 8, T + 16, true, "up")}${area(L, my, L + 8, B - 8, false, "dn")}${area(mx, my, R - 8, B - 8, true, "warn")}
    ${names.join("")}${dots.map((p) => `<circle data-rk-dot="${p.key}" cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${p.key === sel ? 8 : 6}" style="fill:${RK_FIELD[p.dot || p.field][1]}"${p.key === sel ? ' data-on="true"' : ""}/>`).join("")}</svg>`;
}

// Chart so hoch, dass die ganze Kachel ohne Scrollen auf den Bildschirm passt
function rkFit() {
  const card = document.querySelector("#raketenSheet .rk--top"), svg = card?.querySelector(".rk__chart");
  if (!svg || $("raketenSheet").hidden) return false;
  const box = svg.getBoundingClientRect(), free = screenHeight() - (card.getBoundingClientRect().bottom + scrollY) - 8;
  if (!box.width) return false;
  const h = Math.round(Math.min(Math.max((box.height + free) * 360 / box.width, 130), rkUi.view === "quad" ? 600 : 340));
  if (Math.abs(h - rkUi.h) < 2) return false;
  rkUi.h = h;
  return true;
}

// Was die Firma macht, ein Satz im Detailfenster (02.01.2027). Fehlt eine neue Aktie hier, bleibt die Zeile weg
const RK_ABOUT = {
  DIS: "Filme, Streaming (Disney+), Sportsender ESPN und Freizeitparks.",
  MSI: "Motorola Solutions: Funkgeräte und Leitstellen für Polizei und Rettung. Keine Handys.",
  DGX: "Quest Diagnostics: Labortests für Ärzte und Spitäler in den USA.",
  REGN: "Biotech: Medikamente gegen Augenleiden, Entzündungen und Krebs.",
  SN: "Staubsauger (Shark) und Küchengeräte (Ninja).",
  LYV: "Grösster Konzertveranstalter der Welt, dazu der Ticketverkauf Ticketmaster.",
  BIIB: "Biotech: Medikamente gegen Multiple Sklerose, Alzheimer und seltene Krankheiten.",
  VRSN: "Verwaltet die Internet-Adressen .com und .net und verdient an jeder mit.",
  TSN: "Grosser US-Fleischkonzern: Poulet, Rind, Schwein und Fertigprodukte.",
  PG: "Procter & Gamble: Alltagsmarken wie Pampers, Gillette, Ariel und Oral-B.",
};

const RK_LINE = { basket: "var(--yellow)", etf: "#8FA1B8", stock: "var(--accent)" };
function rkTestHtml(model) {
  const t = rkTest(rkData.stocks, rkData.etf);
  if (!t) return "";
  const pct = (v) => t.days.map((d, i) => [d, (v[i] - 1) * 100]), pick = t.list.find((s) => s.key === rkUi.stock), last = (rows) => `${rkNum(rows.at(-1)[1])} %`;
  const lines = [{ key: "etf", name: "Welt-ETF", color: RK_LINE.etf, rows: pct(t.etf) }, { key: "basket", name: "Korb", color: RK_LINE.basket, rows: pct(t.basket) }, ...(pick ? [{ key: pick.key, name: pick.name, color: RK_LINE.stock, rows: pct(pick.value) }] : [])];
  const trend = (s) => s.sold ? { level: "dn", word: `Verkauft am ${rkDay(s.sold)}`, text: "unter 200-Tage-Schnitt" } : rkTrend(rkData.stocks[s.key].growth, rkData.etf);
  const now = pick && trend(pick), m = pick && rkData.stocks[pick.key].news, news = /^https:\/\//.test(m?.link || "") ? m : null;
  const quad = rkUi.view === "quad", field = quad ? rkField(t).map((p) => ({ ...p, dot: trend(p).level })) : [];   // Rahmen = Stand zum ETF, Punkt = Trend (gelb: macht Pause)
  return `<section class="card rk rk--top" data-window data-level="${model.overall}" aria-label="Zehn ruhige Aktien gegen den Welt-ETF">
    <div class="status-bar" role="button" tabindex="0" data-level="${model.overall}" data-tab="lage" data-focus="lage">${esc($("overallBar").textContent)}</div>
    <h2 class="rk__title">Wer schlägt den Welt-ETF?<small>Papiertest</small></h2>
    <div class="rk__tabs pranges">${RK_VIEWS.map(([k, label]) => `<button type="button" data-rk-view="${k}" aria-pressed="${k === rkUi.view}">${label}</button>`).join("")}</div>
    <div class="rk__frame" data-view="${rkUi.view}">${quad ? rkQuad(field, rkUi.stock) : rkChart(lines)}
    <p class="rk__legend num">${quad ? "<span>← hinter dem ETF</span><span>vor dem ETF →</span>" : [lines[1], lines[0], ...lines.slice(2)].map((l) => `<span><i style="background:${l.color}"></i>${l.name} ${last(l.rows)}</span>`).join("")}</p></div>
    ${quad ? "" : `<div class="rk__list num">${rkSorted(t, rkData.stocks, rkData.etf).map((s) => `<button type="button" data-rk-stock="${s.key}" aria-pressed="${s.key === rkUi.stock}"><i data-dir="${trend(s).level}"></i><b>${esc(s.name)}</b><em data-dir="${s.score > 0 ? "up" : s.score < 0 ? "dn" : ""}">${s.sold ? "verkauft" : rkNum(s.score)}</em></button>`).join("")}</div>`}
    <div class="rk__now">${pick ? `<p><strong data-dir="${now.level}">${now.word}</strong>${now.text ? `, ${now.text}` : ""}</p>${news ? `<a href="${esc(news.link)}" target="_blank" rel="noopener" lang="en">${Number(news.datum.slice(8))}.${Number(news.datum.slice(5, 7))}. ${esc(news.titel)}</a>` : ""}`
      : quad ? "<p>Höhe: Lauf zum ETF, letzte 5 Börsentage.</p><p>Punkt gelb: Pause, rot: fällt. Antippen: letzte 4 Wochen.</p>" : "<p>Punkte: Lauf über 5 Tage, Ausschläge kosten Punkte.</p><p>Aktie antippen, dann ihre Linie: letzte 4 Wochen.</p>"}</div></section>`;
}

function raketenPage(model, fitted) {
  if (curPage !== "raketen") [rkUi.stock, rkUi.view] = ["", "line"];   // beim Verlassen zurücksetzen: Die Seite startet immer mit Korb und Welt-ETF
  const today = zurichToday(), press = (kind, list, on) => list.map(([k, label]) => `<button type="button" data-rk-${kind}="${k}" aria-pressed="${k === on}">${label}</button>`).join("");
  rkModel = model;
  rkLoad();
  $("raketenSheet").innerHTML = `${rkTestHtml(model)}<section class="card rk" aria-label="Zeitstrahl der Börsentage">
    <h2 class="rk__title">Börsentage</h2>
    <div class="pranges rk__btns">${press("filter", RK_FILTERS, rkUi.filter)}</div>
    <div class="pranges rk__btns rk__mode">${rkUi.filter === "all" ? "<span>Reiner Kalender, ohne Kurse</span>" : press("mode", RK_MODES, rkUi.mode)}</div>
    ${rkYears(today).map((y) => rkYearHtml(y, today)).join("")}
    <p class="rk__info" aria-live="polite">${rkInfo()}</p></section>`;
  if (!fitted && rkFit()) raketenPage(model, true);
}

// Fenster «letzte 4 Wochen»: Kursverlauf, tägliche Ausschläge und der Quotient dazu
const RK_DAYS = 20, RK_BAR = 4;   // Börsentage im Fenster; Balken reichen bei jeder Aktie bis ±4 %, damit sie untereinander vergleichbar sind
const RK_CALM = [[1.25, "ruhig", "up"], [2, "mittel", "warn"], [Infinity, "unruhig", "dn"]];
// Quotient = mittlerer Tagesausschlag (ohne Vorzeichen) geteilt durch den des Welt-ETF an denselben Tagen
function rkSwing(growth, etf) {
  const days = Object.keys(growth).filter((d) => d in etf).sort().slice(-RK_DAYS - 1), n = days.length - 1;
  if (n < 5) return null;
  const moves = (g) => days.slice(1).map((d, i) => (g[d] / g[days[i]] - 1) * 100), size = (m) => m.reduce((a, b) => a + Math.abs(b), 0) / m.length;
  const own = moves(growth), ref = size(moves(etf)), line = (g) => days.map((d) => (g[d] / g[days[0]] - 1) * 100), v = days.map((d) => growth[d]);
  let high = 0, fall = { pct: 0, from: 0, to: 0 };
  v.forEach((x, i) => { if (x > v[high]) high = i; const pct = (x / v[high] - 1) * 100; if (pct < fall.pct) fall = { pct, from: high, to: i }; });
  const ratio = ref ? size(own) / ref : 0, calm = RK_CALM.find(([max]) => Math.round(ratio * 100) / 100 < max);
  return { days, own, line: line(growth), etf: line(etf), avg: size(own), ref, ratio, word: calm[1], level: calm[2], fall, plus: own.filter((x) => x > 0).length, best: Math.max(...own), worst: Math.min(...own) };
}

function rkSwingSvg(s, color, H = 372) {   // H: Höhe, damit das Fenster genau so hoch wird wie die Kachel
  const W = 360, L = 46, R = 4, T = 8, H1 = Math.round((H - 64) * 0.63), T2 = H1 + 36, H2 = H - 28 - T2, n = s.days.length - 1, all = [...s.line, ...s.etf], lo = Math.min(-1, ...all), hi = Math.max(1, ...all);
  const step = [1, 2, 5, 10, 20, 50, 100].find((x) => (hi - lo) / x <= 5) || 200, min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step;
  const slot = (W - L - R) / n, x = (i) => L + i * slot, y = (v) => T + (max - v) / (max - min) * H1, mid = T2 + H2 / 2, len = (v) => Math.min(Math.abs(v), RK_BAR) / RK_BAR * H2 / 2;
  const pts = (rows, from = 0) => rows.map((v, i) => `${x(i + from).toFixed(1)},${y(v).toFixed(1)}`).join(" "), date = (d) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;
  const grid = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kursverlauf und tägliche Ausschläge der letzten ${n} Börsentage">
    ${grid.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" data-zero="${v === 0}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${rkNum(v, 0)} %</text>`).join("")}
    <polyline style="stroke:${RK_LINE.etf}" points="${pts(s.etf)}"/><polyline style="stroke:${color}" points="${pts(s.line)}"/>
    ${s.fall.pct < 0 ? `<polyline style="stroke:var(--red);stroke-width:3" points="${pts(s.line.slice(s.fall.from, s.fall.to + 1), s.fall.from)}"/>` : ""}
    ${[RK_BAR, 0, -RK_BAR].map((v) => `<text x="${L - 5}" y="${mid - v / RK_BAR * H2 / 2 + 4}" text-anchor="end">${rkNum(v, 0)} %</text>`).join("")}
    <line x1="${L}" x2="${W - R}" y1="${mid}" y2="${mid}" data-zero="true"/>
    ${s.own.map((v, i) => `<rect x="${(x(i) + slot * 0.18).toFixed(1)}" y="${(v >= 0 ? mid - len(v) : mid).toFixed(1)}" width="${(slot * 0.64).toFixed(1)}" height="${Math.max(len(v), 0.5).toFixed(1)}" rx="1.5" style="fill:var(--${v >= 0 ? "green" : "red"})"/>`).join("")}
    ${[1, -1].map((k) => `<line x1="${L}" x2="${W - R}" y1="${mid - k * len(s.ref)}" y2="${mid - k * len(s.ref)}" data-ref="true"/>`).join("")}
    ${s.own.map((v, i) => Math.abs(v) > RK_BAR ? `<text class="rk__over" x="${Math.min(W - R - 20, Math.max(L + 20, x(i) + slot / 2)).toFixed(1)}" y="${v > 0 ? T2 - 5 : T2 + H2 + 11}" text-anchor="middle">${rkNum(v)} %</text>` : "").join("")}
    <text x="${L}" y="${H - 1}">${date(s.days[0])}</text><text x="${W - R}" y="${H - 1}" text-anchor="end">${date(s.days.at(-1))}</text></svg>`;
}

function rkOpen(key) {
  const t = rkTest(rkData.stocks, rkData.etf), sheet = $("chartSheet"), stock = rkData.stocks[key];
  if (!t || !sheet) return;
  const name = stock?.name || (key === "etf" ? "Welt-ETF" : "Korb"), growth = stock?.growth || (key === "etf" ? rkData.etf : Object.fromEntries(t.days.map((d, i) => [d, t.basket[i]])));
  const s = rkSwing(growth, rkData.etf), color = stock ? RK_LINE.stock : key === "etf" ? "var(--text)" : RK_LINE.basket;
  if (!s) return;
  const fact = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
  sheet.dataset.kind = "raketen";
  showSheet((grow) => `<div class="sheet__box rk__win" role="dialog" aria-modal="true" aria-label="${esc(name)}, letzte ${s.own.length} Börsentage">
    <div class="sheet__head"><span>${esc(name)} ${rkNum(s.line.at(-1))} % · letzte ${s.own.length} Börsentage</span><button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${RK_ABOUT[key] ? `<p class="rk__about">${esc(RK_ABOUT[key])}</p>` : ""}
    <div class="rk__ratio num" data-level="${s.level}"><b>${s.ratio.toFixed(1)}×</b><p><strong>${key === "etf" ? "Massstab" : s.word}</strong> Ausschläge pro Tag im Schnitt ${s.avg.toFixed(1)} %, beim Welt-ETF ${s.ref.toFixed(1)} %.</p></div>
    ${rkSwingSvg(s, color, 372 + grow)}
    <p class="rk__legend num"><span><i style="background:${color}"></i>${esc(name)}</span>${key === "etf" ? "" : `<span><i style="background:${RK_LINE.etf}"></i>Welt-ETF ${rkNum(s.etf.at(-1))} %</span>`}<span><i style="background:var(--red)"></i>Rückschlag</span></p>
    <div class="rk__facts num">${fact("Max. Rückschlag", `${rkNum(s.fall.pct)} %`)}${fact("Tage im Plus", `${s.plus} von ${s.own.length}`)}${fact("Stärkster Tag", `${rkNum(s.best)} %`)}${fact("Schwächster Tag", `${rkNum(s.worst)} %`)}</div>
    <p class="rk__note">Balken: Veränderung pro Tag. Gestrichelt: üblicher ETF-Tag.</p></div>`);
}

// Tipp auf eine Kurve im Verlauf: nächste Linie im Umkreis eines Fingers
function rkCurve(ev) {
  const svg = ev.target.closest('.rk__frame[data-view="line"] svg'), m = svg?.getScreenCTM();
  if (!m) return "";
  const px = (ev.clientX - m.e) / m.a, py = (ev.clientY - m.f) / m.d;
  const away = (line) => { const p = [...line.points]; return Math.min(...p.slice(1).map((b, i) => { const a = p[i], dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - a.x - k * dx, py - a.y - k * dy); })); };
  return [...svg.querySelectorAll("polyline")].map((l) => [away(l), l.dataset.rkLine]).filter(([d]) => d < 26).sort((a, b) => a[0] - b[0])[0]?.[1] || "";
}

// Tipp im Quadranten: Name oder nächster Punkt im Umkreis eines Fingers
function rkNear(ev) {
  const svg = ev.target.closest('.rk__frame[data-view="quad"] svg');
  if (!svg) return "";
  if (ev.target.dataset.rkDot) return ev.target.dataset.rkDot;
  const far = (c) => { const b = c.getBoundingClientRect(); return Math.hypot(b.x + b.width / 2 - ev.clientX, b.y + b.height / 2 - ev.clientY); };
  return [...svg.querySelectorAll("circle")].map((c) => [far(c), c.dataset.rkDot]).filter(([d]) => d < 28).sort((a, b) => a[0] - b[0])[0]?.[1] || "";
}

$("raketenSheet")?.addEventListener("click", (ev) => {
  const dot = rkNear(ev);
  if (dot) { rkUi.stock = dot; raketenPage(rkModel); rkOpen(dot); return; }
  const curve = rkCurve(ev);
  if (curve) { rkOpen(curve); return; }
  const btn = ev.target.closest("button"), day = ev.target.closest("[data-rk-day]");
  const kind = btn && ["filter", "mode", "stock", "view"].find((k) => btn.hasAttribute(`data-rk-${k}`)), value = kind && btn.getAttribute(`data-rk-${kind}`);
  if (kind) { rkUi[kind] = kind === "stock" && rkUi.stock === value ? "" : value; if (kind === "filter") rkUi.pick = ""; }
  else if (day) rkUi.pick = day.dataset.rkDay;
  else return;
  raketenPage(rkModel);
  if (kind) document.querySelector(`[data-rk-${kind}="${value}"]`)?.focus({ preventScroll: true });
});
