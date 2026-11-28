"""Mock fixture loader for MOCK_GEMINI=true mode (no API key required)."""

import json
import re
from typing import Any

from app.config import SHARED_DIR
from app.models import AskResponse, Envelope, ExplainRequest

FIXTURES_DIR = SHARED_DIR / "fixtures"
DEFAULT_FIXTURE = "circuit-single-bulb"


def list_fixture_names() -> list[str]:
    if not FIXTURES_DIR.exists():
        return []
    return sorted(p.stem for p in FIXTURES_DIR.glob("*.json"))


def load_fixture_envelope(name: str | None = None) -> Envelope:
    key = name or DEFAULT_FIXTURE
    path = FIXTURES_DIR / f"{key}.json"
    if not path.exists():
        available = ", ".join(list_fixture_names())
        raise KeyError(f"Unknown fixture '{key}'. Available: {available}")
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return Envelope.model_validate(data)


def _mock_circuit_ask(envelope: Envelope, q: str) -> AskResponse:
    components = envelope.spec.get("components", [])
    connections = envelope.spec.get("connections", [])
    existing_ids = {c["id"] for c in components}

    if "equation" in q or "graph" in q or "formula" in q:
        return AskResponse(
            action="switch_domain",
            ops=[],
            target_domain="equation",
            note="Mock mode: switching to equation graph view.",
        )

    if any(w in q for w in ("switch", "close", "open", "toggle")):
        sw = next((c["id"] for c in components if c.get("type") == "switch"), "S1")
        return AskResponse(
            action="patch",
            ops=[{"op": "toggle_switch", "id": sw}],
            note=f"Mock mode: toggled switch {sw}.",
        )

    volt_match = re.search(r"(\d+(?:\.\d+)?)\s*v\b", q)
    if volt_match and ("volt" in q or "battery" in q or volt_match):
        bat = next((c["id"] for c in components if c.get("type") == "battery"), "B1")
        v = float(volt_match.group(1))
        return AskResponse(
            action="patch",
            ops=[{"op": "set_value", "id": bat, "field": "voltage", "value": v}],
            note=f"Mock mode: set {bat} voltage to {v} V.",
        )

    # Pick next free bulb ID (L2, L3, ...)
    idx = 2
    while f"L{idx}" in existing_ids:
        idx += 1
    new_id = f"L{idx}"
    new_bulb = {
        "id": new_id,
        "type": "bulb",
        "resistance": 10,
        "rated_voltage": 9,
    }
    bat_id = next((c["id"] for c in components if c.get("type") == "battery"), "B1")

    if "parallel" in q:
        return AskResponse(
            action="patch",
            ops=[
                {"op": "add_component", "component": new_bulb},
                {"op": "connect", "from": f"{bat_id}.+", "to": f"{new_id}.a"},
                {"op": "connect", "from": f"{new_id}.b", "to": f"{bat_id}.-"},
            ],
            note=f"Mock mode: added {new_id} in parallel across {bat_id}.",
        )

    # Default ("what if I add a second bulb?"): splice new bulb in series before B1.-
    neg_term = f"{bat_id}.-"
    return_edge = next(
        (e for e in connections if len(e) == 2 and (e[0] == neg_term or e[1] == neg_term)),
        None,
    )
    if return_edge:
        prev_term = return_edge[0] if return_edge[1] == neg_term else return_edge[1]
        ops = [
            {"op": "add_component", "component": new_bulb},
            {"op": "disconnect", "from": return_edge[0], "to": return_edge[1]},
            {"op": "connect", "from": prev_term, "to": f"{new_id}.a"},
            {"op": "connect", "from": f"{new_id}.b", "to": neg_term},
        ]
    else:
        ops = [
            {"op": "add_component", "component": new_bulb},
            {"op": "connect", "from": f"{bat_id}.+", "to": f"{new_id}.a"},
            {"op": "connect", "from": f"{new_id}.b", "to": neg_term},
        ]
    return AskResponse(
        action="patch",
        ops=ops,
        note=f"Mock mode: added {new_id} in series.",
    )


