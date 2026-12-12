"""Streamlit version of the website: four pages, the same content as the static site in web/pages/.

Run from the repository root:  python3 -m streamlit run web/streamlit_app/app.py
The data in data/ and bgmap/ are written by web/build_data.py; at runtime the app only runs the live regressions.
"""
import streamlit as st

from common import background_map, page_style, site

S = site()
st.set_page_config(page_title=S["title"], layout="wide")

views = {"home": "views/home.py", "map": "views/map.py", "paper": "views/paper.py", "explore": "views/explore.py"}
pages = [st.Page(views[t["id"]], title=t["label"], url_path=t["id"], default=(i == 0)) for i, t in enumerate(S["tabs"])]
nav = st.navigation(pages, position="top")
page_style()

st.title(S["title"], anchor=False)
st.caption(S["subtitle"])
nav.run()

st.divider()
links = S["links"]
st.caption(f"{S['authors']}  \n{S['texts']['sources']}  \n"
           f"[Repository]({links['repository']}) · [Original repository]({links['original_repository']}) · "
           f"[AJR (2001), AER]({links['paper']})")
background_map(nav.url_path or S["tabs"][0]["id"], key="bgmap")   # the default page's url_path is ""
