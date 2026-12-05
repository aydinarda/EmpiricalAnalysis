import streamlit as st

from common import DATA, PLOT_CONFIG, fit_text, palette, paper_figure, site, table, text

st.markdown(text("paper_intro"))
table("table1", text("table1_title"), text("paper_table_note"))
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
