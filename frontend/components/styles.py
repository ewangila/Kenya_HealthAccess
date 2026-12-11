import streamlit as st
from config.settings import THEME

def inject_custom_css():
    st.markdown(f"""
    <style>
    .stApp {{ background:{THEME['bg_main']}; color:{THEME['text_primary']}; }}
    section[data-testid="stSidebar"] {{ background:#fff; border-right:1px solid {THEME['border']}; }}
    .platform-header {{ background:linear-gradient(135deg,{THEME['primary']},#1665A3);
      padding:1.3rem 1.6rem; border-radius:10px; color:white; margin-bottom:1rem; }}
    .platform-header h1 {{ color:white; margin:0; font-size:1.55rem; }}
    .platform-header p {{ color:#E2E8F0; margin:.35rem 0 0; }}
    .kpi-card {{ background:white; border:1px solid {THEME['border']};
      border-top:4px solid {THEME['primary']}; border-radius:8px;
      padding:1rem; min-height:112px; }}
    .kpi-card.teal {{ border-top-color:{THEME['secondary']}; }}
    .kpi-card.amber {{ border-top-color:{THEME['accent']}; }}
    .kpi-card.danger {{ border-top-color:{THEME['danger']}; }}
    .kpi-label {{ color:{THEME['text_muted']}; font-size:.76rem; font-weight:700; }}
    .kpi-value {{ color:{THEME['text_primary']}; font-size:1.5rem; font-weight:700; }}
    .kpi-sub {{ color:{THEME['text_muted']}; font-size:.78rem; }}
    </style>""", unsafe_allow_html=True)
