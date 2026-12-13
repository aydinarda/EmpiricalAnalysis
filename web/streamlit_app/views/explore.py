import streamlit as st

from common import (LETTERS, PLOT_CONFIG, TABLE4_GROUPS, background_map, beta_figure, countries_df, esc, fit_text,
                    fmt, live_figure, live_run, live_table, load, palette, quiz_score, site, table, table4_view,
                    tables_css, text, year_label)

st.markdown(text("explore_intro"))
st.markdown(text("explore_hypotheses"))
st.subheader(text("beta_chart_title"), anchor=False)
st.plotly_chart(beta_figure(palette()), theme=None, config=PLOT_CONFIG)
st.caption(text("explore_chart_note"))
st.markdown(text("explore_results"))

# Tables 2/3
toggle = text("table_toggle")
head, switch = st.columns([3, 2], vertical_alignment="bottom")
choice = switch.segmented_control("Table view", toggle, default=toggle[0], label_visibility="collapsed") or toggle[0]
main = choice == toggle[0]
head.subheader(text("table2_title") if main else text("table3_title"), anchor=False)
table("table2" if main else "table3", note=text("explore_table2_note"))


@st.fragment  # the window filter of Table 4 (bindTable4() in app.js) reruns only the table
def table4():
    st.subheader(text("table4_title"), anchor=False)
    c1, c2 = st.columns([1, 1], vertical_alignment="center")
    group = c1.segmented_control("Table 4 window filter", list(TABLE4_GROUPS), format_func=TABLE4_GROUPS.get,
                                 default="all", label_visibility="collapsed", key="t4_group") or "all"
    rejected = c2.toggle("Highlight rejected (|t| > 2.00)", key="t4_rejected")
    table("table4", body=table4_view(group, rejected))
    st.caption("Hover over a cell to inspect estimates, standard errors, and hypothesis tests.")
    st.caption(text("explore_table4_note"))


table4()


@st.fragment  # a change of the regression's options reruns only this part of the page
def live_regression():
    S, reg = site(), load("regression")
    L = S["live"]
    st.subheader(text("live_title"), anchor=False)
    st.markdown(text("live_intro"))
    c1, c2, c3, c4 = st.columns([1, 1.4, 1, 2.4], vertical_alignment="bottom")
    year = c1.selectbox("Income year", ["ajr", *reg["years"]], format_func=year_label, key="l_year")
    samples = {x["id"]: x["label"] for x in L["samples"]}
    sample = c2.selectbox("Sample", list(samples), format_func=samples.get, key="l_sample")
    compare = c3.selectbox("Test change since", [None, *reg["years"]], disabled=year == "ajr", key="l_compare",
                           format_func=lambda y: "No comparison" if y is None else year_label(y))
    labels = {o["id"]: o["label"] for o in L["options"]}
    chosen = c4.pills("Controls and exclusions", list(labels), selection_mode="multi", format_func=labels.get,
                      label_visibility="hidden", key="l_opts") or []
    opts = {"year": year, "sample": sample, "compare": None if year == "ajr" else compare,
            **{k: k in chosen for k in labels}}
    res = live_run(tuple(sorted(opts.items(), key=lambda kv: kv[0])))

    left, right = st.columns([1, 1.25], gap="large")
    with left:
        if res:
            st.html(f"<style>{tables_css()}</style>{live_table(res, opts)}")
        else:
            st.caption("Not enough countries for this regression.")
        st.caption(text("live_note"))
    with right:
        if res:
            fig, fit = live_figure(res, opts, palette())
            st.plotly_chart(fig, theme=None, config=PLOT_CONFIG, key="live_chart")
            if fit:
                st.markdown(fit_text(fit))
        st.caption(text("live_chart_note"))
    # the background map shows this sample and income year (setLive() in bgmap.js)
    background_map("explore", key="bgmap_live", sample=res["main"]["iso3"] if res else None, year=opts["year"])


live_regression()


def _answer(qi, pi, oi):
    st.session_state.quiz_answers[(qi, pi)] = oi


