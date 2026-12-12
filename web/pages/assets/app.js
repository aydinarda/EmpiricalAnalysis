// Static site: reads the precomputed files in data/ (written by web/build_data.py) and renders the four tabs.
// The Streamlit app (web/streamlit_app/common.py) builds the same figures from the same files and settings.
"use strict";

const S = { layersOn: null, t23: 0, sort: null };
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
const pal = () => S.site.palette[darkMQ.matches ? "dark" : "light"];
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

// ------------------------------------------------------------------ helpers
// Number formats from site.json: ".2f", ",.1f" (thousands separator) or "yesno". Same rules as fmt() in common.py.
function fmt(v, spec) {
  if (v === null || v === undefined || v === "") return "";
  if (spec === "yesno") return v ? "Yes" : "No";
  const m = /^(,)?\.(\d+)f$/.exec(spec || "");
  if (!m || typeof v !== "number") return String(v);
  const d = Number(m[2]);
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: !!m[1] })
    .replace("-", "−");
}
const md = (s) => marked.parseInline(s);
const mdBlock = (s) => marked.parse(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function load() {
  const names = ["site", "tables", "beta", "headline", "countries", "regression"];
  const files = await Promise.all(names.map((n) =>
    fetch(`data/${n}.json`).then((r) => { if (!r.ok) throw new Error(`data/${n}.json: ${r.status}`); return r.json(); })));
  names.forEach((n, i) => { S[n] = files[i]; });
}

function applyPalette() {
  const p = pal();
  const st = document.documentElement.style;
  for (const k of ["surface", "plane", "ink", "ink2", "grid", "axis", "border"]) st.setProperty(`--${k}`, p[k]);
  st.setProperty("--accent", p.series[0]);
}

function baseLayout(p) {
  return {
    paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: FONT, color: p.ink, size: 13 },
    hoverlabel: { bgcolor: p.surface, bordercolor: p.axis, font: { family: FONT, color: p.ink, size: 12 } },
  };
}
const PLOT_CONFIG = { responsive: true, displaylogo: false, scrollZoom: false,
                      modeBarButtonsToRemove: ["select2d", "lasso2d", "autoScale2d"] };

function plotlyMissing(el) {
  el.innerHTML = '<p class="caption" style="padding:1rem">The chart library could not be loaded (no internet connection?).</p>';
}

// Hovering a point (scatter: customdata, map: location) highlights that country on the background map (assets/bgmap.js).
function hookHighlight(el) {
  if (el._bgHooked || !el.on) return;
  el._bgHooked = true;
  el.on("plotly_hover", (d) => {
    const pt = d.points && d.points[0], iso = pt && (pt.customdata || pt.location);
    if (iso) window.BgMap?.highlight(iso);
  });
  el.on("plotly_unhover", () => window.BgMap?.highlight(null));
}

// ------------------------------------------------------------------ static content
function fillTexts() {
  const t = S.site.texts;
  $$("[data-site]").forEach((el) => { el.textContent = S.site[el.dataset.site]; });
  $$("[data-md]").forEach((el) => { el.innerHTML = md(t[el.dataset.md]); });
  $$("[data-md-block]").forEach((el) => { el.innerHTML = mdBlock(t[el.dataset.mdBlock]); });
  $$("[data-text]").forEach((el) => { el.textContent = t[el.dataset.text]; });
  $$("[data-table]").forEach((el) => { el.innerHTML = S.tables[el.dataset.table]; });
  const L = S.site.links;
  $("#links").innerHTML = [["Repository", L.repository], ["Original repository", L.original_repository],
                           ["AJR (2001), AER", L.paper]].map(([k, u]) => `<a href="${u}">${k}</a>`).join("");
  $("#tiles").innerHTML = S.headline.tiles.map((x) =>
    `<div class="tile"><div class="label">${esc(x.label)}</div><div class="value">${esc(x.value)}</div>` +
    `<div class="detail">${esc(x.detail)}</div></div>`).join("");
}

// ------------------------------------------------------------------ tabs (hash routing)
function buildTabs() {
  $("#tabs").innerHTML = S.site.tabs.map((t) =>
    `<a href="#${t.id}" role="tab" id="tablink-${t.id}" aria-controls="tab-${t.id}">${esc(t.label)}</a>`).join("");
  window.addEventListener("hashchange", route);
}

function currentTab() {
  const ids = S.site.tabs.map((t) => t.id);
  const id = location.hash.slice(1);
  return ids.includes(id) ? id : ids[0];
}

function route() {
  const id = currentTab();
  for (const t of S.site.tabs) {
    $(`#tab-${t.id}`).hidden = t.id !== id;
    $(`#tablink-${t.id}`).setAttribute("aria-selected", String(t.id === id));
  }
  window.BgMap?.setTab(id);
  renderCharts(id);
}

