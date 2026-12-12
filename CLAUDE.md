# Project notes

Replication (R) and extension (Python) of Acemoglu, Johnson & Robinson (2001), plus a website that presents the results.

## Layout
- `replication.R`: replication (Table 4, Figures 1 and 3) → `output/`.
- `AJR_section5_results.ipynb`: extension (Section 5 of the report) → `results/`, `figures/section5/`. Reads only `data/source/`.
- `web/`: website. `web/build_data.py` copies and converts `output/`, `results/` into `web/pages/data/` (GitHub Pages) and `web/streamlit_app/data/` (Streamlit). Both apps show the same content; texts and the map registry live in `web/shared/site.json`. The live regression exists twice, `web/streamlit_app/estimator.py` (also used by `build_data.py` to check it against the notebook) and `web/pages/assets/estimator.js`; `node web/tests/check_estimator.js` compares them (run after the build).
- `web/streamlit_app/bgmap/`: Streamlit component that loads the static site's background dot map (`web/pages/assets/bgmap.js`) into the Streamlit page. `index.html` and `bridge.js` are written by hand (the bridge plays the part of `app.js`); `bgmap.js`, `bgmap.css`, `world_dots.json` and `data.json` are copied or written there by `build_data.py`. `web/make_world_dots.py` (shapely, numpy) rebuilds `world_dots.json`; it is not part of the build.
- `.github/workflows/keep-awake.yml` + `.github/scripts/keep_awake.py`: open the Streamlit app in a headless browser every 8 hours (Community Cloud sleeps after 12 hours without traffic; a plain HTTP request does not count) and click the wake-up button if it sleeps. Needs the repository variable `STREAMLIT_URL`; skipped while it is not set.

## Commands
```
python3 -m nbconvert --to notebook --execute --inplace AJR_section5_results.ipynb   # extension
python3 web/build_data.py                                                           # website data
python3 -m http.server 8000 -d web/pages                                            # static site
python3 -m streamlit run web/streamlit_app/app.py                                   # Streamlit
```

## Conventions
- All file content (code, comments, notebooks, site texts) is in English.
- Hypothesis tests stay within the course slides: OLS/2SLS with classic s²(X'X)⁻¹ standard errors, t-tests, F = t².
- Light computation at runtime is allowed in both apps (e.g. OLS/2SLS on the ≤70-country samples when a filter changes). In Streamlit, wrap it in `@st.cache_data` (keyed by the inputs) and use `st.fragment` where a widget should rerun only its part of the page. Heavy work stays offline in the notebook and `web/build_data.py`: reading source data (Maddison, WDI, IMF), imputation, the full estimation. A runtime estimator must reproduce the notebook's numbers (classic s²(X'X)⁻¹ standard errors) and be identical in `app.js` and `common.py`.
- Both apps must stay identical: a change to a figure goes into both `web/pages/assets/app.js` and `web/streamlit_app/common.py` (same settings from `site.json`, same `fmt()` rules). Texts change only in `web/shared/site.json` (the quiz too: `quiz`, `quiz_title`, `quiz_note`). The table controls exist twice as well: Table 1 in the script at the end of `web/pages/index.html` ↔ `table1_view()`, Table 4 in `bindTable4()`/`applyTable4View()` ↔ `table4_view()`; both mark the same cells (columns counted visually, across `colspan`). Styles shared by both apps go into `web/shared/tables.css`.
- The generated `data/` folders of both apps are committed (Streamlit Cloud has no build step); the Pages workflow rebuilds its own copy.

## Open TODO
- **AJR-assigned settler mortality (Albouy, 2012).** AJR assign many countries the mortality of another country in the same disease environment, but their data has no flag for this (identical values only hint at it: 20 groups share a value). Add Albouy's (2012) classification of the 64 base countries (own estimate vs. assigned) to `data/source/`, and in notebook section 11 split `mortality_source = "AJR (2001)"` into own and `"AJR (assigned, Albouy 2012)"`. Then add the new value to `map.layers` in `web/shared/site.json`; the apps need no code change (`build_data.py` asserts that every source has a layer).
- **Tanzania.** In AJR's data `extmort4` = 145 (as in their Appendix Table A2) but `logem4` = log(280). The map shows `extmort4`; regressions use `logem4`.

## Website assumptions (decided without the group; revisit if needed)
- Tab "Main Results of the Paper" = AJR's main results as reproduced by our R code (report Table 1, Figures 1–2); tab "Explore Yourself & Our Extension" = Section 5 (β by year, Tables 2–4) plus the country data table.
- Map layer "AJR (2001)" = all 87 AJR countries with settler mortality (the 64 base countries and 23 others, incl. GBR and FRA); the map shows `extmort4` (AJR Appendix Table A2), not `exp(logem4)`.
- Color scale: log, fixed range 2.5–3,000 (independent of the layer filter); map resolution 50m so that Barbados, Hong Kong, Malta and Singapore are drawn.
- `oil_rich` exists only for the extension sample (70 countries); blank elsewhere. Country names come from World Bank metadata (e.g. "Egypt, Arab Rep.").
- Table 1 adds the published AJR coefficients (row "AJR (2001) published") as constants in `build_data.py`; the first-stage F row of the report is left out (not in the R output).
- β chart: 95% CI = β ± 2.00·se, from the two-decimal se in `results/table2.csv`; points of Panels A–C are dodged by ±1.15 years.
- Site texts are adapted from the PS3 report; authors are listed without student IDs.
- Libraries: Plotly.js 3.6.0 (geo bundle) and marked 12.0.2 from cdnjs; Streamlit 1.50.0, plotly 6.8.0, pandas 2.3.3. Light and dark mode follow the system/Streamlit theme; Streamlit keeps its default theme colors (red widgets).
- Figures 1–2 on the website are drawn from `countries.csv`; the Figure 1 sample (75 countries) repeats the six exclusions of `replication.R` (`FIG1_EXCLUDED` in `build_data.py`). The PNGs from R stay available under each figure.
- Live regression: Maddison years use the balanced sample (as Tables 2–4), "AJR data, 1995" all countries with AJR's income; exclusions follow AJR's `rich4` (Neo-Europes) and `africa` dummies; tests use the exact t critical value for N − K (the report's ≈ 2.00). Default view = AJR data, base sample, so it reproduces AJR Table 4 (1).
- Streamlit equivalents of the static site's controls: Table 1's column focus is a row of (1)–(9) buttons (clicking a heading is not possible); Table 4's detail bar is a tooltip on each cell; the country data table does not highlight rows on the background map (`st.dataframe` reports no hover). Table 2's controls (`bindTable2()` in `app.js`) look for `[data-table="table2"]`, which the static site does not have (Tables 2/3 render into `#t23`), so they are inactive there and not ported.
- Background map in Streamlit: its colors follow the system color scheme (as on the static site), the rest of the page the Streamlit theme; page background = Streamlit's default theme background with the static site's glows.
