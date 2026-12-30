"""Secure Jinja2 Markdown renderer for F20 using controlled template directory and StrictUndefined."""

from __future__ import annotations

import os
from typing import Any

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape


TEMPLATE_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "templates")


def _md_cell(value: Any) -> str:
    """Safely flatten untrusted user text for Markdown table cells."""
    if value is None:
        return "—"
    s = str(value).replace("\r\n", " ").replace("\n", " ").replace("|", "\\|").strip()
    return s if s else "—"


def _build_env() -> Environment:
    env = Environment(
        loader=FileSystemLoader(TEMPLATE_ROOT),
        autoescape=select_autoescape(enabled_extensions=("html", "xml"), default_for_string=False),
        undefined=StrictUndefined,
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["md_cell"] = _md_cell
    env.filters["money"] = lambda v: f"{float(v):,.2f}" if isinstance(v, (int, float)) else "—"
    return env


def render_blueprint_markdown(package: dict[str, Any]) -> str:
    env = _build_env()
    tpl = env.get_template("blueprint_templates/blueprint.md.j2")
    return tpl.render(pkg=package)


def render_monitoring_protocol_markdown(package: dict[str, Any]) -> str:
    env = _build_env()
    tpl = env.get_template("monitoring_protocol_templates/protocol.md.j2")
    return tpl.render(pkg=package)


def render_replication_comparison_markdown(comparison: dict[str, Any]) -> str:
    env = _build_env()
    tpl = env.get_template("report_templates/comparison.md.j2")
    return tpl.render(cmp=comparison)


def render_replication_checklist_markdown(comparison: dict[str, Any]) -> str:
    env = _build_env()
    tpl = env.get_template("replication_checklist_templates/checklist.md.j2")
    return tpl.render(cmp=comparison)