// Charts are drawn only when their tab is visible (Plotly needs the container's size).
function renderCharts(id) {
  if (id === "map") renderMap();
  if (id === "paper") renderFigures();
  if (id === "explore") { renderBeta(); renderLive(); }
}

// ------------------------------------------------------------------ map
function mapVariable() {
  return S.site.map.variables[0]; // one variable for now; a selector is needed once the registry has more
}

function hoverText(r, v) {
  const lines = [`<b>${esc(r.country)}</b>`, `${v.label}: ${fmt(r[v.column], v.format)} ${v.unit}`];
  for (const h of S.site.map.hover) {
    const x = r[h.column];
    if (x === null || x === undefined || x === "") continue;
    lines.push(`${h.label}: ${esc(fmt(x, h.format))}`);
  }
  return lines.join("<br>");
}

function mapFigure(p) {
  const v = mapVariable();
  const tr = (x) => (v.scale === "log" ? Math.log10(x) : x);
  const data = S.site.map.layers.filter((l) => S.layersOn.has(l.value)).map((l) => {
    const rows = S.countries.filter((r) => r.mortality_source === l.value && r[v.column] !== null);
    return {
      type: "choropleth", name: l.label, locationmode: "ISO-3",
      locations: rows.map((r) => r.iso3), z: rows.map((r) => tr(r[v.column])),
      text: rows.map((r) => hoverText(r, v)), hovertemplate: "%{text}<extra></extra>",
      coloraxis: "coloraxis", showlegend: false,
      marker: { line: l.outline ? { color: p.ink, width: 1.6 } : { color: p.surface, width: 0.5 } },
    };
  });
  const layout = Object.assign(baseLayout(p), {
    margin: { l: 0, r: 0, t: 8, b: 0 },
    geo: {
      projection: { type: "natural earth", scale: 1.12 },
      resolution: 50,
      lonaxis: { range: [-135, 155] },
      lataxis: { range: [-55, 76] },
      showframe: false, showcoastlines: false, showocean: false, showlakes: false,
      showland: true, landcolor: p.nodata, showcountries: true,
      countrycolor: p.plane, countrywidth: 0.6,
      bgcolor: "rgba(0,0,0,0)",
    },
    coloraxis: {
      colorscale: p.sequential.map((c, i, a) => [i / (a.length - 1), c]),
      cmin: tr(v.range[0]), cmax: tr(v.range[1]),
      colorbar: {
        title: { text: `${v.label}, ${v.unit}${v.scale === "log" ? " (log scale)" : ""}`, side: "right", font: { size: 12 } },
        tickvals: v.ticks.map(tr), ticktext: v.ticks.map((t) => fmt(t, ",.0f")),
        thickness: 12, len: 0.76, outlinewidth: 0, tickfont: { color: p.ink2 }, x: 0.94, xpad: 8,
      },
    },
  });
  return { data, layout };
}

function buildMapFilters() {
  S.layersOn = new Set(S.site.map.layers.map((l) => l.value));
  const count = (l) => S.countries.filter((r) => r.mortality_source === l.value).length;
  $("#map-filters").innerHTML = S.site.map.layers.map((l, i) =>
    `<button type="button" class="chip" aria-pressed="true" data-layer="${i}">` +
    `<span class="swatch${l.outline ? " outlined" : ""}"></span>${esc(l.label)} (${count(l)})</button>`).join("");
  $$("#map-filters .chip").forEach((b) => b.addEventListener("click", () => {
    const l = S.site.map.layers[Number(b.dataset.layer)];
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    if (on) S.layersOn.add(l.value); else S.layersOn.delete(l.value);
    renderMap();
  }));
}

function styleSwatches(p) {
  $$("#map-filters .swatch").forEach((s) => {
    s.style.background = p.sequential[3];
    s.style.border = s.classList.contains("outlined") ? `2px solid ${p.ink}` : `1px solid ${p.surface}`;
  });
}

function renderMap() {
  const el = $("#map");
  if (!window.Plotly) return plotlyMissing(el);
  const p = pal();
  styleSwatches(p);
  const f = mapFigure(p);
  Plotly.react(el, f.data, f.layout, PLOT_CONFIG);
  hookHighlight(el);
}


