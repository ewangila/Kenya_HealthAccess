import html
import streamlit as st

def render_page_header(title, subtitle, badge="Decision Support Tool"):
    st.markdown(
        f'<div class="platform-header"><small>{html.escape(badge)}</small>'
        f'<h1>{html.escape(title)}</h1><p>{html.escape(subtitle)}</p></div>',
        unsafe_allow_html=True,
    )

def render_kpi_card(label, value, subtext="", variant="primary"):
    cls = variant if variant in {"teal", "amber", "danger"} else ""
    st.markdown(
        f'<div class="kpi-card {cls}"><div class="kpi-label">{html.escape(str(label))}</div>'
        f'<div class="kpi-value">{html.escape(str(value))}</div>'
        f'<div class="kpi-sub">{html.escape(str(subtext))}</div></div>',
        unsafe_allow_html=True,
    )

def render_api_error(message):
    st.error(f"**Data service unavailable:** {message}")
