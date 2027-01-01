// ETF-Seite: Käufe, Chart, Aussicht, Steuern. Käufe bleiben im Browser.
"use strict";

// Mein ETF: eigene Käufe (Datum, Stück, Kurs), nur in diesem Browser gespeichert
const ETF_KEY = "etfBuys", ETF_FEE = 3;   // DEGIRO: rund 3 CHF pro ETF-Kauf an der SIX
// Von Hand nachzuführen: Steuerzahlen je Anteil (Kursliste der Steuerverwaltung, ab Februar)
const ETF_TAX = { 2025: { income: 1.773, value: 135.25 } }, ETF_TAX_DAY = "06-30";
const ETF_NAME = ["Vanguard FTSE All-World", "IE00BK5BQT80"];
// Welt-Aktien in CHF, Sept 2003 bis Dez 2026, ohne Dividenden, alle Börsentage der Phase (27.12.2026):
// [steigt > +5 %, seitwärts, fällt < −5 % nach 3 Monaten], höher nach 12 Monaten in %
const ETF_ODDS = { aufwaerts: [[33, 53, 14], 69], ruecksetzer: [[30, 54, 16], 63], abwaerts: [[39, 33, 28], 57], erholung: [[35, 49, 16], 80], alle: [[34, 50, 16], 71] };
const ETF_LAYERS = [["buys", "Käufe"], ["trend", "50/200 T"], ["high", "Hoch"], ["crash", "Crashs"]];   // ein- und ausblendbar (27.12.2026)
const ETF_RANGES = [["1 M", 31], ["6 M", 182], ["1 J", 365], ["3 J", 1095], ["10 J", 3653]];
// Geteilte Punkte für fremde Geräte: nur Datum, Art und Kurs, nie Stück oder Beträge. t: "k" = Kauf, "v" = Verkauf
let etfShared = [];
function etfPoints(v) {
  return (Array.isArray(v) ? v : []).filter((b) => b && /^\d{4}-\d\d-\d\d$/.test(b.d) && b.p > 0 && ["k", "v"].includes(b.t)).map((b) => ({ d: b.d, p: Number(b.p), t: b.t })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
function etfLoadShared() {
  return fetch(`data/trades.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : []).then((j) => { etfShared = etfPoints(j); if (model && etfShared.length && !etfUi.form) etfPage(model); }).catch(() => {});
}
const etfUi = { show: etfShow(), form: false, edit: null, range: 182, d: "", n: "", p: "", note: "" };
function etfShow(set) {   // sichtbare Ebenen, in diesem Browser gemerkt
  const all = Object.fromEntries(ETF_LAYERS.map(([k]) => [k, true]));
  try { if (set) localStorage.setItem("etfShow", JSON.stringify(set)); const s = JSON.parse(localStorage.getItem("etfShow")); for (const k in all) if (typeof s?.[k] === "boolean") all[k] = s[k]; } catch { return set || all; }
  return all;
}
let etfMem = null;   // falls der Browser das Speichern sperrt: Käufe gelten bis zum Neuladen
const etfLs = {
  get: () => { if (etfMem) return [...etfMem]; try { return etfClean(JSON.parse(localStorage.getItem(ETF_KEY))); } catch { return []; } },
  set: (v) => { v = etfClean(v); try { localStorage.setItem(ETF_KEY, JSON.stringify(v)); etfMem = null; } catch { etfMem = v; } },
};
function etfClean(v) {   // nur vollständige Käufe, nach Datum sortiert
  return (Array.isArray(v) ? v : []).filter((b) => b && /^\d{4}-\d\d-\d\d$/.test(b.d) && b.n > 0 && b.p > 0).map((b) => ({ d: b.d, n: Number(b.n), p: Number(b.p) })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
function etfMerge(old, add) {   // Sicherung laden: nur Käufe ergänzen, die noch fehlen
  const rest = old.map((b) => JSON.stringify(b));
  return old.concat(etfClean(add).filter((b) => { const i = rest.indexOf(JSON.stringify(b)); if (i < 0) return true; rest.splice(i, 1); return false; }));
}
function etfPhase(m, rows) {   // Trendphase des ETF, Beginn am Wendepunkt (gleiche Regel wie beim S&P 500)
  const ph = m.etfs?.world?.phase;
  return ph?.code in MPHASE && rows.length ? { ...phaseView({ ...ph, chart: rows }), chart: rows } : null;
}
function etfRows(m) {   // langer Verlauf bis zum Beginn der Tageswerte, danach diese
  const long = longCharts?.world || [], avg = Object.fromEntries(long.map((r) => [r[0], r[2]]));
  const cur = (m.etfs?.world?.chart || []).map((r) => isNum(r[2]) ? r : [r[0], r[1], avg[r[0]] ?? null, r[3]]);   // 200-Tage-Linie auch am Anfang
  return (cur.length ? long.filter((r) => r[0] < cur[0][0]).concat(cur) : long).filter((r) => isNum(r[1]));
}
function etfPriceAt(rows, d) {   // Schlusskurs des Tages, sonst der letzte davor (höchstens 7 Tage)
  const r = rows.filter((a) => a[0] <= d).at(-1);
  return !r || (Date.parse(d) - Date.parse(r[0])) / 864e5 > 7 ? null : { price: r[1], exact: r[0] === d };
}
function etfSum(buys, price) {
  const n = buys.reduce((s, b) => s + b.n, 0), paid = buys.reduce((s, b) => s + b.n * b.p + ETF_FEE, 0);
  return { n, paid, value: n * price, gain: n * price - paid, pct: (n * price / paid - 1) * 100, avg: paid / n };
}
// Gewinn seit start: heutiger Wert minus Wert am Start minus Käufe danach. Prozent auf Startwert plus Käufe (27.12.2026)
function etfPnl(buys, rows, price, start) {
  const held = buys.filter((b) => b.d <= start).reduce((s, b) => s + b.n, 0), p0 = etfPriceAt(rows, start)?.price;
  if (held && !p0) return null;                        // Kurs am Start fehlt
  const base = held ? held * p0 : 0, add = buys.filter((b) => b.d > start).reduce((s, b) => s + b.n * b.p + ETF_FEE, 0);
  const gain = buys.reduce((s, b) => s + b.n, 0) * price - base - add;
  return { gain, pct: gain / (base + add) * 100 };
}
function etfStats(buys, rows, price, day) {            // [Zeitraum, Ich, ETF in %]
  const year = Number(day.slice(0, 4)), first = buys[0].d, ago = day.slice(5) === "02-29" ? `${year - 1}-02-28` : `${year - 1}${day.slice(4)}`;
  const etf = (d) => { const p = etfPriceAt(rows, d)?.price; return p ? (price / p - 1) * 100 : null; };
  return [[String(year), `${year - 1}-12-31`], ["1 Jahr", ago], ["seit Einstieg", first]].map(([label, d], i) => [label, etfPnl(buys, rows, price, i === 2 ? "" : d), etf(d)]);
}
// Steuerjahr: Ertrag für Anteile am 30. Juni, Vermögen für Anteile am 31. Dezember. est = amtliche Zahl fehlt noch
function etfTax(buys, year, price) {
  const held = (d) => buys.filter((b) => b.d <= d).reduce((s, b) => s + b.n, 0), own = ETF_TAX[year], last = ETF_TAX[Math.max(...Object.keys(ETF_TAX).map(Number))];
  const n = held(`${year}-${ETF_TAX_DAY}`), end = held(`${year}-12-31`);
  return { year, n, end, est: !own, income: n * (own || last).income, value: end * (own ? own.value : price) };
}
const signed = (v, d = 0) => { const a = Number(Math.abs(v).toFixed(d)); return `${a === 0 ? "" : v > 0 ? "+" : "−"}${fmt(a, d)}`; };
// Kurve in zwei Farben (27.12.2026): grün, solange der Wert mindestens lim erreicht, sonst rot. base = Kante der Fläche.
// Der Übergang liegt genau am Schnittpunkt. pts: [[x, Wert, lim], ...]
function twoTone(pts) {
  const segs = []; let cur = null;
  pts.forEach((p, i) => {
    if (!p.every(isNum)) { cur = null; return; }
    const up = p[1] >= p[2];
    if (cur && cur.up !== up) {
      const q = pts[i - 1], a = q[1] - q[2], b = p[1] - p[2], f = a / (a - b), m = p.map((v, k) => q[k] + (v - q[k]) * f);
      cur.pts.push(m); segs.push(cur = { up, pts: [m] });
    } else if (!cur) segs.push(cur = { up, pts: [] });
    cur.pts.push(p);
  });
  return segs;
}
// Beschriftungen am rechten Rand: Kurs bleibt am Platz, die anderen weichen nach oben oder unten aus
function spread(labels, fixed, gap) {
  const up = labels.filter((l) => l.y < fixed).sort((a, b) => b.y - a.y), dn = labels.filter((l) => l.y >= fixed).sort((a, b) => a.y - b.y);
  let p = fixed; for (const l of up) p = l.at = Math.min(l.y, p - gap);
  p = fixed; for (const l of dn) p = l.at = Math.max(l.y, p + gap);
  return labels;
}
// Kauf = Ring mit Plus, Verkauf = gelber Ring mit Minus
const tradeMark = (x, y, sell) => { const c = sell ? "var(--yellow)" : "var(--text)";
  return `<g stroke="${c}" stroke-width="1.8" stroke-linecap="round"><circle cx="${x}" cy="${y}" r="6" fill="var(--card-inset)"/><path d="M${x - 3} ${y}h6${sell ? "" : `M${x} ${y - 3}v6`}" fill="none"/></g>`; };
let etfH = 300;   // Höhe des ETF-Charts, passt sich dem Bildschirm an
function etfChart(rows, buys, avg, ph, high, W = 280, H = etfH, crosses = model?.raw.etfs?.world?.crosses) {   // ein Chart, Ebenen nach etfUi.show
  const on = etfUi.show, PL = 2, PR = 48, PB = 24, from = rows.length ? addDays(rows.at(-1)[0], -etfUi.range) : "";
  rows = rows.filter((r) => r[0] >= from);
  if (rows.length < 8) return `<p class="muted">Kein Verlauf verfügbar.</p>`;
  // Massstab gilt immer für alle Ebenen, auch ausgeblendete: beim Ein- und Ausblenden springt die Kurve nicht (28.12.2026)
  const PT = buys.length && buys[0].d >= rows[0][0] ? 30 : 14;   // oben Platz für das Fähnchen
  const vals = rows.flatMap((r) => r.slice(1, 4)).concat(avg, high, isNum(high) ? high * 0.9 : null).filter(isNum), lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = (hi0 - lo0) * 0.04, lo = lo0 - pad, hi = hi0 + pad;
  if (!on.buys) { avg = null; buys = []; }
  const top = on.high && isNum(high) ? high : null, trend = on.trend && rows.some((r) => isNum(r[2]));
  const t0 = Date.parse(rows[0][0]), t1 = Date.parse(rows.at(-1)[0]), R = W - PR, X = (d) => PL + (Math.min(Date.parse(d), t1) - t0) / (t1 - t0) * (R - PL), Y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const at = (a) => a.map(([px, v]) => `${px.toFixed(1)},${Y(v).toFixed(1)}`).join(" "), last = rows.at(-1)[1], ly = Y(last);
  const years = etfUi.range > 400, decade = etfUi.range > 2000, month = etfUi.range < 60, mm = (r) => r[0].slice(5, 7), wk = (r) => Math.floor((Date.parse(r[0]) / 864e5 + 3) / 7);
  const ticks = rows.filter((r, i) => i && (years ? r[0].slice(0, 4) !== rows[i - 1][0].slice(0, 4) && (!decade || Number(r[0].slice(0, 4)) % 2 === 0) : month ? wk(r) !== wk(rows[i - 1]) : mm(r) !== mm(rows[i - 1]) && (etfUi.range < 200 ? Number(mm(r)) % 2 === 1 : ["01", "04", "07", "10"].includes(mm(r)))) && X(r[0]) < R - 14 && X(r[0]) > 14)
    .map((r) => `<line x1="${X(r[0])}" x2="${X(r[0])}" y1="${PT}" y2="${H - PB}" stroke="var(--line-soft)"/><text x="${X(r[0])}" y="${H - 6}" font-size="12.5" fill="var(--muted)" text-anchor="middle">${years ? r[0].slice(0, 4) : month ? `${Number(r[0].slice(8))}.${Number(mm(r))}.` : MONTHS[Number(mm(r)) - 1]}</text>`).join("");
  const line = (v, col, dash, w = 1.3) => `<line x1="${PL}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${col}" stroke-width="${w}" stroke-dasharray="${dash}"/>`;
  const curve = `<polyline points="${at(rows.map((r) => [X(r[0]), r[1]]))}" fill="none" stroke="var(--text)" stroke-width="1.6" stroke-linejoin="round"/>`;
  const tone = twoTone(rows.map((r) => [X(r[0]), r[1], r[2]])).map((s) => { const col = s.up ? "var(--green)" : "var(--red)", up = at(s.pts);
    return `${trend ? `<polygon points="${up} ${at([...s.pts].reverse().map((q) => [q[0], q[2]]))}" fill="${col}" opacity=".2"/>` : ""}<polyline points="${up}" fill="none" stroke="${col}" stroke-width="2.1" stroke-linejoin="round"/>`; }).join("")
    + (trend ? `<polyline points="${at(rows.filter((r) => isNum(r[2])).map((r) => [X(r[0]), r[2]]))}" fill="none" stroke="var(--blue)" stroke-width="1.8" stroke-dasharray="6 4"/><polyline points="${at(rows.filter((r) => isNum(r[3])).map((r) => [X(r[0]), r[3]]))}" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-linejoin="round"/>` : "");
  const b0 = buys[0]; let flag = "", block = [];
  if (b0 && b0.d >= rows[0][0]) {   // Fähnchen steckt am ersten Kauf; Wimpel nach links, wenn rechts der Platz fehlt
    const fx = X(b0.d), fy = Y(b0.p), left = fx > R - 78, s = left ? -1 : 1;
    const ft = Math.max(4, Math.min(fy - 38, ...rows.filter((r) => Math.abs(X(r[0]) - fx) < 76 && (left ? X(r[0]) <= fx : X(r[0]) >= fx)).map((r) => Y(r[1]) - 30), ...(top && Math.abs(Y(top) - fy) < 60 ? [Y(top) - 26] : [])));
    block = [{ l: Math.min(fx, fx + s * 74), r: Math.max(fx, fx + s * 74), t: ft - 2, b: ft + 23 }];
    flag = `<line x1="${fx}" x2="${fx}" y1="${ft}" y2="${fy}" stroke="var(--text)" stroke-width="1.8"/><path d="M${fx} ${ft}h${s * 72}l${s * -7} 10l${s * 7} 10h${s * -72}z" fill="var(--text)"/><text x="${fx + s * 33}" y="${ft + 14.8}" font-size="14" font-weight="700" text-anchor="middle" fill="var(--bg)">Einstieg</text>${tradeMark(fx, fy, false)}`;
  }
  // Linien direkt beschriftet wie beim S&P 500 (01.01.2027). Findet sich keine freie Stelle, steht der Name rechts am Rand
  const crash = on.crash ? crashMarks(ph, rows, (i) => X(rows[i][0]), Y, R, [avg, top, top && top * 0.9].filter(isNum).map(Y), block, W > 280) : "", place = (d) => [X(d), Y(avgAt(rows, d) ?? rows[0][1])];
  const busy = busySpots(crash, [avg, top, top && top * 0.9].filter(isNum).map(Y), PL, R).concat(crossAt(crosses, rows[0][0], place), buys.filter((b) => b.d >= rows[0][0]).map((b) => [X(b.d), Y(b.p)]),
    block.flatMap((b) => [0, 1, 2, 3, 4].flatMap((i) => [[b.l + (b.r - b.l) * i / 4, b.t], [b.l + (b.r - b.l) * i / 4, b.b]])));
  const names = trend ? avgLabels(rows, (i) => X(rows[i][0]), Y, { l: PL + 2, r: R - 2, t: 2, b: H - PB - 2 }, busy, W > 280 ? 11 : 10) : "";
  const lab = [avg && [avg, `Ø ${fmt(avg, 0)}`, "var(--text-2)"], top && [top, "Hoch", "var(--text-2)"], top && [top * 0.9, "−10 %", "var(--yellow)"], trend && !names.includes("200 Tage") && isNum(rows.at(-1)[2]) && [rows.at(-1)[2], "200 T", "var(--blue)"], trend && !names.includes(">50 Tage") && isNum(rows.at(-1)[3]) && [rows.at(-1)[3], "50 T", "var(--text)"]].filter(Boolean).map(([v, text, col]) => ({ y: Y(v), text, col }));
  const labels = spread(lab, ly, 15).map((l) => `<text x="${R + 9}" y="${l.at + 4.5}" font-size="13" fill="${l.col}">${l.text}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kurs All-World in CHF">${ticks}${top ? line(top, "var(--text-2)", "1.5 3") + line(top * 0.9, "var(--yellow)", "6 4") : ""}${curve}${tone}${avg ? line(avg, "var(--text)", "3 4") : ""}
    ${crash}${names}${flag}${buys.slice(1).filter((b) => b.d >= rows[0][0] && (!years || (!decade && b.t === "v"))).map((b) => tradeMark(X(b.d), Y(b.p), b.t === "v")).join("")}
    ${trend ? crossMarks(crosses, rows[0][0], (d) => [X(d), Y(rows.reduce((a, r) => r[0] <= d && isNum(r[2]) ? r[2] : a, rows[0][2] ?? rows[0][1]))]) : ""}
    <circle cx="${X(rows.at(-1)[0])}" cy="${ly}" r="5" fill="${isNum(rows.at(-1)[2]) ? last >= rows.at(-1)[2] ? "var(--green)" : "var(--red)" : "var(--text)"}"/><text x="${R + 9}" y="${ly + 4.8}" font-size="14" font-weight="700" fill="var(--text)">${fmt(last, 1)}</text>${labels}</svg>`;
}
// Aussicht der Phase gegen den Durchschnitt aller Tage: bis 3 Punkte Unterschied gilt als gleich
function oddsWord(o, all) {   // Schlüssel für Pfeil und Text
  if (o.every((v, i) => Math.abs(v - all[i]) <= 3)) return "gleich";
  return o[0] - o[2] >= all[0] - all[2] ? "hoch" : "runter";
}
const ODDS_TEXT = { hoch: ["besser als im Durchschnitt", "var(--green)"], gleich: ["wie im Durchschnitt", "var(--yellow)"], runter: ["schlechter als im Durchschnitt", "var(--red)"] };
const oddsArrow = (k) => `<svg class="oarrow" viewBox="0 0 20 20" aria-hidden="true"><path d="${{ hoch: "M10 3 18 17H2z", gleich: "M17 10 3 18V2z", runter: "M10 17 2 3h16z" }[k]}" fill="${ODDS_TEXT[k][1]}" stroke="${ODDS_TEXT[k][1]}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;   // Dreieck in Ampelfarbe wie unter den Smileys
// Kurzform: 355 · 1,3k · 49,1k · 110k · 1,26 Mio (27.12.2026)
const kilo = (v) => Math.round(v) < 1000 ? fmt(v, 0) : v < 99950 ? `${fmt(v / 1000, 1)}k` : v < 999500 ? `${fmt(v / 1000, 0)}k` : `${fmt(v / 1e6, 2)}\u00a0Mio`;
// Kurse, bei denen die Trendphase wechselt, in Kurzform
function etfNext(ph) {
  const leg = ph.chart.filter((r) => r[0] >= ph.since).map((r) => r[1]), lo = Math.min(...leg), hi = Math.max(...leg);
  const L = { aufwaerts: [["Rücksetzer unter", ph.peak * 0.92]], ruecksetzer: [["Erholung über", lo * 1.08], ["Abwärtstrend unter", ph.low]], abwaerts: [["Erholung über", lo * 1.08]], erholung: [["Aufwärtstrend über", ph.peak], ["Rücksetzer unter", hi * 0.92]] }[ph.code];
  return L.filter((l) => isNum(l[1])).map(([a, v]) => `${a}\u00a0${fmt(v, 0)}`).join(", ");
}
// Was ist heute mit den Tranchen? Gleiche Regel wie im Tab Action (buyPlan), nur kürzer (27.12.2026)
function etfAction(p) {
  const tr = (n) => `${n} ${n === 1 ? "Tranche" : "Tranchen"}`;
  if (p.kind === "none") return { buy: false, text: "Kaufplan", info: ["Börsendaten fehlen"] };
  if (p.due || p.extra) return { buy: true, text: `${p.due ? "Kaufen" : "Extra kaufen"}: ${tr((p.due ? 1 : 0) + p.extra)}`,
    info: [p.extra && p.dip.res === p.extra ? `Reserve, ETF −${fmt(p.dip.dropPct, 1)}\u00a0%` : p.extra ? `${p.due ? `davon ${p.extra} extra, ` : ""}ETF −${fmt(p.dip.dropPct, 1)}\u00a0%` : "Monatstranche", isTradingDay(p.today) ? "eintragen ›" : "Börse heute zu"] };
  return { buy: false, text: "Heute: nichts tun", info: [p.left === 0 ? "alles investiert" : p.locked ? `Reserve: ${tr(p.left)}` : `Tranche in ${p.inDays} ${p.inDays === 1 ? "Tag" : "Tagen"}`, p.left === 0 ? "halten" : p.dip && !p.dip.next ? "keine Stufe offen" : p.dip ? `${p.dip.nextCount} extra bei ${fmt(Math.floor(p.dip.nextPrice * 100 + 1e-6) / 100, 2)}` : "ETF-Kurs veraltet"] };
}
// Zählt ein neu eingetragener Kauf für die offene Tranche? Nur frische Käufe, keine nachgetragenen alten.
const etfCounts = (p, d) => p.kind !== "none" && Boolean(p.due || p.extra) && d <= p.today && (p.due ? d >= buyDay(p.dueMonth) : daysBetween(d, p.today) <= 3);
function etfForm(hit, addBtn) {
  return `${etfUi.form ? `<form class="eform" data-etf-form><label>Kaufdatum<input type="date" name="d" value="${etfUi.d}" min="2019-07-23" max="${zurichToday()}" required></label><label>Stück<input type="number" name="n" inputmode="numeric" min="1" step="1" value="${etfUi.n}" required></label>
      <label>Kurs in CHF<input type="number" name="p" inputmode="decimal" min="1" step="any" value="${etfUi.p || (hit ? hit.price.toFixed(2) : "")}" required></label>
      <p>${etfUi.p ? "Kurs von dir eingetragen." : !etfUi.d ? "Den Kurs setze ich automatisch ein, sobald du das Datum wählst." : !hit ? "Für dieses Datum fehlt der Kurs. Bitte von DEGIRO abschreiben." : hit.exact ? "Schlusskurs dieses Tages. Für den genauen Wert den Kurs von DEGIRO eintragen." : "An diesem Tag fehlt der Kurs, das ist der letzte davor. Bitte prüfen."}</p>
      <div class="ebtns"><button type="submit">Speichern</button><button type="button" data-etf="cancel">Abbrechen</button>${etfUi.edit !== null ? '<button type="button" class="edel" data-etf="delete">Kauf löschen</button>' : ""}</div></form>`
    : addBtn}
  ${etfUi.note ? `<p class="elegend" role="status">${esc(etfUi.note)}</p>` : ""}`;
}
const etfRangeButtons = () => ETF_RANGES.map(([l, d]) => `<button type="button" data-etf="range" data-days="${d}" aria-pressed="${etfUi.range === d}">${l}</button>`).join("");
// ETF-Chart bildschirmfüllend. Hochformat: um 90° gedreht, damit die ganze Bildschirmhöhe zur Zeitachse wird.
// Nur bei Fingerbedienung (Handy, Tablet): am PC lässt sich der Bildschirm nicht drehen (28.12.2026)
function etfZoom(model) {
  const m = model.raw, w = m.etfs?.world || {}, rows = etfRows(m), buys = etfLs.get(), pts = buys.length ? buys : etfShared;
  const sheet = $("chartSheet"), turn = innerHeight > innerWidth && matchMedia("(pointer: coarse)").matches, L = turn ? innerHeight : innerWidth, S = turn ? innerWidth : innerHeight;
  const k = Math.max(1.15, Math.min(L / 640, 1.9)), W = Math.round((L - 24) / k), H = Math.round((S - 60) / k);
  sheet.dataset.kind = "etf";
  sheet.innerHTML = `<div class="zoom" ${turn ? "data-turn" : ""} style="width:${L}px;height:${S}px" role="dialog" aria-modal="true" aria-label="ETF-Chart gross">
    <div class="zoom__head"><b>All-World</b><div class="pranges">${etfRangeButtons()}</div><button type="button" class="sheet__close" data-action="chart-close" aria-label="Schliessen">×</button></div>
    ${etfChart(rows, pts, buys.length && isNum(w.price) ? etfSum(buys, w.price).avg : null, etfPhase(m, rows), w.high, W, H)}</div>`;
  sheet.hidden = false; document.body.style.overflow = "hidden";
  if (!longCharts && etfUi.range > 365) loadLongCharts()?.then(() => { if (longCharts && etfZoomOpen()) etfZoom(model); });
}
const etfZoomOpen = () => !$("chartSheet").hidden && $("chartSheet").dataset.kind === "etf";
function etfPage(model) {
  const e = $("etfSheet"), m = model.raw, w = m.etfs?.world || {}, price = w.price, chg = rd(w.changePct, 1), rows = etfRows(m), buys = etfLs.get(), s = buys.length && isNum(price) ? etfSum(buys, price) : null;
  const pts = buys.length ? buys : etfShared, guest = !buys.length && pts.length > 0;   // guest: fremdes Gerät, nur Punkte ohne Beträge
  const day = (d) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(2, 4)}`, hit = etfUi.d ? etfPriceAt(rows, etfUi.d) : null;
  const more = (id, q, a, body) => `<details data-keep="etf-${id}"${openKeeps.has(`etf-${id}`) ? " open" : ""}><summary><b>${q}</b><span>${a}</span></summary>${body}</details>`;
  const col = (v) => `<td class="${v > 0 ? "up" : v < 0 ? "dn" : ""}">${signed(v, 1)}</td>`;
  const on = etfUi.show, year = Number(zurichToday().slice(0, 4));
  const ph = etfPhase(m, rows), up = ph && PHASE_UP[ph.code], P = ph && MPHASE[ph.code], turn = w.phase?.turn;
  const taxes = [year - 1, year].map((y) => etfTax(buys, y, price)).filter((x) => x.end > 0), tax = taxes.at(-1);
  const odds = ph && ETF_ODDS[ph.code], all = ETF_ODDS.alle, ow = odds && oddsWord(odds[0], all[0]), act = etfAction(currentPlan(model)), addBtn = '<button type="button" class="eadd" data-etf="add">+ Kauf eintragen</button>';
  // Rahmen schliesst direkt unter dem Chart, Details folgen darunter als eigene Kacheln (27.12.2026)
  e.innerHTML = `<div class="card etop" data-level="${model.overall}"><div class="status-bar" role="button" tabindex="0" data-level="${model.overall}" data-tab="lage" data-focus="lage">${esc($("overallBar").textContent)}</div>
  <div class="isheet__head"><span class="ename">${ETF_NAME[0]}<small class="ekurs num">(${ETF_NAME[1]})${isNum(price) ? `<b>${fmt(price, 2)}</b>${isNum(chg) ? `<em class="${chg > 0 ? "up" : chg < 0 ? "dn" : ""}">${arrow(chg > 0 ? "better" : chg < 0 ? "worse" : "same")}${signed(chg, 1)}\u00a0%</em>` : ""}${w.date && w.date !== zurichToday() ? `<time${w.stale ? " data-stale" : ""}>${isoToDayMonth(w.date)}</time>` : ""}` : ""}</small></span></div>
  <div class="ecards">
  ${s ? `<div class="enow num" data-up="${s.gain >= 0}"><b>${s.gain >= 0 ? "+" : "−"}${kilo(Math.abs(s.gain))}<small>CHF</small></b><em>${signed(s.pct, 1)}\u00a0%</em><span>bezahlt ${kilo(s.paid)}<br>heute ${kilo(s.value)}</span></div>` : guest && isNum(price) ? `<div class="enow num" data-up="${price >= pts[0].p}"><b>${signed((price / pts[0].p - 1) * 100, 1)}\u00a0%</b><span>ETF seit Einstieg<br>${ddmmyy(pts[0].d)} bei ${fmt(pts[0].p, 2)}</span></div>` : `<p>Trage deine Käufe ein, dann siehst du hier, ob du im Plus oder Minus bist.</p>`}
  ${act.buy ? `<button type="button" class="eact" data-buy ${guest ? 'data-tab="action"' : 'data-etf="add"'}>` : '<button type="button" class="eact" data-tab="action" aria-label="Zum Tab Action">'}<b>${act.text}</b><span class="num">${act.info.join("<br>")}</span>${act.buy ? "" : '<i aria-hidden="true">›</i>'}</button>
  ${odds ? `<button type="button" class="eodds" data-etf="odds" aria-label="Aussicht für 3 Monate: ${odds[0][0]} % steigt, ${odds[0][1]} % seitwärts, ${odds[0][2]} % fällt, ${ODDS_TEXT[ow][0]}. Zur Erklärung springen">${oddsArrow(ow)}<b>3\u00a0Monate</b><span class="odds">${["--green", "--neutral", "--red"].map((c, i) => `<span style="flex:${odds[0][i]};background:var(${c});color:#fff">${odds[0][i]}\u00a0%</span>`).join("")}</span><i aria-hidden="true">›</i></button>` : ""}
  <div class="pranges eviews" role="group" aria-label="Im Chart zeigen">${ETF_LAYERS.map(([k, l]) => `<button type="button" data-etf="layer" data-layer="${k}" aria-pressed="${on[k]}">${l}</button>`).join("")}</div>
  <div id="etfChart" role="button" tabindex="0" data-etf="zoom" aria-label="Chart vergrössern">${etfChart(rows, pts, s?.avg, ph, w.high)}</div>
  <div class="pranges" id="etfRange">${etfRangeButtons()}</div>
  ${!longCharts && etfUi.range > 365 ? '<p class="elegend">Lade Verlauf…</p>' : ""}
  </div></div>
  <div class="ecards emore">
  ${s || guest ? "" : etfForm(hit, addBtn)}
  ${guest ? `<section class="eblock"><h3><span>Käufe und Verkäufe</span></h3><table class="num"><tr><th>Datum</th><th>Art</th><th>Kurs</th><th>seither</th></tr>${pts.map((b, i) => `<tr><td>${day(b.d)}</td><td>${b.t === "v" ? "Verkauf" : i ? "Kauf" : "Einstieg"}</td><td>${fmt(b.p, 2)}</td>${isNum(price) ? col((price / b.p - 1) * 100) : "<td>–</td>"}</tr>`).join("")}</table><small>«seither» = Kursänderung in %.</small></section>` : ""}
  ${s ? `<section class="eblock"><h3><span>Gewinn und Verlust</span><small>Einstieg ${ddmmyy(buys[0].d)}</small></h3>
    <table class="num"><tr><th></th><th>Ich CHF</th><th>Ich %</th><th>ETF %</th></tr>${etfStats(buys, rows, price, w.date || zurichToday()).map(([l, r, q]) => `<tr><td>${l}</td>${r ? `<td class="${r.gain >= 0 ? "up" : "dn"}">${r.gain >= 0 ? "+" : "−"}${kilo(Math.abs(r.gain))}</td>${col(r.pct)}` : "<td>–</td><td>–</td>"}${isNum(q) ? col(q) : "<td>–</td>"}</tr>`).join("")}</table></section>` : ""}
  ${ph && turn ? `<section class="eblock"><h3><span style="color:${P.color}">${P.label} ${signed((price / turn[1] - 1) * 100, 1)}\u00a0%</span><small>seit ${up ? "Tief" : "Hoch"} ${ddmmyy(turn[0])}</small></h3>
    ${w.moves?.length ? `<table class="num"><tr><th>in %</th><th>ETF</th><th>Börse</th><th>Dollar</th></tr>${w.moves.map((r) => `<tr><td>${esc(r[0])}</td>${col(r[1])}${isNum(r[2]) ? col(r[2]) + col(r[3]) : "<td>–</td><td>–</td>"}</tr>`).join("")}</table>` : ""}
    <p>Wechsel: ${etfNext(ph)}</p>
    <small>In Franken, der S&amp;P 500 kann abweichen.</small></section>
  <section class="eblock" id="etfOdds"><h3><span>Aussicht 3 Monate</span></h3>${oddsBar(ph.code, odds[0])}
    <p class="oline">${oddsArrow(ow)}<span>${ODDS_TEXT[ow][0][0].toUpperCase()}${ODDS_TEXT[ow][0].slice(1)}: ${all[0].join("/")}\u00a0%</span></p>
    <p>In 12 Monaten höher: ${odds[1]}\u00a0% (Ø ${all[1]}\u00a0%)</p>
    <small>Welt-Aktien in Franken seit 2003, ohne Dividenden, Phase «${P.label}». Keine Vorhersage.</small></section>` : ""}
  ${s ? more("buys", "Meine Käufe", `${buys.length} ${buys.length === 1 ? "Kauf" : "Käufe"}, ${fmt(s.n, 0)} Stück`, `${etfForm(hit, addBtn)}<table class="num"><tr><th>Datum</th><th>Stück</th><th>Kurs</th><th>+/−</th></tr>${buys.map((b, i) => { const q = (price / b.p - 1) * 100; return `<tr data-etf="edit" data-i="${i}"><td><button type="button" aria-label="Kauf vom ${day(b.d)} ändern">${day(b.d)}</button></td><td>${b.n}</td><td>${fmt(b.p, 2)}</td><td class="${q >= 0 ? "up" : "dn"}">${signed(q, 1)}\u00a0%</td></tr>`; }).join("")}</table>
    <small>Datum antippen zum Ändern. Inklusive ${ETF_FEE} CHF Gebühr pro Kauf.</small>
    <div class="ebtns"><button type="button" data-etf="save">Sichern</button><button type="button" data-etf="load">Laden</button></div><small>Nur auf diesem Handy gespeichert. «Sichern» legt eine Datei ab.</small>`)
    : `<button type="button" class="elink" data-etf="load">Käufe aus Sicherung laden</button>`}
  ${tax ? more("tax", "Steuererklärung", `${tax.year}: Ertrag ${tax.est && tax.n ? "rund " : ""}${fmt(tax.income, 0)}, Vermögen ${tax.est ? "rund " : ""}${kilo(tax.value)}`, `<table class="num"><tr><th>CHF</th>${taxes.map((x) => `<th>${x.year}</th>`).join("")}</tr><tr><td>Ertrag</td>${taxes.map((x) => `<td>${fmt(x.income, 0)}</td>`).join("")}</tr><tr><td>Vermögen</td>${taxes.map((x) => `<td>${fmt(x.value, 0)}</td>`).join("")}</tr></table>
    <p>${tax.n ? `Ertrag für ${fmt(tax.n, 0)} Stück, die du am 30. Juni ${tax.year} hattest.` : `Voraussichtlich kein Ertrag, weil du am 30. Juni ${tax.year} noch keine Anteile hattest.`}${tax.est ? ` Die amtlichen Zahlen ${tax.year} kommen ab Februar ${tax.year + 1}, bis dahin Schätzung.` : ""}</p>
    <small>Stichtag und Betrag je Anteil sind noch nicht amtlich geprüft. Es gilt die <a href="https://www.ictax.admin.ch/extern/de.html" target="_blank" rel="noopener">Kursliste der Steuerverwaltung</a>, Valor 48616202.</small>`) : ""}
  <a class="elink" href="${etfUrl(w.ticker || ETF.ticker)}" target="_blank" rel="noopener">Kurs bei Yahoo ›</a>
  </div>`;
  if (fitEtfHeight()) $("etfChart").innerHTML = etfChart(rows, pts, s?.avg, ph, w.high);
  if (!longCharts && (etfUi.range > 365 || etfUi.form)) loadLongCharts()?.then(() => { if (longCharts) { etfKeep(); etfPage(model); } });   // langer Verlauf nur bei Bedarf
}
// Chart so hoch, dass er samt Zeitraum-Knöpfen auf den ersten Bildschirm passt (27.12.2026)
function fitEtfHeight() {
  const svg = $("etfChart").querySelector("svg");
  if (!svg || $("etfSheet").hidden || $("book").dataset.turn) return false;   // beim Umblättern lässt sich nicht messen
  const box = svg.getBoundingClientRect(), free = screenHeight() - ($("etfRange").getBoundingClientRect().bottom + scrollY) - 22;   // 22: Rahmen und etwas Luft
  const h = Math.round(Math.min(Math.max((box.height + free) * 280 / box.width, 130), 300));
  if (Math.abs(h - etfH) < 2) return false;
  etfH = h;
  return true;
}
function etfKeep() {   // angefangene Eingabe über ein Neuzeichnen retten
  const f = document.querySelector("#etfSheet [data-etf-form]");
  if (f) { etfUi.n = f.n.value; if (etfUi.p) etfUi.p = f.p.value; }
}
function etfSave() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ etfBuys: etfLs.get() }, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `Mein ETF ${zurichToday()}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function etfLoad() {
  const inp = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
  inp.addEventListener("change", async () => {
    try {
      const old = etfLs.get(), all = etfMerge(old, JSON.parse(await inp.files[0].text()).etfBuys), k = all.length - old.length;
      if (k) etfLs.set(all);
      etfUi.note = k ? `${k} ${k === 1 ? "Kauf" : "Käufe"} geladen.` : "Keine neuen Käufe in dieser Datei.";
    } catch { etfUi.note = "Diese Datei ist keine Sicherung deiner Käufe."; }
    etfPage(model); etfUi.note = "";
  });
  inp.click();
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-etf]"); if (!b || !model) return;
  const a = b.dataset.etf;
  if (a === "save") { etfSave(); return; }
  if (a === "load") { etfLoad(); return; }
  if (a === "odds") {   // Balken oben springt zur Erklärung
    const el = $("etfOdds"); el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.classList.remove("eflash"); void el.offsetWidth; el.classList.add("eflash"); return;
  }
  if (a === "zoom") { try { history.pushState({ zoom: true }, ""); } catch { /* Vorschau ohne Verlauf */ } etfZoom(model); return; }   // Zurück-Taste schliesst das Fenster
  etfKeep();
  if (a === "range") etfUi.range = Number(b.dataset.days);
  if (a === "layer") etfUi.show = etfShow({ ...etfUi.show, [b.dataset.layer]: !etfUi.show[b.dataset.layer] });
  if (a === "add") openKeeps.add("etf-buys");   // Formular steckt in «Meine Käufe»
  if (a === "add") Object.assign(etfUi, { form: true, edit: null, d: "", n: "", p: "" });
  if (a === "edit") { const i = Number(b.dataset.i), x = etfLs.get()[i]; Object.assign(etfUi, { form: true, edit: i, d: x.d, n: String(x.n), p: String(x.p) }); }
  if (a === "cancel") etfUi.form = false;
  if (a === "delete") { if (!confirm("Diesen Kauf löschen?")) return; etfLs.set(etfLs.get().filter((_, i) => i !== etfUi.edit)); etfUi.form = false; }
  etfPage(model);
  if (a === "range" && etfZoomOpen()) etfZoom(model);
  if (a === "edit" || a === "add") document.querySelector("#etfSheet [data-etf-form]")?.scrollIntoView({ block: "center" });
});
document.addEventListener("change", (ev) => {
  const f = ev.target.closest("[data-etf-form]"); if (!f) return;
  etfUi.n = f.n.value;
  if (ev.target.name === "p") etfUi.p = f.p.value;
  if (ev.target.name === "d") { etfUi.d = f.d.value; etfUi.p = ""; etfPage(model); }
});
document.addEventListener("submit", (ev) => {
  const f = ev.target.closest("[data-etf-form]"); if (!f) return;
  ev.preventDefault();
  const x = { d: f.d.value, n: Number(f.n.value), p: Number(f.p.value) }, all = etfLs.get();
  const plan = currentPlan(model);
  if (etfUi.edit === null) all.push(x); else all[etfUi.edit] = x;
  etfLs.set(all); etfUi.form = false;
  if (etfUi.edit === null && etfCounts(plan, x.d)) { answerBuy(model, true); etfUi.note = "Kauf gespeichert, Tranche auch im Tab Action als gekauft notiert."; }
  etfPage(model); etfUi.note = "";
});