function betaFigure(p) {
  const B = S.beta, cfg = S.site.beta_chart, crit = cfg.critical_value, n = cfg.panels.length;
  const shapes = ["circle", "diamond", "square"];
  const yearLabel = (y) => (B.post_crisis.includes(y) ? `${y}†` : String(y));
  const data = cfg.panels.map((pn, i) => {
    const d = B.panels[pn.key];
    const off = (i - (n - 1) / 2) * cfg.dodge;
    const text = B.years.map((y, j) => {
      const tRef = d.t094[j];
      const rejRef = Math.abs(tRef) > crit ? "rejected at 5%" : "not rejected at 5%";
      return `<b>${esc(pn.label)}</b><br>Income year: ${yearLabel(y)}<br>` +
        `β = ${fmt(d.b[j], ".2f")} (se ${fmt(d.se[j], ".2f")})<br>` +
        `95% CI: [${fmt(d.b[j] - crit * d.se[j], ".2f")}, ${fmt(d.b[j] + crit * d.se[j], ".2f")}]<br>` +
        `t for H₀: β = ${fmt(cfg.reference, ".2f")}: ${fmt(tRef, ".2f")} (${rejRef})<br>` +
        `N = ${d.N}, first-stage F = ${fmt(d.F, ".1f")}`;
    });
    return {
      type: "scatter", mode: "lines+markers", name: pn.label,
      x: B.years.map((y) => y + off), y: d.b, text, hovertemplate: "%{text}<extra></extra>",
      error_y: { type: "data", array: d.se.map((s) => crit * s), color: p.series[i], thickness: 1.5, width: 0 },
      line: { color: p.series[i], width: 2 },
      marker: {
        symbol: shapes[i % shapes.length],
        color: p.series[i], size: 8, opacity: 0.92,
        line: { color: p.surface, width: 1.5 },
      },
    };
  });
  const layout = Object.assign(baseLayout(p), {
    margin: { l: 64, r: 24, t: 48, b: 64 },
    hovermode: "closest",
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: p.ink } },
    xaxis: {
      title: { text: "Year in which income is measured", font: { color: p.ink2 } },
      tickvals: B.years, ticktext: B.years.map(yearLabel), range: [B.years[0] - 4, B.years[B.years.length - 1] + 4],
      showgrid: false, zeroline: false, showline: true, linecolor: p.axis, tickfont: { color: p.ink2 }, fixedrange: true,
    },
    yaxis: {
      title: { text: "2SLS coefficient", font: { color: p.ink2 } }, rangemode: "tozero",
      gridcolor: p.grid, zeroline: true, zerolinecolor: p.axis, showline: false, tickfont: { color: p.ink2 }, fixedrange: true,
    },
  });
  const x = [B.years[0] - 4, B.years[B.years.length - 1] + 4];
  data.push({  // AJR's estimate as a dashed reference line, named in the legend
    type: "scatter", mode: "lines", name: `AJR (2001): ${fmt(cfg.reference, ".2f")}`, x, y: [cfg.reference, cfg.reference],
    line: { color: p.ink2, width: 1.5, dash: "dash" }, hoverinfo: "skip",
  });
  return { data, layout };
}

function renderBeta() {
  const el = $("#beta");
  if (!window.Plotly) return plotlyMissing(el);
  const f = betaFigure(pal());
  Plotly.react(el, f.data, f.layout, PLOT_CONFIG);
}

// ------------------------------------------------------------------ scatter plots (Figures 1–2 and the live regression)
const f2 = (x) => fmt(x, ".2f");
const fitText = (f) => `Fitted line: slope ${f2(f.b)} (${f2(f.se)}), R² = ${f2(f.r2)}, N = ${f.N}`;
const tryOr = (f, fallback) => { try { return f(); } catch (e) { return fallback; } };

function scatterFigure(groups, fit, ax, p) {
  const shown = groups.filter((g) => g.rows.length);
  const data = shown.map((g) => ({
    type: "scatter", mode: "markers+text", name: g.name,
    x: g.rows.map((r) => r[ax.x]), y: g.rows.map((r) => r[ax.y]), text: g.rows.map((r) => r.iso3),
    customdata: g.rows.map((r) => r.iso3),
    textposition: "top center", textfont: { size: 9, color: p.ink2 },
    hovertext: g.rows.map((r) => `<b>${esc(r.country)}</b><br>${ax.xLabel}: ${f2(r[ax.x])}<br>${ax.yLabel}: ${f2(r[ax.y])}`),
    hovertemplate: "%{hovertext}<extra></extra>",
    marker: { color: g.color, size: 8, line: { color: p.surface, width: 1 } },
  }));
  if (fit) {
    data.push({ type: "scatter", mode: "lines", name: "OLS fit", x: fit.x, y: fit.x.map((x) => fit.a + fit.b * x),
                line: { color: p.ink, width: 2 }, hoverinfo: "skip", showlegend: false });
  }
  const axis = (title) => ({ title: { text: title, font: { color: p.ink2 } }, gridcolor: p.grid, zeroline: false,
                             showline: true, linecolor: p.axis, tickfont: { color: p.ink2 } });
  const layout = Object.assign(baseLayout(p), {
    margin: { l: 60, r: 16, t: shown.length > 1 ? 40 : 16, b: 56 }, hovermode: "closest",
    showlegend: shown.length > 1, legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: p.ink } },
    xaxis: axis(ax.xLabel), yaxis: axis(ax.yLabel),
  });
  return { data, layout };
}

