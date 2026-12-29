// Kursraketen (Houston): Zeitstrahl der Börsentage mit Plus- und Minustagen je Börse. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

const RK_START = 2026;   // erstes Jahr im Zeitstrahl, jedes weitere kommt am 1. Januar von selbst dazu
const RK_FILTERS = [["all", "Alle Tage"], ["six", "Schweiz (SIX)"], ["us", "USA (NYSE)"], ["max", "Max (beide offen)"]];
const RK_MODES = [["up", "Plus"], ["dn", "Minus"], ["both", "Beides"]];   // welche Tage farbig sind, gilt für Schweiz, USA und Max
const RK_SOURCE = { six: "Kurs: Vanguard All-World (VWRA), SIX, CHF.", us: "Kurs: Vanguard Total World (VT), NYSE Arca, USD.", max: "Kurse: VWRA (SIX, CHF) und VT (NYSE Arca, USD)." };
const RK_HINT = "Kästchen antippen für Datum und Status.";
const rkUi = { filter: "all", mode: "both", pick: "" };
const rkData = { six: {}, us: {}, at: 0, failed: false };   // je Börse: Datum → 1 Plus, -1 Minus, 0 unverändert

// Plus oder Minus gegenüber dem letzten Handelstag derselben Börse. Eine Ausschüttung zählt mit, sonst sähe der Ausschüttungstag wie ein Verlust aus
function rkMoves(part) {
  const closes = Object.assign({}, ...Object.values(part?.schlusskurse || {})), paid = part?.ausschuettungen || {}, days = Object.keys(closes).sort();
  return Object.fromEntries(days.slice(1).map((d, i) => [d, Math.sign(Math.round((closes[d] + (paid[d] || 0) - closes[days[i]]) * 1e4))]));
}

function rkLoad() {
  if (Date.now() - rkData.at < 3e5) return;
  rkData.at = Date.now();
  fetch(`data/raketen.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((j) => { rkData.six = rkMoves(j.basisindex); rkData.us = rkMoves(j.us); rkData.failed = false; })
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

function raketenPage() {
  const today = zurichToday(), press = (kind, list, on) => list.map(([k, label]) => `<button type="button" data-rk-${kind}="${k}" aria-pressed="${k === on}">${label}</button>`).join("");
  rkLoad();
  $("raketenSheet").innerHTML = `<section class="card rk" aria-label="Zeitstrahl der Börsentage">
    <h2 class="rk__title">Kursraketen</h2>
    <div class="rk__filters">${press("filter", RK_FILTERS, rkUi.filter)}</div>
    <div class="rk__mode">${rkUi.filter === "all" ? "<span>Reiner Kalender, ohne Kurse</span>" : press("mode", RK_MODES, rkUi.mode)}</div>
    ${rkYears(today).map((y) => rkYearHtml(y, today)).join("")}
    <p class="rk__info" aria-live="polite">${rkInfo()}</p></section>`;
}

$("raketenSheet")?.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-rk-filter], [data-rk-mode]"), day = ev.target.closest("[data-rk-day]");
  if (btn?.dataset.rkFilter) { rkUi.filter = btn.dataset.rkFilter; rkUi.pick = ""; }
  else if (btn) rkUi.mode = btn.dataset.rkMode;
  else if (day) rkUi.pick = day.dataset.rkDay;
  else return;
  raketenPage();
  if (btn) document.querySelector(btn.dataset.rkFilter ? `[data-rk-filter="${rkUi.filter}"]` : `[data-rk-mode="${rkUi.mode}"]`).focus({ preventScroll: true });
});
