// Kursraketen (Houston): Zeitstrahl der Börsentage mit Plus- und Minustagen je Börse. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

const RK_START = 2026;   // erstes Jahr im Zeitstrahl, jedes weitere kommt am 1. Januar von selbst dazu
const RK_FILTERS = [["all", "Alle Tage"], ["six", "Schweiz"], ["us", "USA"], ["max", "Beide offen"]];
const RK_MODES = [["up", "Plus"], ["dn", "Minus"], ["both", "Beides"]];   // welche Tage farbig sind, gilt für Schweiz, USA und Max
const RK_SOURCE = { six: "Kurs: Vanguard All-World (VWRA), SIX, CHF.", us: "Kurs: Vanguard Total World (VT), NYSE Arca, USD.", max: "Kurse: VWRA (SIX, CHF) und VT (NYSE Arca, USD)." };
const RK_HINT = "Kästchen antippen für Datum und Status.";
const RK_SPANS = [[4, "4 Wochen"], [12, "12 Wochen"], [52, "1 Jahr"]];
const RK_COLORS = ["var(--yellow)", "var(--accent)", "var(--violet)"];   // je Aktie eine feste Farbe, Grün und Rot bleiben für den Trend
const rkUi = { filter: "all", mode: "both", pick: "", span: 12, h: 220 };   // h: Höhe des Charts, passt sich dem Bildschirm an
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

// Beide Verläufe der letzten Wochen, neu ab 0 %: [Datum, Aktie %, ETF %]
function rkChase(stock, etf, weeks) {
  const days = Object.keys(stock).filter((d) => d in etf).sort(), from = days.length ? addDays(days.at(-1), -7 * weeks) : "";
  const start = days.findLast((d) => d <= from) || days[0];
  return days.filter((d) => d >= start).map((d) => [d, (stock[d] / stock[start] - 1) * 100, (etf[d] / etf[start] - 1) * 100]);
}

// Vorsprung in %: so viel mehr Geld als mit dem ETF, neu ab 0 % beim Start des Zeitraums
const rkRel = (rows) => rows.map(([d, a, b]) => [d, ((1 + a / 100) / (1 + b / 100) - 1) * 100]);
function rkLead(stock, etf, weeks) {
  const end = rkRel(rkChase(stock, etf, weeks)).at(-1);
  return end ? Math.round(end[1] * 10) / 10 : null;
}

const rkDay = (d) => `${Number(d.slice(8))}. ${new Date(d).toLocaleDateString("de-CH", { timeZone: "UTC", month: "long" })}`;

// Verlauf im gewählten Zeitraum gegenüber dem ETF: ein Muster je Aktie, nur aus den Kursen abgeleitet
function rkCourse(rows) {
  const r = rkRel(rows).map((x) => 1 + x[1] / 100), n = r.length, end = r[n - 1], days = rows.map((x) => x[0]), pct = (v) => Math.round(Math.abs(v - 1) * 100);
  if (n < 10) return "Noch zu wenig Kurse";
  const lo = r.indexOf(Math.min(...r)), hi = r.lastIndexOf(Math.max(...r)), log = r.map(Math.log), move = log.slice(1).map((v, i) => v - log[i]), ahead = r.filter((v) => v > 1).length / (n - 1);
  let peak = 1, drop = 0;
  for (const v of r) { peak = Math.max(peak, v); drop = Math.min(drop, v / peak - 1); }
  const mid = (n - 1) / 2, avg = log.reduce((a, b) => a + b, 0) / n, cov = log.reduce((a, v, i) => a + (i - mid) * (v - avg), 0), fit = cov ** 2 / (log.reduce((a, _, i) => a + (i - mid) ** 2, 0) * log.reduce((a, v) => a + (v - avg) ** 2, 0) || 1);   // 1 = gerade Linie
  const own = (i) => { const v = Math.round(((1 + rows[i][1] / 100) / (1 + rows[i - 1][1] / 100) - 1) * 100); return `${v > 0 ? "+" : "−"}${Math.abs(v)} %`; };
  const front = ahead >= 0.9 ? ", fast immer vorne" : "";
  if (Math.abs(end - 1) < 0.03) return r[hi] - r[lo] < 0.06 ? "Läuft fast gleich wie der ETF" : "Auf und Ab, etwa gleichauf";
  if (end > 1) {
    const best = move.indexOf(Math.max(...move)) + 1;
    if (r[lo] <= 0.7) return `Aufholjagd, lag im ${rkDay(days[lo]).split(" ")[1]} ${pct(r[lo])} % hinten`;
    if (move[best - 1] >= log[n - 1] / 2 && move[best - 1] > 0.08) return `Grosser Sprung am ${rkDay(days[best])} (${own(best)})`;
    if (drop > -0.08) return `Stetiger Aufstieg${front}`;
    if (fit >= 0.6 && end >= r[hi] * 0.97) return `Aufstieg seit dem Tief vom ${rkDay(days[lo])}`;
    return `Berg und Tal${front || ", unter dem Strich vorne"}`;
  }
  const worst = move.indexOf(Math.min(...move)) + 1;
  if (move[worst - 1] <= log[n - 1] / 2 && move[worst - 1] < -0.08) return `Grosser Absturz am ${rkDay(days[worst])} (${own(worst)})`;
  return hi > 0 && r[hi] > 1.03 ? `Fällt zurück seit dem Hoch vom ${rkDay(days[hi])}` : `Liegt ${ahead === 0 ? "durchgehend" : "unter dem Strich"} zurück`;
}