// ------------------------------------------------------------------ Figures 1–2 (Main Results of the Paper)
function buildFigures() {
  S.figOpts = {};
  $("#fig-filters").innerHTML = S.site.live.options.filter((o) => o.figures).map((o) =>
    `<button type="button" class="chip" aria-pressed="false" data-opt="${o.id}">${esc(o.label)}</button>`).join("");
  $$("#fig-filters .chip").forEach((b) => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    S.figOpts[b.dataset.opt] = on;
    renderFigures();
  }));
  $("#figures").innerHTML = S.site.figures.map((f) =>
    `<figure><div class="chart chart-scatter" id="${f.id}"></div><p class="fit" id="${f.id}-fit"></p>` +
    `<figcaption>${md(S.site.texts[f.note])}</figcaption>` +
    `<details class="png"><summary>R output (PNG)</summary><img src="data/figures/${f.png}" alt="R version of this figure" loading="lazy"></details>` +
    "</figure>").join("");
}

function renderFigures() {
  const p = pal();
  for (const f of S.site.figures) {
    const el = $(`#${f.id}`);
    if (!window.Plotly) { plotlyMissing(el); continue; }
    const rows = IV.figureRows(S.countries, f.flag, S.figOpts);
    const fit = tryOr(() => IV.fitLine(rows, "log_settler_mortality", f.y), null);
    const fig = scatterFigure([{ name: "AJR countries", rows, color: p.series[0] }], fit,
                              { x: "log_settler_mortality", y: f.y, xLabel: "Log settler mortality", yLabel: f.y_label }, p);
    Plotly.react(el, fig.data, fig.layout, PLOT_CONFIG);
    hookHighlight(el);
    $(`#${f.id}-fit`).textContent = fit ? fitText(fit) : "Not enough countries for a fitted line.";
  }
}

// ------------------------------------------------------------------ run your own regression (same as live_table() in common.py)
function yearLabel(y) {
  return y === "ajr" ? S.site.live.ajr_year_label : `${y}${S.regression.post_crisis.includes(y) ? " †" : ""}`;
}

function liveTable(res, opts) {
  const ref = S.site.live.reference, m = res.main, R = S.site.beta_chart.reference;
  const f3 = (x) => fmt(x, ".3f");
  const td = (v, bold) => `<td${bold ? ' class="reject"' : ""}>${v}</td>`;
  const tr = (label, a, b, cls) => `<tr${cls ? ` class="${cls}"` : ""}><th scope="row">${label}</th>${a}${b}</tr>`;
  const none = "<td></td>";
  const rows = [
    tr("2SLS: expropriation protection", td(f2(m.beta)), td(f2(ref.beta))),
    tr("", td(`(${f2(m.se)})`), td(`(${f2(ref.se)})`), "se"),
    tr("95% confidence interval", td(`[${f2(m.ci[0])}, ${f2(m.ci[1])}]`), none, "test"),
    tr("<i>t</i> for H₀: β = 0", td(f2(m.test0.t), m.test0.reject), none, "test"),
    tr(`<i>t</i> for H₀: β = ${f2(R)}`, td(f2(m.test_ref.t), m.test_ref.reject), none, "test"),
  ];
  if (opts.oil) rows.push(tr("Oil-rich indicator", td(f2(m.oil_coef)), none), tr("", td(`(${f2(m.oil_se)})`), none, "se"));
  rows.push(
    tr("First stage: log settler mortality", td(f2(m.fs)), td(f2(ref.fs))),
    tr("", td(`(${f2(m.fs_se)})`), td(`(${f2(ref.fs_se)})`), "se"),
    tr("First-stage F", td(fmt(m.F, ".1f")), none, "test"),
    tr("OLS: expropriation protection", td(f2(m.ols)), td(f2(ref.ols))),
    tr("", td(`(${f2(m.ols_se)})`), td(`(${f2(ref.ols_se)})`), "se"));
  let out = '<div class="rt-wrap"><table class="rt rt-live"><thead><tr><th></th><th>Your regression</th>' +
            `<th>${esc(ref.label)}</th></tr></thead><tbody>${rows.join("")}</tbody>`;
  const c = res.change;
  if (c) {
    const t = opts.year, s = opts.compare, rej = c.test0.reject;
    out += `<tbody><tr class="panel-title"><td colspan="3">Change in the effect from ${s} to ${t}</td></tr>` +
           tr(`Δβ = β<sub>${t}</sub> − β<sub>${s}</sub>`, td(f3(c.beta), rej), none) +
           tr("", td(`(${f3(c.se)})`, rej), none, "se") +
           tr("<i>t</i> for H₀: Δβ = 0", td(f2(c.test0.t), rej), none, "test") + "</tbody>";
  }
  return out + "<tbody>" + tr("N", td(m.N), td(ref.N), "foot") +
         tr("5% critical value of <i>t</i><sub>N−K</sub>", td(f2(m.test0.crit)), none, "test") + "</tbody></table></div>";
}

