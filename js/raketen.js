// Kursraketen (Houston): Zeitstrahl der Börsentage mit Plus- und Minustagen je Börse. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

const RK_START = 2026;   // erstes Jahr im Zeitstrahl, jedes weitere kommt am 1. Januar von selbst dazu
const RK_FILTERS = [["all", "Alle Tage"], ["six", "Schweiz (SIX)"], ["us", "USA (NYSE)"], ["max", "Max (beide offen)"]];
const RK_MODES = [["up", "Plus"], ["dn", "Minus"], ["both", "Beides"]];   // welche Tage farbig sind, gilt für Schweiz, USA und Max
const RK_SOURCE = { six: "Kurs: Vanguard All-World (VWRA), SIX, CHF.", us: "Kurs: Vanguard Total World (VT), NYSE Arca, USD.", max: "Kurse: VWRA (SIX, CHF) und VT (NYSE Arca, USD)." };
const RK_HINT = "Kästchen antippen für Datum und Status.";
const RK_SPANS = [[4, "4 Wochen"], [12, "12 Wochen"], [52, "1 Jahr"]];
const RK_FLAT = 5;   // Abstand gilt als gleich, solange er sich um höchstens 5 Punkte ändert
const rkUi = { filter: "all", mode: "both", pick: "", stock: "", span: 12 };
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

// Veränderung des Abstands in Punkten: Rendite der Aktie minus Rendite des ETF
function rkLead(stock, etf, weeks) {
  const end = rkChase(stock, etf, weeks).at(-1), v = end ? Math.round((end[1] - end[2]) * 10) / 10 : null;
  return { v, dir: v === null ? "" : v > RK_FLAT ? "up" : v < -RK_FLAT ? "dn" : "flat" };
}

// Rangliste: Wer hat den ETF im gewählten Zeitraum am deutlichsten geschlagen?
function rkRank(stocks, etf, weeks) {
  return Object.entries(stocks).map(([key, s]) => ({ key, name: s.name, ...rkLead(s.growth, etf, weeks) })).filter((r) => r.v !== null).sort((a, b) => b.v - a.v);
}

