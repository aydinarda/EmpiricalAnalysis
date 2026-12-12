// Runs in the Streamlit app page (loaded by index.html of this component, after bgmap.js).
// Plays the role that app.js has on the static site: creates the canvas, feeds BgMap its data, forwards the page id
// and the live regression, re-mounts the control card on Home and hooks chart hovers for cross-highlighting.
"use strict";

(() => {
  if (window.BgBridge) return;
  const base = document.getElementById("bgmap-bridge").dataset.base;
  // Streamlit elements over which the background map shows no country label (added to bgmap.js's own list)
  const BUSY = '[data-testid="stHeader"],[data-testid="stPlotlyChart"],[data-testid="stDataFrame"],' +
               '[data-testid="stMetric"],[data-testid="stExpander"],[data-testid="stImage"],[data-baseweb],' +
               '[data-testid="stCaptionContainer"],[data-testid="stButton"]';
  let ready = false;
  const queue = (window.__bgPending || "").split("\n").filter(Boolean);   // calls sent before this script ran
  delete window.__bgPending;

  const cv = document.createElement("canvas");
  cv.id = "bg-map";
  cv.setAttribute("aria-hidden", "true");
  document.body.prepend(cv);

  function apply(a) {
    if (a.tab) window.BgMap.setTab(a.tab);
    if ("sample" in a) window.BgMap.setLive(a.sample ? new Set(a.sample) : null, a.year);
  }

  function flush() {
    if (ready) queue.splice(0).forEach((s) => apply(JSON.parse(s)));
  }

  // Hovering a point (scatter: customdata, map: location) highlights that country, as hookHighlight() in app.js.
  function hookCharts() {
    document.querySelectorAll(".js-plotly-plot").forEach((el) => {
      if (el._bgHooked || !el.on) return;
      el._bgHooked = true;
      el.on("plotly_hover", (d) => {
        const pt = d.points && d.points[0], iso = pt && (pt.customdata || pt.location);
        if (typeof iso === "string") window.BgMap.highlight(iso);
      });
      el.on("plotly_unhover", () => window.BgMap.highlight(null));
    });
  }

  let pending = 0;
  new MutationObserver(() => {
    if (pending || !ready) return;
    pending = requestAnimationFrame(() => { pending = 0; window.BgMap.mountUI(); hookCharts(); });
  }).observe(document.body, { childList: true, subtree: true });

  fetch(base + "data.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((S) => {
    window.BgMap.init(S, { worldUrl: base + "world_dots.json", busy: BUSY });
    ready = true;
    flush();
    hookCharts();
  }).catch((e) => console.warn("BgBridge: data.json could not be loaded", e));

  window.BgBridge = { push: (s) => { queue.push(s); flush(); } };
})();