function liveFigure(res, opts, p) {
  const used = new Set(res.main.iso3);
  const rows = S.regression.rows.filter((r) => used.has(r.iso3));
  const y = opts.year === "ajr" ? "logpgp95" : `y${opts.year}`;
  const fit = tryOr(() => IV.fitLine(rows, "log_settler_mortality", y), null);
  const groups = [{ name: "AJR base sample", rows: rows.filter((r) => !r.added), color: p.series[0] },
                  { name: "Middle Eastern countries (imputed mortality)", rows: rows.filter((r) => r.added), color: p.series[1] }];
  const yLabel = `Log GDP per capita, ${opts.year === "ajr" ? "1995 (AJR data)" : opts.year}`;
  return { fig: scatterFigure(groups, fit, { x: "log_settler_mortality", y, xLabel: "Log settler mortality", yLabel }, p), fit };
}

function buildLive() {
  const L = S.site.live, years = S.regression.years;
  $("#l-year").innerHTML = ["ajr", ...years].map((y) => `<option value="${y}">${esc(yearLabel(y))}</option>`).join("");
  $("#l-sample").innerHTML = L.samples.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("");
  $("#l-compare").innerHTML = '<option value="">No comparison</option>' +
    years.map((y) => `<option value="${y}">${esc(yearLabel(y))}</option>`).join("");
  $("#l-options").innerHTML = L.options.map((o) =>
    `<button type="button" class="chip" aria-pressed="false" data-opt="${o.id}">${esc(o.label)}</button>`).join("");
  $$("#l-options .chip").forEach((b) => b.addEventListener("click", () => {
    b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
    renderLive();
  }));
  ["#l-year", "#l-sample", "#l-compare"].forEach((s) => $(s).addEventListener("change", renderLive));
}

function liveOpts() {
  const yv = $("#l-year").value, cv = $("#l-compare").value;
  const year = yv === "ajr" ? "ajr" : Number(yv);
  $("#l-compare").disabled = year === "ajr";
  const o = { year, sample: $("#l-sample").value, compare: year === "ajr" || cv === "" ? null : Number(cv) };
  $$("#l-options .chip").forEach((b) => { o[b.dataset.opt] = b.getAttribute("aria-pressed") === "true"; });
  return o;
}

function renderLive() {
  const opts = liveOpts();
  const res = tryOr(() => IV.run(S.regression, opts, S.site.beta_chart.reference), null);
  window.BgMap?.setLive(res ? new Set(res.main.iso3) : null, opts.year);   // background map follows the sample and year
  $("#live-table").innerHTML = res ? liveTable(res, opts) : '<p class="caption">Not enough countries for this regression.</p>';
  const el = $("#live-chart");
  if (!window.Plotly) return plotlyMissing(el);
  if (!res) { Plotly.purge(el); el._bgHooked = false; $("#live-fit").textContent = ""; return; }
  const { fig, fit } = liveFigure(res, opts, pal());
  Plotly.react(el, fig.data, fig.layout, PLOT_CONFIG);
  hookHighlight(el);
  $("#live-fit").textContent = fit ? fitText(fit) : "";
}

// ------------------------------------------------------------------ Tables 2/3 toggle
function buildTableToggle() {
  const labels = S.site.texts.table_toggle;
  $("#t23-toggle").innerHTML = labels.map((l, i) => `<button type="button" data-i="${i}">${esc(l)}</button>`).join("");
  $$("#t23-toggle button").forEach((b) => b.addEventListener("click", () => { S.t23 = Number(b.dataset.i); renderT23(); }));
  renderT23();
}

