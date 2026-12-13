import streamlit as st

from common import load, text

st.markdown(f"#### {text('home_lead')}")
cols = st.columns(len(load("headline")["tiles"]))
for col, tile in zip(cols, load("headline")["tiles"]):
    with col:
        st.metric(tile["label"], tile["value"], border=True)
        st.caption(tile["detail"])
st.caption(text("home_tiles_note"))
st.html('<div class="bgctl" id="bg-controls"></div>')   # filled by bgmap.js (layer buttons, year slider, legend)
left, right = st.columns(2, gap="large")
left.markdown(text("home_idea"))
right.markdown(text("home_extension"))