// Läuft der Trend noch? Ein Satz je Aktie, nur aus den Kursen abgeleitet
const RK_NEW = 20, RK_PAUSE = 5;   // Handelstage: so lange gilt der Trend als frisch, ab dann heisst es Pause
function rkTrend(growth, etf) {
  const days = Object.keys(growth).sort(), v = days.map((d) => growth[d]), n = v.length - 1;
  const avg = (len, i) => i + 1 < len ? null : v.slice(i + 1 - len, i + 1).reduce((a, b) => a + b, 0) / len, a50 = avg(50, n), a200 = avg(200, n);
  if (a50 === null) return { level: "", word: "Noch zu wenig Kurse", text: "" };
  if (a200 !== null && v[n] < a200) return { level: "dn", word: "Trend gebrochen", text: "unter 200-Tage-Schnitt" };
  let i = n;
  const above = v[n] >= a50;
  while (i > 49 && (v[i - 1] >= avg(50, i - 1)) === above) i--;
  if (!above) return { level: "warn", word: "Warnung", text: `unter 50-Tage-Schnitt seit ${Number(days[i].slice(8))}.${Number(days[i].slice(5, 7))}.` };
  const out = (text) => ({ level: "up", word: "Trend läuft", text });
  if (i > 49 && n - i + 1 < RK_NEW) return out(`aber erst seit ${rkDay(days[i])}`);
  if (v[n] >= Math.max(...v)) return out("höchster Kurs seit einem Jahr");
  const shared = days.filter((d) => d in etf), rel = shared.map((d) => growth[d] / etf[d]), top = rel.lastIndexOf(Math.max(...rel));
  return out(rel.length - 1 - top >= RK_PAUSE ? `macht seit ${rkDay(shared[top])} Pause` : "nahe am Höchststand gegenüber dem ETF");
}