function renderT23() {
  const t = S.site.texts;
  $("#t23-title").textContent = [t.table2_title, t.table3_title][S.t23];
  $("#t23").innerHTML = [S.tables.table2, S.tables.table3][S.t23];
  $$("#t23-toggle button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.i) === S.t23)));
}

// ------------------------------------------------------------------ interactive enhancements for Tables 2 & 4
const T_STATE = {
  table2: { view: "all", detail: null },
  table4: { group: "all", onlySig: false, detail: null },
};

function ensureTableChrome(key, tableEl, controlsHtml) {
  const wrap = tableEl.closest(".rt-wrap") || tableEl;
  let ctrl = wrap.previousElementSibling;
  if (!ctrl || !ctrl.classList.contains("rt-toolbar")) {
    ctrl = document.createElement("div");
    ctrl.className = "rt-toolbar";
    ctrl.innerHTML = controlsHtml;
    wrap.parentNode.insertBefore(ctrl, wrap);
  }
  let bar = wrap.nextElementSibling;
  if (!bar || !bar.classList.contains("rt-detail")) {
    bar = document.createElement("div");
    bar.className = "rt-detail";
    bar.setAttribute("aria-live", "polite");
    bar.textContent = "Hover over or click a cell to inspect estimates, standard errors, and hypothesis tests.";
    wrap.parentNode.insertBefore(bar, wrap.nextSibling);
  }
  return { ctrl, bar };
}

function parseNum(txt) {
  const clean = (txt || "").replace(/[−–—−]/g, "-").replace(/[*†\s()[\]]/g, "").replace(/,/g, "");
  const n = Number(clean);
  return Number.isFinite(n) && clean !== "" ? n : null;
}

function bindTable2(el) {
  const st = T_STATE.table2;
  const { ctrl, bar } = ensureTableChrome(
    "table2",
    el,
    `<div class="rt-pills" role="group" aria-label="Table 2 view">
      <button type="button" class="chip" data-v="all" aria-pressed="true">All rows</button>
      <button type="button" class="chip" data-v="coef" aria-pressed="false">2SLS &amp; t(β = 0.94)</button>
      <button type="button" class="chip" data-v="post" aria-pressed="false">Highlight post-crisis (†)</button>
    </div>`
  );

  $$(".chip", ctrl).forEach((btn) => {
    btn.onclick = () => {
      st.view = btn.dataset.v;
      $$(".chip", ctrl).forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      applyTable2View(el, st.view);
    };
  });

  const table = $("table.rt", el);
  if (!table) return;
  const headers = $$("thead tr:nth-child(2) th, thead tr:first-child th", table).map((th) => th.textContent.trim());

  $$("tbody td", table).forEach((td) => {
    const tr = td.parentElement;
    if (tr.classList.contains("panel-title")) return;
    const idx = [...tr.children].indexOf(td);
    const colLabel = headers[idx] || `Column ${idx}`;
    const rowLabel = ($("th", tr)?.textContent || "").trim() || (tr.previousElementSibling?.querySelector("th")?.textContent || "").trim() || "Estimate";
    const val = parseNum(td.textContent);
    const crit = S.site?.beta_chart?.critical_value ?? 2.0;
    const ref = S.site?.beta_chart?.reference ?? 0.94;

    const show = () => {
      $$("td.is-selected, th.is-selected", table).forEach((x) => x.classList.remove("is-selected"));
      td.classList.add("is-selected");
      const raw = td.textContent.trim();
      if (!raw) {
        bar.innerHTML = `<strong>${esc(rowLabel)}</strong> (${esc(colLabel)}): not reported in this specification.`;
        return;
      }
      let extra = "";
      if (val !== null && rowLabel.toLowerCase().includes("expropriation")) {
        const t094 = (val - ref) / 0.16;
        extra = ` · Ref. β = ${fmt(ref, ".2f")} (approx. |t| vs 0.94: ${val === ref ? "0.00" : "check row below"}, crit. ±${fmt(crit, ".2f")})`;
      } else if (val !== null && rowLabel.toLowerCase().includes("h₀")) {
        const sig = Math.abs(val) > crit ? `significant at 5% (|t| > ${fmt(crit, ".2f")})` : `not significant at 5% (|t| ≤ ${fmt(crit, ".2f")})`;
        extra = ` · ${sig}`;
      }
      bar.innerHTML = `<strong>${esc(rowLabel)}</strong> · <em>${esc(colLabel)}</em>: <strong>${esc(raw)}</strong>${extra}`;
    };

    td.addEventListener("mouseenter", show);
    td.addEventListener("click", show);
  });

  applyTable2View(el, st.view);
}

function applyTable2View(el, view) {
  const table = $("table.rt", el);
  if (!table) return;
  const postCols = new Set();
  $$("thead tr", table).forEach((tr) => {
    [...tr.children].forEach((th, i) => {
      if (th.textContent.includes("†")) postCols.add(i);
    });
  });

  $$("tbody tr", table).forEach((tr) => {
    if (tr.classList.contains("panel-title")) { tr.hidden = false; return; }
    const label = ($("th", tr)?.textContent || "").toLowerCase();
    const isSe = tr.classList.contains("se");
    const keepCoefOnly = view !== "coef" || (!isSe && (label.includes("expropriation") || label.includes("oil") || label.includes("h₀") || label === ""));
    tr.hidden = !keepCoefOnly;

    [...tr.children].forEach((cell, i) => {
      if (i === 0) return;
      cell.classList.toggle("dim-col", view === "post" && postCols.size > 0 && !postCols.has(i));
    });
  });
}

function bindTable4(el) {
  const st = T_STATE.table4;
  const { ctrl, bar } = ensureTableChrome(
    "table4",
    el,
    `<div class="rt-pills" role="group" aria-label="Table 4 window filter">
      <button type="button" class="chip" data-g="all" aria-pressed="true">All windows</button>
      <button type="button" class="chip" data-g="long" aria-pressed="false">Long run</button>
      <button type="button" class="chip" data-g="crisis" aria-pressed="false">Crisis windows</button>
    </div>
    <label class="rt-check"><input type="checkbox" id="t4-only-sig"> Highlight rejected (|t| &gt; 2.00)</label>`
  );

  $$(".chip", ctrl).forEach((btn) => {
    btn.onclick = () => {
      st.group = btn.dataset.g;
      $$(".chip", ctrl).forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      applyTable4View(el);
    };
  });

  const chk = $("#t4-only-sig", ctrl);
  if (chk) {
    chk.onchange = () => {
      st.onlySig = chk.checked;
      applyTable4View(el);
    };
  }

  const table = $("table.rt", el);
  if (!table) return;
  const colHeaders = $$("thead tr:last-child th", table).map((th) => th.textContent.trim());

  $$("tbody td", table).forEach((td) => {
    const tr = td.parentElement;
    if (tr.classList.contains("panel-title")) return;
    const idx = [...tr.children].indexOf(td);
    const win = colHeaders[idx] || `Window ${idx}`;
    const rowLabel = ($("th", tr)?.textContent || "").trim() || (tr.previousElementSibling?.querySelector("th")?.textContent || "").trim() || "Δβ";
    const numVal = parseNum(td.textContent);
    const isRej = td.classList.contains("reject");

    const show = () => {
      $$("td.is-selected, th.is-selected", table).forEach((x) => x.classList.remove("is-selected"));
      td.classList.add("is-selected");
      const dir = numVal === null ? "" : numVal > 0 ? " (positive change)" : numVal < 0 ? " (negative change)" : " (zero)";
      const sig = isRej ? " · H₀: Δβ = 0 rejected at 5%" : " · not rejected at 5%";
      bar.innerHTML = `<strong>${esc(rowLabel)}</strong> · <em>${esc(win)}</em>: <strong>${esc(td.textContent.trim())}</strong>${dir}${sig}`;
    };

    td.addEventListener("mouseenter", show);
    td.addEventListener("click", show);
  });

  applyTable4View(el);
}

function applyTable4View(el) {
  const st = T_STATE.table4;
  const table = $("table.rt", el);
  if (!table) return;

  const colGroup = new Map();
  const topCells = $$("thead tr:first-child th, thead tr:first-child td", table);
  let colIdx = 0;

  topCells.forEach((cell) => {
    const span = Number(cell.getAttribute("colspan")) || 1;
    const txt = cell.textContent.trim().toLowerCase();
    for (let k = 0; k < span; k++) {
      if (colIdx > 0) {
        if (txt.includes("long")) colGroup.set(colIdx, "long");
        else if (txt.includes("crisis")) colGroup.set(colIdx, "crisis");
      }
      colIdx++;
    }
  });

  if (colGroup.size === 0) {
    const headers = $$("thead tr:last-child th", table).map((th) => th.textContent.trim().toLowerCase());
    headers.forEach((h, idx) => {
      if (idx === 0) return;
      const norm = h.replace(/[−–—-]/g, "-");
      colGroup.set(idx, norm.includes("1970") || norm.includes("1995-2025") ? "long" : "crisis");
    });
  }

  $$("thead tr, tbody tr", table).forEach((tr) => {
    if (tr.classList.contains("panel-title")) return;
    const hasSig = !!tr.querySelector("td.reject");
    const rowDim = st.onlySig && !hasSig && tr.parentElement.tagName !== "THEAD";

    let pos = 0;   // visual column: the group headings span several columns
    [...tr.children].forEach((cell) => {
      const idx = pos;
      pos += Number(cell.getAttribute("colspan")) || 1;
      const colDim = idx > 0 && st.group !== "all" && colGroup.get(idx) !== st.group;
      cell.classList.toggle("is-dimmed", colDim || rowDim);
    });
  });
}

function enhanceTables() {
  const t2 = $('[data-table="table2"]');
  const t4 = $('[data-table="table4"]');
  if (t2) bindTable2(t2);
  if (t4) bindTable4(t4);
}
// ------------------------------------------------------------------ exam-style questions (same as quiz() in views/explore.py)
const LETTERS = ["A", "B", "C", "D"];

function buildQuiz() {
  const QUIZ = S.site.quiz, root = $("#exam-quiz"), scoreEl = $("#exam-score");
  const total = QUIZ.reduce((n, q) => n + q.parts.length, 0);
  let right = 0, done = 0;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const showScore = () => {
    scoreEl.textContent = done === 0 ? `${QUIZ.length} questions · ${total} answer parts`
      : done === total ? `Final score: ${right} / ${total}`
      : `Score so far: ${right} / ${done} (${total} answer parts in total)`;
  };
  const render = () => {
    root.innerHTML = "";
    right = 0; done = 0;
    for (const q of QUIZ) {
      const box = el("div", "q");
      box.append(el("h3", null, q.title), el("p", "setup", q.setup));
      for (const pd of q.parts) {
        const part = el("div", "part"), options = el("div", "opts"), fb = el("p", "fb");
        options.setAttribute("role", "group");
        options.setAttribute("aria-label", pd.q);
        fb.hidden = true;
        fb.setAttribute("aria-live", "polite");
        const buttons = pd.opts.map((text, i) => {
          const b = el("button", "opt");
          b.type = "button";
          b.append(el("span", "mark", `${LETTERS[i]}.`), document.createTextNode(text));
          b.onclick = () => {
            if (part.classList.contains("locked")) return;
            part.classList.add("locked");
            buttons.forEach((x, j) => {
              if (j === pd.correct) { x.classList.add("correct"); x.firstChild.textContent = "✓"; }
              else if (x === b) { x.classList.add("wrong"); x.firstChild.textContent = "✗"; }
            });
            const ok = i === pd.correct;
            done += 1;
            if (ok) right += 1;
            fb.replaceChildren(el("strong", null, ok ? "Correct." : "Not quite."), document.createTextNode(pd.why));
            fb.hidden = false;
            showScore();
          };
          options.appendChild(b);
          return b;
        });
        part.append(el("p", "prompt", pd.q), options, fb);
        box.appendChild(part);
      }
      root.appendChild(box);
    }
    showScore();
  };
  $("#exam-reset").onclick = render;
  render();
}

// ------------------------------------------------------------------ country data table
const isNum = (c) => c.format && c.format !== "yesno";

function filteredRows() {
  const src = $("#f-source").value, smp = $("#f-sample").value, q = $("#f-search").value.trim().toLowerCase();
  let rows = S.countries.filter((r) =>
    (!src || r.mortality_source === src) && (smp === "" || String(r.base_sample) === smp) &&
    (!q || [r.country, r.iso3, r.ajr_code, r.donor].some((x) => x && x.toLowerCase().includes(q))));
  if (S.sort) {
    const { col, dir } = S.sort;
    rows = rows.slice().sort((a, b) => {
      const x = a[col], y = b[col];
      if (x === null) return 1;
      if (y === null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }
  return rows;
}

function renderDataTable() {
  const cols = S.site.data_table;
  const rows = filteredRows();
  const head = "<thead><tr>" + cols.map((c) => {
    const sort = S.sort && S.sort.col === c.column ? (S.sort.dir > 0 ? "ascending" : "descending") : "none";
    return `<th data-col="${c.column}" aria-sort="${sort}" class="${isNum(c) ? "num" : ""}">${esc(c.label)}</th>`;
  }).join("") + "</tr></thead>";
  const body = "<tbody>" + rows.map((r) => "<tr data-iso=\"" + esc(r.iso3) + "\">" + cols.map((c) =>
    `<td class="${isNum(c) ? "num" : ""}">${esc(fmt(r[c.column], c.format))}</td>`).join("") + "</tr>").join("") + "</tbody>";
  $("#data-table").innerHTML = head + body;
  $$("#data-table th").forEach((th) => th.addEventListener("click", () => {
    const col = th.dataset.col;
    S.sort = S.sort && S.sort.col === col ? (S.sort.dir > 0 ? { col, dir: -1 } : null) : { col, dir: 1 };
    renderDataTable();
  }));
  $("#data-count").textContent = `${rows.length} of ${S.countries.length} countries`;
}

function downloadCsv() {
  const rows = filteredRows();
  const keys = Object.keys(S.countries[0]);
  const cell = (v) => (v === null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = [keys.join(","), ...rows.map((r) => keys.map((k) => cell(r[k])).join(","))].join("\n") + "\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "ajr_settler_mortality.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

function buildDataTable() {
  $("#f-source").insertAdjacentHTML("beforeend",
    S.site.map.layers.map((l) => `<option value="${esc(l.value)}">${esc(l.label)}</option>`).join(""));
  ["#f-source", "#f-sample"].forEach((s) => $(s).addEventListener("change", renderDataTable));
  $("#f-search").addEventListener("input", renderDataTable);
  $("#f-download").addEventListener("click", downloadCsv);
  // hovering a row highlights that country on the background map
  const tb = $("#data-table");
  tb.addEventListener("mouseover", (e) => {
    const tr = e.target.closest("tr[data-iso]");
    window.BgMap?.highlight(tr ? tr.dataset.iso : null);
  });
  tb.addEventListener("mouseleave", () => window.BgMap?.highlight(null));
  renderDataTable();
}

// ------------------------------------------------------------------ start
async function main() {
  try {
    await load();
  } catch (e) {
    $("main").innerHTML = `<p>Could not load the data (${esc(e.message)}). Run <code>python3 web/build_data.py</code> and serve the folder over HTTP.</p>`;
    return;
  }
  applyPalette();
  fillTexts();
  buildTabs();
  buildMapFilters();
  buildFigures();
  buildTableToggle();
  buildLive();
  buildDataTable();
  buildQuiz();
  enhanceTables();
  window.BgMap?.init(S);   // background dot map (assets/bgmap.js)
  route();
  darkMQ.addEventListener("change", () => { applyPalette(); renderCharts(currentTab()); });
}

main();