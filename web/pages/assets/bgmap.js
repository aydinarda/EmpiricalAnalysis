// Background dot-matrix world map for the static site (web/pages).
// ~4,000 dots are drawn on a fixed <canvas id="bg-map"> behind the page. Each country is coloured by one of three
// layers: settler mortality, institutions (AJR index) or income (by year). app.js feeds it the data and the events.
// Public API (all safe to call before the map file has loaded):
//   BgMap.init(S, opts)      S = the app state from app.js (site, countries, regression, beta);
//                            opts (optional, used by the Streamlit app): worldUrl, busy (extra CSS selector)
//   BgMap.setTab(id)         called on every tab change
//   BgMap.setLive(set, year) the live regression: iso3 codes in the sample (or null) and the income year
//   BgMap.highlight(iso3)    highlight one country (null clears), used for cross-highlighting from charts/tables
//   BgMap.mountUI()          (re)build the control card if #bg-controls is empty (Streamlit re-creates it)
"use strict";

window.BgMap = (() => {
  // map window in degrees, and the colour ramp for mortality (the other two layers use the site palette)
  const LON0 = -170, LON1 = 180, LAT0 = -58, LAT1 = 82;
  const WARM = ["#f7d7a8", "#f1a15f", "#dc5b32", "#9b2233"];
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const darkMQ = matchMedia("(prefers-color-scheme: dark)");
  let BUSY = "a,button,input,select,textarea,table,.chart,.tile,.bgctl,p,h1,h2,h3,li,figure,label,summary,details,.site-header";

  const LEGEND = { mortality: ["Low mortality", "High mortality"], institutions: ["Weak protection", "Strong protection"],
                   income: ["Low income", "High income"] };
  const VALUE_LABEL = { mortality: "Log settler mortality", institutions: "Institutions (0–10)", income: "Log GDP per capita" };

  // fmt() of app.js when it is there (static site); the Streamlit app has no app.js and only needs ".2f"
  const fmt = (v, spec) => (typeof window.fmt === "function" ? window.fmt(v, spec) : Number(v).toFixed(2).replace("-", "−"));

  const st = { layer: "mortality", year: null, sample: null, ext: null, hov: null, hoverOk: false, mx: -9999, my: -9999 };
  let S = null, cv = null, ctx = null, tip = null, ui = null;
  let W = 0, H = 0, DPR = 1, sc = 1, base = 1;
  let world = null, n = 0, cidx = null, px = null, py = null, cur = null, tgt = null, primed = false;
  let isoIndex = new Map(), nameOf = new Map(), vals = new Map(), cRGB = [], rangeCache = {};
  let raf = 0, playing = false, playTimer = 0;

  // ---------------------------------------------------------------- colours
  const probe = document.createElement("canvas").getContext("2d");
  function rgb(c) {                       // any CSS colour -> [r, g, b]
    probe.fillStyle = "#000"; probe.fillStyle = c;
    const v = probe.fillStyle;
    if (v[0] === "#") return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
    const m = v.match(/[\d.]+/g); return [+m[0], +m[1], +m[2]];
  }
  function ramp(stops, t) {               // stops: [[r,g,b], ...], t in 0..1
    t = Math.min(1, Math.max(0, t));
    const x = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
    const a = stops[i], b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  const pal = () => S.site.palette[darkMQ.matches ? "dark" : "light"];

  // ---------------------------------------------------------------- data
  const years = () => S.regression.years;
  const yearText = (y) => `${y}${(S.regression.post_crisis || []).includes(y) ? " †" : ""}`;

  function valuesFor(layer, year) {       // Map iso3 -> value
    const m = new Map();
    if (layer === "mortality") {
      for (const r of S.countries) if (r.log_settler_mortality != null) m.set(r.iso3, r.log_settler_mortality);
    } else if (layer === "institutions") {
      for (const r of S.countries) if (r.avexpr != null) m.set(r.iso3, r.avexpr);
    } else {
      const k = `y${year}`;
      for (const r of S.regression.rows) if (r[k] != null) m.set(r.iso3, r[k]);
    }
    return m;
  }
  function range(layer) {                 // fixed per layer (income: over all years) so colours stay comparable
    if (rangeCache[layer]) return rangeCache[layer];
    let lo = Infinity, hi = -Infinity;
    const sets = layer === "income" ? years().map((y) => valuesFor("income", y)) : [valuesFor(layer)];
    for (const m of sets) for (const v of m.values()) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return (rangeCache[layer] = [lo, hi]);
  }
  function betaText(y) {                  // the 2SLS effect for that income year (first panel of the beta chart)
    try {
      const pn = S.site.beta_chart.panels[0], j = S.beta.years.indexOf(y);
      return j < 0 ? "" : `β = ${fmt(S.beta.panels[pn.key].b[j], ".2f")} · ${pn.label}`;
    } catch (e) { return ""; }
  }

  // ---------------------------------------------------------------- colouring (targets; frame() tweens towards them)
  function retarget() {
    if (!world) return;
    const p = pal();
    vals = valuesFor(st.layer, st.year);
    const [lo, hi] = range(st.layer);
    const stops = (st.layer === "mortality" ? WARM : p.sequential).map(rgb);
    const none = rgb(p.nodata);
    world.iso.forEach((iso, ci) => {
      const v = vals.get(iso);
      let c, a;
      if (v == null) { c = none; a = 0.8; } else { c = ramp(stops, (v - lo) / (hi - lo || 1)); a = 0.95; }
      if (st.sample && !st.sample.has(iso)) a *= 0.15;   // not in the live regression's sample
      cRGB[ci] = [c[0], c[1], c[2], a];
    });
    for (let i = 0; i < n; i++) {
      const c = cRGB[cidx[i]];
      tgt[4 * i] = c[0]; tgt[4 * i + 1] = c[1]; tgt[4 * i + 2] = c[2]; tgt[4 * i + 3] = c[3];
    }
    if (!primed) {                                       // first paint: fade in instead of tweening from black
      cur.set(tgt);
      for (let i = 0; i < n; i++) cur[4 * i + 3] = 0;
      primed = true;
    }
    paintLegend(stops);
    kick();
  }

  // ---------------------------------------------------------------- drawing
  function layout() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    sc = Math.max(W / (LON1 - LON0), (H * 0.62) / (LAT1 - LAT0));       // px per degree: fit the width, never tiny
    base = Math.max(0.9, sc * 0.72);
    const ox = W / 2 - (5 - LON0) * sc, oy = (H - (LAT1 - LAT0) * sc) / 2 + 24;
    if (!world) return;
    for (let i = 0; i < n; i++) {
      px[i] = ox + (world.pts[3 * i] - LON0) * sc;
      py[i] = oy + (LAT1 - world.pts[3 * i + 1]) * sc;
    }
  }

  function step() {                       // move current colours towards the targets; true while still moving
    let moving = false;
    const k = REDUCED ? 1 : 0.16;
    for (let j = 0; j < cur.length; j++) {
      const d = tgt[j] - cur[j];
      if (d === 0) continue;
      if (Math.abs(d) < (j % 4 === 3 ? 0.004 : 0.6)) cur[j] = tgt[j];
      else { cur[j] += d * k; moving = true; }
    }
    return moving;
  }

  function draw() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const par = REDUCED ? 0 : -Math.min(scrollY, 1200) * 0.06;          // slow parallax on scroll
    const R = 150, focus = st.ext != null ? st.ext : st.hov;
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const x = px[i], y = py[i] + par;
      if (x < -8 || x > W + 8 || y < -8 || y > H + 8) continue;
      const dx = x - st.mx, dy = y - st.my, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = i; }
      let r = base, a = cur[4 * i + 3];
      if (!REDUCED && d2 < R * R) { const f = 1 - Math.sqrt(d2) / R; r += base * 1.1 * f * f; }   // glow around the cursor
      if (focus != null) { if (cidx[i] === focus) { r = base * 1.8; a = 1; } else a *= 0.4; }
      ctx.globalAlpha = a;
      ctx.fillStyle = `rgb(${cur[4 * i] | 0},${cur[4 * i + 1] | 0},${cur[4 * i + 2] | 0})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const hov = st.hoverOk && best >= 0 && bd < (sc * 2.4) ** 2 ? cidx[best] : null;
    if (hov !== st.hov) { st.hov = hov; kick(); }
    paintTip();
  }

  function frame() { raf = 0; const moving = step(); draw(); if (moving) kick(); }
  function kick() { if (!raf && world) raf = requestAnimationFrame(frame); }

  function paintTip() {
    const iso = st.hoverOk && st.hov != null ? world.iso[st.hov] : null;
    if (!iso) { tip.hidden = true; return; }
    const v = vals.get(iso);
    tip.textContent = `${nameOf.get(iso) || iso} · ${v == null ? "no data" : `${VALUE_LABEL[st.layer]}: ${fmt(v, ".2f")}`}`;
    tip.style.left = Math.min(st.mx + 14, W - 240) + "px";
    tip.style.top = Math.min(st.my + 16, H - 40) + "px";
    tip.hidden = false;
  }

  // ---------------------------------------------------------------- controls (the card on the Home tab)
  const CAPTION = {
    mortality: () => "Step 1 · Settler mortality. Where European settlers died in large numbers (see the colour bar), " +
                     "they set up extractive colonies; where few died, they settled.",
    institutions: () => "Step 2 · Institutions today. Protection against expropriation, the AJR measure of how secure " +
                        "property rights are. It roughly mirrors the previous map: low settler mortality, strong institutions.",
    income: () => `Step 3 · Income per person (log GDP per capita), ${yearText(st.year)}. ` +
                  "Richer countries mostly coincide with stronger institutions.",
  };

  function buildUI() {
    const host = document.getElementById("bg-controls");
    if (!host) return;
    const ys = years();
    host.innerHTML =
      `<div class="bgctl-row">
         <div class="segmented" id="bg-layers" role="group" aria-label="Background map layer">
           <button type="button" data-layer="mortality">Settler mortality</button>
           <button type="button" data-layer="institutions">Institutions</button>
           <button type="button" data-layer="income">Income</button>
         </div>
         <button type="button" class="button" id="bg-play"></button>
       </div>
       <div class="bgctl-row" id="bg-year-row" hidden>
         <label class="bgctl-year">Income year
           <input type="range" id="bg-year" min="0" max="${ys.length - 1}" step="1" value="0">
           <output id="bg-year-out"></output></label>
         <span class="bgctl-beta" id="bg-beta"></span>
       </div>
       <div class="bgctl-legend"><span id="bg-lo"></span><div class="bgctl-bar" id="bg-bar"></div><span id="bg-hi"></span></div>
       <p class="caption" id="bg-caption" aria-live="polite"></p>`;
    ui = { root: host, play: host.querySelector("#bg-play"), yearRow: host.querySelector("#bg-year-row"),
           slider: host.querySelector("#bg-year"), out: host.querySelector("#bg-year-out"), beta: host.querySelector("#bg-beta"),
           bar: host.querySelector("#bg-bar"), lo: host.querySelector("#bg-lo"), hi: host.querySelector("#bg-hi"),
           cap: host.querySelector("#bg-caption"), layers: [...host.querySelectorAll("#bg-layers button")] };
    ui.layers.forEach((b) => b.addEventListener("click", () => { stopPlay(); st.layer = b.dataset.layer; retarget(); syncUI(); }));
    ui.slider.addEventListener("input", () => { stopPlay(); st.layer = "income"; st.year = ys[Number(ui.slider.value)]; retarget(); syncUI(); });
    ui.play.addEventListener("click", () => (playing ? stopPlay() : startPlay()));
    syncUI();
  }

  function syncUI() {
    if (!ui) return;
    ui.layers.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.layer === st.layer)));
    ui.yearRow.hidden = st.layer !== "income";
    ui.slider.value = years().indexOf(st.year);
    ui.out.textContent = yearText(st.year);
    ui.beta.textContent = st.layer === "income" ? betaText(st.year) : "";
    ui.cap.textContent = CAPTION[st.layer]();
    ui.play.textContent = playing ? "⏸ Pause" : "▶ Play the story";
  }

  function paintLegend(stops) {
    if (!ui) return;
    ui.bar.style.background = `linear-gradient(90deg, ${stops.map((c) => `rgb(${c.map(Math.round)})`).join(",")})`;
    ui.lo.textContent = LEGEND[st.layer][0];
    ui.hi.textContent = LEGEND[st.layer][1];
  }

  // "Play the story": mortality -> institutions -> income, then income year by year (the slider + 2SLS effect follow along)
  function stopPlay() { clearTimeout(playTimer); playTimer = 0; if (playing) { playing = false; syncUI(); } }
  function startPlay() {
    const steps = [{ l: "mortality" }, { l: "institutions" }, ...years().map((y) => ({ l: "income", y }))];
    let i = 0;
    playing = true;
    const next = () => {
      if (!playing) return;
      if (i >= steps.length) { stopPlay(); return; }
      const s = steps[i++];
      st.layer = s.l;
      if (s.y != null) st.year = s.y;
      retarget(); syncUI();
      playTimer = setTimeout(next, s.l === "income" ? 1500 : 3500);
    };
    next();
  }

  // ---------------------------------------------------------------- public API
  function init(state, opts = {}) {
    S = state;
    if (opts.busy) BUSY += "," + opts.busy;
    cv = document.getElementById("bg-map");
    if (!cv) return;
    ctx = cv.getContext("2d");
    nameOf = new Map(S.countries.map((r) => [r.iso3, r.country]));
    const ys = years();
    st.year = ys.includes(1995) ? 1995 : ys[ys.length - 1];
    tip = document.createElement("div");
    tip.className = "bg-tip"; tip.hidden = true;
    document.body.appendChild(tip);
    buildUI();

    addEventListener("pointermove", (e) => {
      st.mx = e.clientX; st.my = e.clientY; st.hoverOk = !e.target.closest(BUSY); kick();
    }, { passive: true });
    document.documentElement.addEventListener("mouseleave", () => { st.mx = st.my = -9999; st.hoverOk = false; kick(); });
    addEventListener("resize", () => { layout(); kick(); });
    if (!REDUCED) addEventListener("scroll", kick, { passive: true });
    darkMQ.addEventListener("change", () => { retarget(); });

    const worldUrl = opts.worldUrl || "assets/world_dots.json";
    fetch(worldUrl).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((w) => {
      world = w; n = w.pts.length / 3;
      cidx = Uint16Array.from({ length: n }, (_, i) => w.pts[3 * i + 2]);
      px = new Float32Array(n); py = new Float32Array(n);
      cur = new Float32Array(4 * n); tgt = new Float32Array(4 * n);
      isoIndex = new Map(w.iso.map((c, i) => [c, i]));
      layout(); retarget();
    }).catch((e) => console.warn(`BgMap: ${worldUrl} could not be loaded`, e));
  }

  function setTab(id) {
    document.body.dataset.tab = id;
    if (id !== "explore" && st.sample) { st.sample = null; retarget(); }
  }

  function setLive(sample, year) {
    if (!S) return;
    stopPlay();
    st.sample = sample; st.layer = "income";
    const ys = years(), y = year === "ajr" ? 1995 : year;
    st.year = ys.includes(y) ? y : ys.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
    retarget(); syncUI();
  }

  function highlight(iso) {
    st.ext = iso && isoIndex.has(iso) ? isoIndex.get(iso) : null;
    kick();
  }

  function mountUI() {
    const host = document.getElementById("bg-controls");
    if (!S || !host || host.firstElementChild) return;
    buildUI();
    if (world) retarget();
  }

  return { init, setTab, setLive, highlight, mountUI };
})();