// Rangliste: Wer hat den ETF im gewählten Zeitraum am deutlichsten geschlagen?
function rkRank(stocks, etf, weeks) {
  return Object.entries(stocks).map(([key, s]) => ({ key, name: s.name, v: rkLead(s.growth, etf, weeks) })).filter((r) => r.v !== null).sort((a, b) => b.v - a.v);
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

// Ein Chart für alle: Vorsprung jeder Aktie auf den ETF in %, die Nulllinie ist der ETF
function rkChart(lines) {
  const W = 360, H = rkUi.h, L = 52, R = 4, T = 8, B = 20, all = lines.flatMap((l) => l.rows.map((r) => r[1])), lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => (hi - lo) / s <= 6) || 1000, min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step || step;
  const days = [...new Set(lines.flatMap((l) => l.rows.map((r) => r[0])))].sort(), x = (d) => L + days.indexOf(d) / (days.length - 1) * (W - L - R), y = (v) => T + (max - v) / (max - min) * (H - T - B);
  const date = (d) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.${d.slice(2, 4)}`, grid = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vorsprung auf den Welt-ETF: ${lines.map((l) => `${l.name} ${rkNum(l.rows.at(-1)[1], 0)} %`).join(", ")}">
    ${grid.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" data-zero="${v === 0}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${v === 0 ? "ETF" : `${rkNum(v, 0)} %`}</text>`).join("")}
    <text x="${L}" y="${H - 4}">${date(days[0])}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${date(days.at(-1))}</text>
    ${lines.map((l) => `<polyline style="stroke:${l.color}" points="${l.rows.map((r) => `${x(r[0]).toFixed(1)},${y(r[1]).toFixed(1)}`).join(" ")}"/>`).join("")}</svg>`;
}

// Chart so hoch, dass die ganze Kachel ohne Scrollen auf den Bildschirm passt
function rkFit() {
  const card = document.querySelector("#raketenSheet .rk--top"), svg = card?.querySelector(".rk__chart");
  if (!svg || $("raketenSheet").hidden) return false;
  const box = svg.getBoundingClientRect(), free = screenHeight() - (card.getBoundingClientRect().bottom + scrollY) - 8;
  if (!box.width) return false;
  const h = Math.round(Math.min(Math.max((box.height + free) * 360 / box.width, 130), 340));
  if (Math.abs(h - rkUi.h) < 2) return false;
  rkUi.h = h;
  return true;
}

function rkChaseHtml(press, model) {
  const keys = Object.keys(rkData.stocks), color = (k) => RK_COLORS[keys.indexOf(k) % RK_COLORS.length];
  const lines = keys.map((k) => ({ name: rkData.stocks[k].name, color: color(k), rows: rkRel(rkChase(rkData.stocks[k].growth, rkData.etf, rkUi.span)) })).filter((l) => l.rows.length > 1);
  if (!lines.length) return "";
  return `<section class="card rk rk--top" data-level="${model.overall}" aria-label="Aktien gegen Welt-ETF">
    <div class="status-bar" role="button" tabindex="0" data-level="${model.overall}" data-tab="lage" data-focus="lage">${esc($("overallBar").textContent)}</div>
    <h2 class="rk__title">Wer schlägt den Welt-ETF?<small>mehr als mit dem ETF</small></h2>
    ${rkChart(lines)}
    <div class="pranges rk__btns">${press("span", RK_SPANS, rkUi.span)}</div>
    <ol class="rk__rank">${rkRank(rkData.stocks, rkData.etf, rkUi.span).map((r, i) => {
      const s = rkData.stocks[r.key], t = rkTrend(s.growth, rkData.etf), m = /^https:\/\//.test(s.news?.link || "") ? s.news : null;
      return `<li><b style="color:${color(r.key)}">${i + 1}. ${r.name}</b><em class="num" data-dir="${r.v > 0 ? "up" : r.v < 0 ? "dn" : ""}">${rkNum(r.v, 0)} %</em>
        <p>${RK_SPANS.find((q) => q[0] === rkUi.span)[1]}: ${rkCourse(rkChase(s.growth, rkData.etf, rkUi.span))}</p>
        <p>Heute: <strong data-dir="${t.level}">${t.word}</strong>${t.text ? `, ${t.text}` : ""}</p>
        ${m ? `<a href="${esc(m.link)}" target="_blank" rel="noopener" lang="en">${Number(m.datum.slice(8))}.${Number(m.datum.slice(5, 7))}. ${esc(m.titel)}</a>` : ""}</li>`;
    }).join("")}</ol></section>`;
}

function raketenPage(model, fitted) {
  const today = zurichToday(), press = (kind, list, on) => list.map(([k, label]) => `<button type="button" data-rk-${kind}="${k}" aria-pressed="${k === on}">${label}</button>`).join("");
  rkModel = model;
  rkLoad();
  $("raketenSheet").innerHTML = `${rkChaseHtml(press, model)}<section class="card rk" aria-label="Zeitstrahl der Börsentage">
    <h2 class="rk__title">Börsentage</h2>
    <div class="pranges rk__btns">${press("filter", RK_FILTERS, rkUi.filter)}</div>
    <div class="pranges rk__btns rk__mode">${rkUi.filter === "all" ? "<span>Reiner Kalender, ohne Kurse</span>" : press("mode", RK_MODES, rkUi.mode)}</div>
    ${rkYears(today).map((y) => rkYearHtml(y, today)).join("")}
    <p class="rk__info" aria-live="polite">${rkInfo()}</p></section>`;
  if (!fitted && rkFit()) raketenPage(model, true);
}

$("raketenSheet")?.addEventListener("click", (ev) => {
  const btn = ev.target.closest("button"), day = ev.target.closest("[data-rk-day]");
  const kind = btn && ["filter", "mode", "span"].find((k) => btn.hasAttribute(`data-rk-${k}`)), value = kind && btn.getAttribute(`data-rk-${kind}`);
  if (kind) { rkUi[kind] = kind === "span" ? Number(value) : value; if (kind === "filter") rkUi.pick = ""; }
  else if (day) rkUi.pick = day.dataset.rkDay;
  else return;
  raketenPage(rkModel);
  if (kind) document.querySelector(`[data-rk-${kind}="${value}"]`).focus({ preventScroll: true });
});