function rkLoad() {
  if (Date.now() - rkData.at < 3e5) return;
  rkData.at = Date.now();
  fetch(`data/raketen.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((j) => { rkData.six = rkMoves(j.basisindex); rkData.us = rkMoves(j.us); rkData.failed = false;
      rkData.etf = rkGrowth(j.us);
      rkData.stocks = Object.fromEntries(Object.entries(j).filter(([k]) => !["basisindex", "us"].includes(k)).map(([k, p]) => [k, { name: p.name, growth: rkGrowth(p) }])); })
    .catch(() => { rkData.failed = !Object.keys(rkData.six).length; })
    .finally(raketenPage);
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

function rkChart(rows, name) {
  const W = 360, H = 190, L = 34, R = 8, T = 8, B = 20, all = rows.flatMap((r) => [r[1], r[2]]), lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => (hi - lo) / s <= 5) || 1000, min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step || step;
  const x = (i) => L + i / (rows.length - 1) * (W - L - R), y = (v) => T + (max - v) / (max - min) * (H - T - B);
  const line = (k) => rows.map((r, i) => `${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join(" "), date = (d) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.${d.slice(2, 4)}`;
  const grid = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name} ${rkNum(rows.at(-1)[1])} %, Welt-ETF ${rkNum(rows.at(-1)[2])} %">
    ${grid.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" data-zero="${v === 0}"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
    <text x="${L}" y="${H - 4}">${date(rows[0][0])}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${date(rows.at(-1)[0])}</text>
    <polyline data-line="etf" points="${line(2)}"/><polyline data-line="stock" points="${line(1)}"/></svg>`;
}

// Abstand als Fläche mit eigener Nulllinie: grün = Aktie vorne, rot = Aktie hinten
function rkGap(rows) {
  const W = 360, H = 84, L = 34, R = 8, T = 6, gap = rows.map((r) => r[1] - r[2]), hi = Math.max(0, ...gap), lo = Math.min(0, ...gap), span = hi - lo || 1;
  const x = (i) => L + i / (rows.length - 1) * (W - L - R), y = (v) => T + (hi - v) / span * (H - 2 * T), zero = y(0).toFixed(1);
  const pts = gap.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), area = `${L},${zero} ${pts} ${W - R},${zero}`;
  const label = (v) => Math.abs(y(v) - y(0)) > 11 ? `<text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${rkNum(v, 0)}</text>` : "";
  return `<svg class="rk__chart num" viewBox="0 0 ${W} ${H}" role="img" aria-label="Abstand zum Welt-ETF ${rkNum(gap.at(-1))} Punkte">
    <clipPath id="rkUp"><rect x="0" y="0" width="${W}" height="${zero}"/></clipPath><clipPath id="rkDn"><rect x="0" y="${zero}" width="${W}" height="${H}"/></clipPath>
    <g clip-path="url(#rkUp)"><polygon data-gap="up" points="${area}"/><polyline data-gap="up" points="${pts}"/></g><g clip-path="url(#rkDn)"><polygon data-gap="dn" points="${area}"/><polyline data-gap="dn" points="${pts}"/></g>
    <line x1="${L}" x2="${W - R}" y1="${zero}" y2="${zero}" data-zero="true"/><text x="${L - 5}" y="${Number(zero) + 4}" text-anchor="end">0</text>${label(hi)}${label(lo)}</svg>`;
}

// Die Jagd: Aktie gegen Welt-ETF, beide ab 0 %, dazu die Veränderung des Abstands
function rkChaseHtml(press) {
  const keys = Object.keys(rkData.stocks);
  if (!keys.length) return "";
  const rank = rkRank(rkData.stocks, rkData.etf, rkUi.span);
  if (!keys.includes(rkUi.stock)) rkUi.stock = rank[0]?.key || keys[0];
  const s = rkData.stocks[rkUi.stock], rows = rkChase(s.growth, rkData.etf, rkUi.span), end = rows.at(-1);
  if (rows.length < 2) return "";
  const word = { up: "▲ Abstand wächst", flat: "▬ Abstand bleibt gleich", dn: "▼ Abstand geht zurück" }, a = rkLead(s.growth, rkData.etf, 4), b = rkLead(s.growth, rkData.etf, 12);
  return `<section class="card rk" aria-label="Aktie gegen Welt-ETF">
    <h2 class="rk__title">Wer schlägt den Welt-ETF?</h2>
    <div class="rk__mode rk__mode--top">${press("span", RK_SPANS, rkUi.span)}</div>
    <div class="rk__rank num">${rank.map((r, i) => `<button type="button" data-rk-stock="${r.key}" aria-pressed="${r.key === rkUi.stock}"><span>${i + 1}.</span><b>${r.name}</b><em data-dir="${r.v > 0 ? "up" : r.v < 0 ? "dn" : ""}">${rkNum(r.v)}</em></button>`).join("")}</div>
    <p class="rk__sub num">Vorsprung auf den ETF in Punkten</p>
    <h3 class="rk__title">${s.name} gegen Welt-ETF</h3>
    <p class="rk__lead num" data-dir="${a.dir}"><b>${word[a.dir]}</b><strong>${rkNum(a.v)}</strong></p>
    <p class="rk__sub num">Punkte in 4 Wochen · in 12 Wochen ${rkNum(b.v)}</p>
    ${rkChart(rows, s.name)}
    <p class="rk__legend num"><span><i data-line="stock"></i>${s.name} ${rkNum(end[1])} %</span><span><i data-line="etf"></i>Welt-ETF (VT) ${rkNum(end[2])} %</span></p>
    <p class="rk__legend num"><span>Abstand ${rkNum(end[1] - end[2])} Punkte</span></p>
    ${rkGap(rows)}</section>`;
}

function raketenPage() {
  const today = zurichToday(), press = (kind, list, on) => list.map(([k, label]) => `<button type="button" data-rk-${kind}="${k}" aria-pressed="${k === on}">${label}</button>`).join("");
  rkLoad();
  $("raketenSheet").innerHTML = `${rkChaseHtml(press)}<section class="card rk" aria-label="Zeitstrahl der Börsentage">
    <h2 class="rk__title">Börsentage</h2>
    <div class="rk__filters">${press("filter", RK_FILTERS, rkUi.filter)}</div>
    <div class="rk__mode">${rkUi.filter === "all" ? "<span>Reiner Kalender, ohne Kurse</span>" : press("mode", RK_MODES, rkUi.mode)}</div>
    ${rkYears(today).map((y) => rkYearHtml(y, today)).join("")}
    <p class="rk__info" aria-live="polite">${rkInfo()}</p></section>`;
}

$("raketenSheet")?.addEventListener("click", (ev) => {
  const btn = ev.target.closest("button"), day = ev.target.closest("[data-rk-day]");
  const kind = btn && ["filter", "mode", "stock", "span"].find((k) => btn.hasAttribute(`data-rk-${k}`)), value = kind && btn.getAttribute(`data-rk-${kind}`);
  if (kind) { rkUi[kind] = kind === "span" ? Number(value) : value; if (kind === "filter") rkUi.pick = ""; }
  else if (day) rkUi.pick = day.dataset.rkDay;
  else return;
  raketenPage();
  if (kind) document.querySelector(`[data-rk-${kind}="${value}"]`).focus({ preventScroll: true });
});