@st.fragment  # answering a question reruns only the quiz (buildQuiz() in app.js)
def quiz():
    Q = site()["quiz"]
    answers = st.session_state.setdefault("quiz_answers", {})
    st.subheader(text("quiz_title"), anchor=False)
    left, right = st.columns([3, 1], vertical_alignment="bottom")
    left.caption(text("quiz_note"))
    right.markdown(f"**{quiz_score(answers)}**")
    css = []
    with st.container(key="quiz"):
        for qi, q in enumerate(Q):
            with st.container(border=True, key=f"quiz_q{qi}"):
                st.markdown(f"**{q['title']}**")
                st.markdown(q["setup"])
                for pi, part in enumerate(q["parts"]):
                    st.markdown(f"**{part['q']}**")
                    a = answers.get((qi, pi))
                    for oi, opt in enumerate(part["opts"]):
                        key, mark = f"quiz_{qi}_{pi}_{oi}", f"{LETTERS[oi]}."
                        if a is not None and oi == part["correct"]:
                            mark = "✓"
                            css.append(f".st-key-{key} button {{ border-color: #2ea043 !important; background: rgba(46, 160, 67, 0.2) !important; }}")
                        elif a is not None and oi == a:
                            mark = "✗"
                            css.append(f".st-key-{key} button {{ border-color: #da3633 !important; background: rgba(218, 54, 51, 0.18) !important; }}")
                        st.button(f"**{mark}** {opt}", key=key, width="stretch", disabled=a is not None,
                                  on_click=_answer, args=(qi, pi, oi))
                    if a is not None:
                        ok = a == part["correct"]
                        st.html(f'<div class="exam" style="margin: 0"><p class="fb"><strong>{"Correct." if ok else "Not quite."}</strong>'
                                f'{esc(part["why"])}</p></div>')
    st.button("Start again", key="quiz_reset", on_click=lambda: st.session_state.quiz_answers.clear())
    st.html("<style>" + tables_css() + """
.st-key-quiz button { justify-content: flex-start; text-align: left; background: var(--plane); }
[class*="st-key-quiz_q"], .st-key-quiz_reset button { background: var(--plane); }
.st-key-quiz button p { text-align: left; }
.st-key-quiz button:disabled { color: inherit !important; cursor: default; }
""" + "\n".join(css) + "</style>")


quiz()

# Country data
st.subheader("Country data", anchor=False)
st.markdown(text("explore_data_intro"))
S = site()
df = countries_df()
sources = {"": "All", **{l["value"]: l["label"] for l in S["map"]["layers"]}}
samples = {"": "All", "1": "AJR base sample", "0": "Not in the base sample"}
c1, c2, c3 = st.columns([1, 1, 2], vertical_alignment="bottom")
src = c1.selectbox("Source", list(sources), format_func=sources.get)
smp = c2.selectbox("Sample", list(samples), format_func=samples.get)
q = c3.text_input("Search", placeholder="Country or code").strip().lower()

rows = df
if src:
    rows = rows[rows["mortality_source"] == src]
if smp:
    rows = rows[rows["base_sample"] == int(smp)]
if q:
    hit = False
    for c in ("country", "iso3", "ajr_code", "donor"):
        hit = hit | rows[c].fillna("").str.lower().str.contains(q, regex=False)
    rows = rows[hit]

cols = S["data_table"]
view = rows[[c["column"] for c in cols]].copy()
config = {}
for c in cols:
    if c.get("format") == "yesno":
        view[c["column"]] = view[c["column"]].map(lambda v: fmt(v, "yesno"))
        config[c["column"]] = st.column_config.TextColumn(c["label"])
    elif c.get("format"):
        config[c["column"]] = st.column_config.NumberColumn(c["label"], format=f"%{c['format']}")
    else:
        view[c["column"]] = view[c["column"]].fillna("")
        config[c["column"]] = st.column_config.TextColumn(c["label"])
st.dataframe(view, column_config=config, hide_index=True, width="stretch", height=420)
left, right = st.columns([3, 1], vertical_alignment="center")
left.caption(f"{len(rows)} of {len(df)} countries")
right.download_button("Download CSV", rows.to_csv(index=False).encode("utf-8"), "ajr_settler_mortality.csv",
                      "text/csv", width="stretch")
