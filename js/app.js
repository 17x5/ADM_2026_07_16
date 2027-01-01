// Rahmen für alle Seiten: Kopfzeile, Blättern, Tabs, Kaufhinweis, Ereignisse und Start. Wird zuletzt geladen.
"use strict";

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

// Drei Hauptseiten: Markt (Start seit 30.12.2026), ETF und Kursraketen, Wischen geht im Kreis. Ein Smiley auf der Marktseite öffnet
// seine Seite, dort blättert Wischen durch die sechs Smileys, ✕ und die Zurück-Taste führen zum Markt zurück.
const PAGES = { etf: "etfSheet", markt: "front", raketen: "raketenSheet", ind: "indSheet" };
const MAIN_PAGES = ["markt", "etf", "raketen"], HOME = MAIN_PAGES[0];
let curPage = HOME, marketScroll = 0, leaveDir = "back";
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
  resetRanges();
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
// Alle Charts starten beim Öffnen und beim Blättern mit 6 Monaten (30.12.2026)
function resetRanges() { ui.phaseRange = ui.chartRange = RANGE_START; etfUi.range = ETF_RANGES[1][1]; }
// Eine Ebene zurück: Smiley, ETF und Kursraketen → Markt
function goBack() { showPage(HOME, leaveDir); leaveDir = "back"; }
function leavePage(dir) {
  if ($("book").dataset.turn) return;
  leaveDir = dir;
  if (history.state?.page) history.back(); else goBack();
}
function swipePage(step, model) {
  if ($("book").dataset.turn) return;
  const dir = step > 0 ? "on" : "back";
  if (curPage !== "ind") {
    const n = MAIN_PAGES.length, next = MAIN_PAGES[(MAIN_PAGES.indexOf(curPage) + step + n) % n];
    if (next === HOME) { leavePage(dir); return; }
    if (curPage === HOME) { if (showPage(next, dir)) pushPage(next); return; }
    showPage(next, dir);   // ETF ↔ Kursraketen: gleiche Ebene, die Zurück-Taste führt von beiden zum Markt
    return;
  }
  const keys = Object.keys(SHEET), next = keys[(keys.indexOf($("indSheet").dataset.key) + step + keys.length) % keys.length];
  turnPage(dir, () => { openSheet(model, next); scrollTo(0, 0); });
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
      <div class="buy__next"><span>${p.due ? `<b>Kauftag ${d(buyDay(p.dueMonth))}</b>` : p.locked ? `${p.left ? "Nächster Kauf" : "Kein Kauf mehr offen"}` : `Nächster Kauf: ${d(p.next)}`}</span><b>${p.due ? "offen" : p.locked ? (p.extra ? "jetzt" : p.dip?.next ? `bei −${p.dip.next * BUY.stepPct}\u00a0%` : "") : p.inDays === 1 ? "in 1 Tag" : `in ${p.inDays} Tagen`}</b></div>
      <div class="buy__bar" data-kind="${p.kind}" data-now="${p.pulse}"><b>${p.title}</b><span>${p.amount}</span></div>
      <p>${esc(actionReason(p, ctx))}</p>
      <label class="kv buy__left">${dot(p.left === null ? "none" : p.locked && p.left ? "yellow" : "green")}<span>Tranchen übrig<small>${p.left === null ? "eintragen, damit die Reserve geschützt ist" : !p.left ? "alles gekauft" : `die letzten ${BUY.reserve} erst ab −${BUY.reserveFrom} %`}</small></span><input type="number" inputmode="numeric" min="0" max="99" step="1" value="${p.left ?? ""}" placeholder="–" data-buy-left aria-label="Tranchen übrig"></label>
      <div class="kv">${dot({ solide: "green", angespannt: "yellow", Krise: "red" }[ctx.basis] || "none")}<span>Fundament</span><span>${ctx.basis || "keine Daten"}</span></div>
      <div class="kv">${dot({ ruhig: "green", nervös: "yellow", Panik: "red", überhitzt: "yellow", "dünn getragen": "yellow" }[ctx.mood] || "none")}<span>Stimmung</span><span>${ctx.mood || "keine Daten"}</span></div>
      <details class="lage" data-keep="boll"${keepOpen("boll")}><summary>${dot({ günstig: "green", teuer: "yellow" }[ctx.price] || "none")}<span>Kurs (Bollinger)</span><span>${ctx.price || "keine Daten"}${ctx.turn ? ", zurück im Band" : ""}</span></summary>
        ${bollDetail(model)}
      </details>
      ${buyButtonRow(p)}`;
  },

  ind(model) {
    if (ui.group != null) return renderGroupDetail(model, ui.group);
    return `<div>${[...model.groups, { id: "bottom", name: "S&P 500 Bottom Finder", level: model.mphase ? MPHASE[model.mphase.code].level : "none" }].map((g) =>
      `<button type="button" class="row-btn" data-group="${g.id}"${g.alert ? ' data-alert="true"' : ""}>${dot(g.level)}<span>${esc(g.name)}</span>${icon("right", 14, "#6B7480")}</button>`).join("")}</div>${dataWarnings(model)}`;
  },


};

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
// Übrige Tranchen von Hand setzen. Bleibt nur auf diesem Gerät, kommt nie ins Repository
function setLeft(value) {
  const { undo, left, ...ack } = currentAck() || {}, n = Math.round(Number(value));
  saveAck(value.trim() === "" || !(n >= 0 && n <= 99) ? ack : { ...ack, left: n });
}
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
  title.dataset.tab = "action";       // Tipp aufs Logo: auf der Hauptseite zum Tab Action, sonst zurück zur Hauptseite (02.01.2027)
  title.setAttribute("aria-label", p.words ? `Markt-Cockpit: ${p.words.join(" ").toLowerCase()}` : "Markt-Cockpit");
  runLogo(p.words, p.wordKind);
}

// Fällt die Kursraketen-Seite aus, laufen ETF und Markt weiter
function renderRaketen(model) {
  try { raketenPage(model); }
  catch (e) { console.error("Kursraketen:", e); $("raketenSheet").innerHTML = `<p class="loading" style="padding:12px">Kursraketen gerade nicht verfügbar.</p>`; }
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
  renderRaketen(model);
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
    if (etfZoomOpen()) { closeChart(); return; }
    if (curPage === HOME) { if (!$("chartSheet").hidden) closeChart(); return; }
    if (!$("chartSheet").hidden) { closeChart(); pushPage(curPage); return; }
    if ($("book").dataset.turn) { setTimeout(goBack, 700); return; }   // mitten im Umblättern: danach zurück
    goBack();
  });
  addEventListener("resize", () => {
    requestAnimationFrame(fitSheet);   // offenes Fenster bleibt genau über der Kachel
    // Rest nur bei neuer Breite (Drehen); Ein-/Ausblenden der Adresszeile ändert nur die Höhe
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
    if (ev.target.closest("#appTitle") && curPage !== HOME) { if (!$("chartSheet").hidden) closeChart(); leavePage("back"); return; }
    if (ev.target.closest("[data-sheet-close]")) { leavePage("back"); return; }
    if (ev.target.closest("[data-action='refresh']")) { manualRefresh(); return; }
    if (ev.target.closest("[data-action='phase-cycle']") && model) {   // Knopf im Kachelkopf: 6 M → 1 J → 3 J → 10 J → 1 M
      const keys = PHASE_RANGES.map((r) => r[0]);
      ui.phaseRange = keys[(keys.indexOf(ui.phaseRange) + 1) % keys.length];
      renderPhase(model);
      return;
    }
    const rng = ev.target.closest("[data-action='phase-range']");
    if (rng && model) {   // Knopf 6 M / 1 J / 3 J: gilt für Kachel und Fenster
      ui.phaseRange = rng.dataset.range;
      renderPhase(model);
      if (!$("chartSheet").hidden && $("chartSheet").dataset.kind === "phase") openPhaseChart(model);
      return;
    }
    const crng = ev.target.closest("[data-action='chart-range']");
    if (crng && model) {   // Zeitraum in den übrigen Chart-Fenstern (22.12.2026), gilt für alle
      ui.chartRange = crng.dataset.range;
      openChart(model, $("chartSheet").dataset.kind);
      return;
    }
    const chart = ev.target.closest("[data-action='chart']");
    if (chart && model) { if (chart.dataset.chart !== "phase") ui.chartRange = RANGE_START; chart.dataset.chart === "phase" ? openPhaseChart(model) : openChart(model, chart.dataset.chart); return; }
    if (ev.target.closest("[data-action='chart-close']") || ev.target.id === "chartSheet") { if (history.state?.zoom) history.back(); else closeChart(); return; }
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

  document.addEventListener("change", (ev) => { if (ev.target.matches("[data-buy-left]")) { setLeft(ev.target.value); if (model) renderAll(model); } });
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
  phaseRange: "6M",          // Zeitleiste Marktphase, startet immer mit 6 Monaten (30.12.2026)
  chartRange: "6M",          // übrige Chart-Fenster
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
try { ["pushTopic", "cockpit.phase.range", "cockpit.chart.range"].forEach((k) => localStorage.removeItem(k)); } catch { /* gesperrt */ }   // alte Einträge aufräumen
try { history.scrollRestoration = "manual"; history.replaceState(null, ""); } catch { /* Vorschau ohne Verlauf */ }   // Start immer auf der Marktseite
bindEvents();
addEventListener("resize", () => { if (model && etfZoomOpen()) etfZoom(model); });   // Handy gedreht
etfLoadShared();
renderAiSwitch();
refresh();
setInterval(() => refresh(), CONFIG.refreshMinutes * 60000);
