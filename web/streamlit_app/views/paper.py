import streamlit as st

from common import DATA, PLOT_CONFIG, TABLE1_PANELS, fit_text, palette, paper_figure, site, table, table1_view, text

st.markdown(text("paper_intro"))


def _status(msg):
    st.session_state.t1_status = msg


def _on_panel():
    v = st.session_state.t1_panel or "all"
    _status("Showing all panels." if v == "all" else f"Showing {TABLE1_PANELS[v]} only.")


def _on_focus():
    v = st.session_state.t1_focus
    _status(f"Specification {v} is highlighted." if v else "Column focus cleared.")


def _on_compare():
    if not st.session_state.t1_compare:
        return _status("AJR comparison cleared.")
    n = table1_view(compare=True)[1]
    _status("The comparison rows could not be found." if n is None else
            "1 coefficient differs from the published AJR value." if n == 1 else
            f"{n} coefficients differ from the published AJR values.")


@st.fragment  # the controls of Table 1 (the script at the end of web/pages/index.html) rerun only the table
def table1():
    st.subheader(text("table1_title"), anchor=False)
    c1, c2, c3 = st.columns([1.5, 2.6, 1.2], vertical_alignment="center")
    panel = c1.segmented_control("Select panel", list(TABLE1_PANELS), format_func=TABLE1_PANELS.get, default="all",
                                 label_visibility="collapsed", key="t1_panel", on_change=_on_panel) or "all"
    focus = c2.pills("Focus on one specification", [f"({i})" for i in range(1, 10)], label_visibility="collapsed",
                     key="t1_focus", on_change=_on_focus)
    se = c3.toggle("Show standard errors", value=True, key="t1_se",
                   on_change=lambda: _status("Standard errors are shown." if st.session_state.t1_se
                                             else "Standard errors are hidden."))
    compare = c3.toggle("Compare with AJR", key="t1_compare", on_change=_on_compare)
    st.caption(st.session_state.get("t1_status", "Select a numbered column to focus on one specification."))
    body, _ = table1_view(panel, se, int(focus.strip("()")) if focus else None, compare)
    table("table1", note=text("paper_table_note"), body=body)


table1()
st.markdown(text("paper_interpretation"))
st.markdown(text("paper_figures_intro"))


@st.fragment  # a filter change redraws only the figures
def figures():
    labels = {o["id"]: o["label"] for o in site()["live"]["options"] if o["figures"]}
    chosen = st.pills("Sample of the figures", list(labels), selection_mode="multi", format_func=labels.get,
                      label_visibility="collapsed", key="fig_opts") or []
    opts = {k: k in chosen for k in labels}
    p = palette()
    for col, spec in zip(st.columns(2, gap="medium"), site()["figures"]):
        with col:
            fig, fit = paper_figure(spec, opts, p)
            st.plotly_chart(fig, theme=None, config=PLOT_CONFIG, key=f"chart_{spec['id']}")
            st.markdown(fit_text(fit) if fit else "Not enough countries for a fitted line.")
            st.caption(text(spec["note"]))
            with st.expander("R output (PNG)"):
                st.image(str(DATA / "figures" / spec["png"]), width="stretch")


figures()
