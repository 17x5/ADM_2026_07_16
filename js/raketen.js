// Kursraketen (Houston): Zeitstrahl der Börsentage. Greift nicht auf andere Seiten zu, nur auf logik.js, charts.js und app.js.
"use strict";

const RK_START = 2026;   // erstes Jahr im Zeitstrahl, jedes weitere kommt am 1. Januar von selbst dazu
const RK_FILTERS = [["all", "Alle Tage"], ["six", "Schweiz (SIX)"], ["us", "USA (NYSE)"], ["max", "Max (beide offen)"]];
const RK_HINT = "Kästchen antippen für Datum und Status. Umrandet: heute.";
const rkUi = { filter: "all", pick: "" };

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
  return `${n} Tage offen, ${days.length - n} geschlossen`;
}

// Form je Tag: "" = grünes Viereck, off = graues Viereck, flat = grauer Strich, edge = Rechteck am Anfang und Ende der Börsenwoche
function rkShape(x, days, filter) {
  if (filter === "all") return "";
  if (filter !== "max") return x[filter] ? "" : "off";
  if (!x.max) return "flat";
  const open = days.filter((q) => q?.max);
  return x === open[0] || x === open.at(-1) ? "edge" : "";
}

function rkText(x) {
  const day = new Date(x.d).toLocaleDateString("de-CH", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" });
  if (x.weekend) return `${day}: Wochenende, beide Börsen geschlossen`;
  const part = (name, open, why) => `${name} ${open ? "offen" : `geschlossen (${why})`}`;
  return `${day}: ${part("SIX", x.six, x.sixName)}, ${part("NYSE", x.us, x.usName)}`;
}

function rkYearHtml(y, today) {
  const weeks = rkYear(y), rows = [weeks.slice(0, 1)];   // erste Woche allein, danach 4 Wochen pro Zeile
  for (let i = 1; i < weeks.length; i += 4) rows.push(weeks.slice(i, i + 4));
  const cell = (x, days) => x ? `<i data-rk-day="${x.d}" data-shape="${rkShape(x, days, rkUi.filter)}"${x.d === today ? " data-today" : ""}${x.d === rkUi.pick ? " data-pick" : ""}></i>` : "<b></b>";
  return `<h3 class="rk__sum num">${y}: ${rkSum(weeks, rkUi.filter)}</h3>${rows.map((r) =>
    `<div class="rk__row"><span class="num">KW ${r[0].kw}${r.length > 1 ? `–${r.at(-1).kw}` : ""}</span>${r.map((w) => `<div class="rk__week">${w.days.map((x) => cell(x, w.days)).join("")}</div>`).join("")}</div>`).join("")}`;
}

function rkInfo() {
  const x = rkUi.pick && rkYear(Number(rkUi.pick.slice(0, 4))).flatMap((w) => w.days).find((q) => q?.d === rkUi.pick);
  return x ? rkText(x) : RK_HINT;
}

function raketenPage() {
  const today = zurichToday();
  $("raketenSheet").innerHTML = `<section class="card rk" aria-label="Zeitstrahl der Börsentage">
    <h2 class="rk__title">Kursraketen</h2>
    <div class="rk__filters">${RK_FILTERS.map(([k, label]) => `<button type="button" data-rk-filter="${k}" aria-pressed="${k === rkUi.filter}">${label}</button>`).join("")}</div>
    ${rkYears(today).map((y) => rkYearHtml(y, today)).join("")}
    <p class="rk__info" aria-live="polite">${rkInfo()}</p></section>`;
}

$("raketenSheet")?.addEventListener("click", (ev) => {
  const f = ev.target.closest("[data-rk-filter]"), day = ev.target.closest("[data-rk-day]");
  if (f) { rkUi.filter = f.dataset.rkFilter; rkUi.pick = ""; } else if (day) rkUi.pick = day.dataset.rkDay; else return;
  raketenPage();
  if (f) document.querySelector(`[data-rk-filter="${rkUi.filter}"]`).focus({ preventScroll: true });
});
