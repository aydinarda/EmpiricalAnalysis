import streamlit as st

from common import PLOT_CONFIG, load, map_figure, palette, site, text

st.markdown(text("map_intro"))
layers = site()["map"]["layers"]
counts = {l["value"]: sum(r["mortality_source"] == l["value"] for r in load("countries")) for l in layers}
labels = {l["value"]: f"{l['label']} ({counts[l['value']]})" for l in layers}
on = st.pills("Layers", list(labels), selection_mode="multi", default=list(labels),
              format_func=labels.get, label_visibility="collapsed")
st.plotly_chart(map_figure(set(on or []), palette()), theme=None, config=PLOT_CONFIG)
st.caption(text("map_note"))