def _mock_equation_ask(envelope: Envelope, q: str) -> AskResponse:
    if "circuit" in q:
        return AskResponse(
            action="switch_domain",
            ops=[],
            target_domain="circuit",
            note="Mock mode: switching to circuit simulator.",
        )

    if "power" in q:
        return AskResponse(
            action="patch",
            ops=[
                {
                    "op": "change_formula",
                    "formula": "V^2 / R",
                    "outputVar": "P",
                }
            ],
            note="Mock mode: switched formula to electrical power P = V^2 / R.",
        )

    slider = envelope.spec.get("sliderVar", "R")
    variables = envelope.spec.get("variables", [])
    current_val = next(
        (v["value"] for v in variables if v.get("name") == slider), 10.0
    )
    num_match = re.search(r"(-?\d+(?:\.\d+)?)", q)
    next_val = float(num_match.group(1)) if num_match else round(current_val * 2, 2)
    return AskResponse(
        action="patch",
        ops=[{"op": "set_param", "name": slider, "value": next_val}],
        note=f"Mock mode: set {slider} = {next_val}.",
    )


def _mock_pendulum_ask(envelope: Envelope, q: str) -> AskResponse:
    num_match = re.search(r"(-?\d+(?:\.\d+)?)", q)
    if "moon" in q or "gravity" in q or "g =" in q:
        val = float(num_match.group(1)) if num_match else 1.62
        return AskResponse(
            action="patch",
            ops=[{"op": "set_param", "name": "gravity", "value": val}],
            note=f"Mock mode: set gravity to {val} m/s².",
        )
    if "damp" in q or "friction" in q or "air" in q:
        val = float(num_match.group(1)) if num_match else 0.4
        return AskResponse(
            action="patch",
            ops=[{"op": "set_param", "name": "damping", "value": val}],
            note=f"Mock mode: set damping to {val}.",
        )
    if "angle" in q or "deg" in q:
        val = float(num_match.group(1)) if num_match else 90.0
        return AskResponse(
            action="patch",
            ops=[{"op": "set_param", "name": "initial_angle_deg", "value": val}],
            note=f"Mock mode: set initial angle to {val}°.",
        )
    current_len = float(envelope.spec.get("length", 1.0))
    next_len = float(num_match.group(1)) if num_match else round(current_len * 2, 2)
    return AskResponse(
        action="patch",
        ops=[{"op": "set_param", "name": "length", "value": next_len}],
        note=f"Mock mode: set string length to {next_len} m.",
    )


def mock_ask_response(envelope: Envelope, question: str | None) -> AskResponse:
    """Return valid domain-specific mock patch ops without calling Gemini."""
    q = (question or "").lower()
    if envelope.domain == "circuit":
        return _mock_circuit_ask(envelope, q)
    if envelope.domain == "equation":
        return _mock_equation_ask(envelope, q)
    if envelope.domain == "pendulum":
        return _mock_pendulum_ask(envelope, q)
    return AskResponse(action="patch", ops=[], note="Mock mode: no-op.")


def mock_explain_text(req: ExplainRequest) -> str:
    """Build a deterministic explanation referencing only provided issue codes and numbers."""
    metrics = req.simulation_result.get("metrics", {})
    if not req.issues:
        summary = ", ".join(f"{k}={v}" for k, v in metrics.items())
        return (
            f"[MOCK] '{req.envelope.title}' solved cleanly with no issues. "
            f"Solver metrics: {summary}."
        )

    parts = [f"[MOCK] Simulation detected {len(req.issues)} issue(s):"]
    for issue in req.issues:
        target = f" on {issue.targetId}" if issue.targetId else ""
        details = ", ".join(f"{k}={v}" for k, v in issue.params.items())
        suffix = f" ({details})" if details else ""
        parts.append(f"- {issue.code} [{issue.severity}]{target}{suffix}")
    return "\n".join(parts)


def mock_generic_html(title: str) -> str:
    """Minimal self-contained sandbox HTML for MOCK_GEMINI=true mode."""
    safe_title = title.replace("<", "&lt;").replace(">", "&gt;")
    return f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';" />
  <title>{safe_title}</title>
</head>
<body style="font-family:system-ui;padding:16px">
  <div style="background:#fef3c7;padding:8px;border-radius:6px;margin-bottom:12px">
    AI-generated simulation, not verified (MOCK_GEMINI mode)
  </div>
  <h2>{safe_title}</h2>
  <p>Governing equations: y = k * x</p>
  <p>Assumptions: Linear mock placeholder.</p>
  <script>window.parent.postMessage({{ type: "ready" }}, "*");</script>
</body>
</html>"""
