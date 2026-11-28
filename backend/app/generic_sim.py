"""
Sandboxed generic HTML simulation generator using GEMINI_MODEL_CODEGEN.

Security invariants enforced on every returned HTML document:
  1. Strip any external <script src>, <link href>, or CSS @import tags.
  2. Inject strict CSP (no network access: default-src 'none') so sandboxed
     iframes can never reach external origins.
  3. Inject an error bridge + post-paint ready fallback so syntax/runtime bugs
     trigger auto-retry immediately while valid sims never false-timeout.
"""

import json
import logging
import re
from typing import Any

from app.config import Settings
from app.gemini_client import (
    GeminiTransport,
    GoogleGenAITransport,
    generate_validated_json,
    make_media_part,
)
from app.gemini_service import decode_base64_payload
from app.models import GenericSimRequest, GenericSimResponse

logger = logging.getLogger("curiofy.generic_sim")

STRICT_CSP_META = (
    '<meta http-equiv="Content-Security-Policy" '
    "content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;\" />"
)

ERROR_BRIDGE_SCRIPT = """<script>
(function () {
  window.__curiofyHadError = false;
  window.__curiofyReadySent = false;
  function reportErr(msg) {
    window.__curiofyHadError = true;
    try {
      window.parent.postMessage({ source: "curiofy-sandbox", type: "error", message: String(msg || "Unknown error") }, "*");
    } catch (_) {}
  }
  window.addEventListener("error", function (ev) {
    reportErr(ev.message || (ev.error && ev.error.message) || "Script runtime error");
  });
  window.addEventListener("unhandledrejection", function (ev) {
    var r = ev.reason;
    reportErr((r && r.message) || String(r || "Unhandled promise rejection"));
  });
  window.addEventListener("securitypolicyviolation", function (ev) {
    var dir = String(ev.violatedDirective || "");
    if (dir.indexOf("script-src") === 0 || dir.indexOf("default-src") === 0) {
      reportErr("CSP blocked " + dir + " (" + (ev.blockedURI || "inline") + ")");
    }
  });
})();
</script>"""

READY_FALLBACK_SCRIPT = """<script>
(function () {
  function finalizeReady() {
    if (window.__curiofyHadError || window.__curiofyReadySent) return;
    var hasInteractive = !!document.querySelector("canvas, svg, input, button");
    var textLen = (document.body && document.body.innerText ? document.body.innerText.trim().length : 0);
    if (!hasInteractive || textLen < 12) {
      window.__curiofyHadError = true;
      try {
        window.parent.postMessage({
          source: "curiofy-sandbox",
          type: "error",
          message: "Simulation rendered blank content without interactive canvas or controls."
        }, "*");
      } catch (_) {}
      return;
    }
    window.__curiofyReadySent = true;
    try { window.parent.postMessage({ source: "curiofy-sandbox", type: "ready" }, "*"); } catch (_) {}
  }
  if (document.readyState === "complete") {
    requestAnimationFrame(finalizeReady);
  } else {
    window.addEventListener("load", function () { requestAnimationFrame(finalizeReady); });
  }
})();
</script>"""

GENERIC_SIM_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["html"],
    "additionalProperties": False,
    "properties": {
        "html": {"type": "string", "minLength": 40},
    },
}


def harden_sandbox_html(raw_html: str) -> str:
    """Sanitize external references and enforce strict CSP, error/ready bridge, and disclaimer."""
    html = raw_html.strip()

    # Defense in depth: remove external script/link tags and any model-written CSP meta tags.
    html = re.sub(
        r"<script\b[^>]*\bsrc\s*=\s*['\"][^'\"]+['\"][^>]*>.*?</script>",
        "",
        html,
        flags=re.IGNORECASE | re.DOTALL,
    )
    html = re.sub(
        r"<link\b[^>]*\bhref\s*=\s*['\"][^'\"]+['\"][^>]*/?>",
        "",
        html,
        flags=re.IGNORECASE,
    )
    html = re.sub(
        r"<meta\b[^>]*http-equiv\s*=\s*['\"]Content-Security-Policy['\"][^>]*/?>",
        "",
        html,
        flags=re.IGNORECASE,
    )
    html = re.sub(r"@import\s+url\([^)]+\)\s*;?", "", html, flags=re.IGNORECASE)

    if "<html" not in html.lower():
        html = f"<!doctype html><html><head><meta charset='utf-8'></head><body>{html}</body></html>"

    head_injection = f"\n  {STRICT_CSP_META}\n  {ERROR_BRIDGE_SCRIPT}\n"
    if re.search(r"<head\b[^>]*>", html, flags=re.IGNORECASE):
        html = re.sub(
            r"(<head\b[^>]*>)",
            lambda m: m.group(1) + head_injection,
            html,
            count=1,
            flags=re.IGNORECASE,
        )
    else:
        html = re.sub(
            r"(<html\b[^>]*>)",
            lambda m: m.group(1) + f"<head>{head_injection}</head>",
            html,
            count=1,
            flags=re.IGNORECASE,
        )

    # Append post-paint ready fallback before the FINAL </body> so any "</body>" string in JS is untouched.
    last_body_close = html.lower().rfind("</body>")
    if last_body_close != -1:
        html = (
            html[:last_body_close]
            + "\n  "
            + READY_FALLBACK_SCRIPT
            + "\n"
            + html[last_body_close:]
        )
    else:
        html = html + "\n" + READY_FALLBACK_SCRIPT

    return html


def generate_generic_sim_with_gemini(
    req: GenericSimRequest,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> GenericSimResponse:
    """Generate or repair a self-contained HTML simulation using GEMINI_MODEL_CODEGEN."""
    client = transport or GoogleGenAITransport(settings.gemini_api_key)

    topic_block = (
        json.dumps(req.envelope.model_dump(), indent=2)
        if req.envelope
        else json.dumps({"question": req.question or "Interactive science simulation"})
    )

    parts: list[str] = [
        f"Build ONE self-contained interactive HTML5 science lab in language '{req.language}'.\n",
        f"Topic / Envelope:\n{topic_block}\n",
    ]
    if req.question:
        parts.append(f"Student request / question:\n{req.question}\n")
    if req.previous_code:
        parts.append(
            f"Previous HTML code to modify or repair:\n```html\n{req.previous_code[:24000]}\n```\n"
        )
    if req.error_message:
        parts.append(
            f"The previous simulation failed in the sandbox with error:\n{req.error_message}\n"
            "Fix the bug completely so it renders immediately without throwing and posts 'ready'.\n"
        )

    parts.append(
        "Quality & reliability requirements:\n"
        "1. ONE compact, self-contained HTML5 file (aim for ~220-340 lines so it generates fast) with inline <style>, "
        "static <body> markup, HiDPI <canvas>, and a plain vanilla inline <script> (NO type='module', NO type='text/babel', "
        "NO external CDNs, Tailwind, React, FontAwesome, web fonts, or network URLs — use pure CSS and system-ui / ui-monospace).\n"
        "2. Visual match: if a diagram image is attached, faithfully match its objects, labels (e.g. F₁, 2F₁, O, F₂, 2F₂, "
        "candle/bulb vs arrow, forces, organisms), and starting configuration.\n"
        "3. Guaranteed visible sizing: set explicit CSS height on the canvas container (e.g. height: 340px; width: 100%;) "
        "and clamp canvas backing dimensions to Math.max(320, rect.width) x Math.max(280, rect.height) so the canvas is NEVER 0x0. "
        "Keep body scrollable (overflow-y: auto; never clip controls).\n"
        "4. Direct canvas drag interaction: make the primary physical object(s) DRAGGABLE directly on the canvas "
        "with mouse + touch events, a visible '⇄ Drag' pill, and two-way sync with the sliders.\n"
        "5. Dark science-lab UI (#090d16 / #0f172a / #1e293b with crisp #38bdf8 / #22c55e / #f43f5e / #c084fc accents): "
        "include Live Telemetry cards, 4–5 Quick Preset buttons + Reset, <input type='range'> sliders, "
        "and a dynamic 'What's Happening' explanation bar that updates live as parameters change.\n"
        "6. Visibly display 'Governing Equations' and 'Assumptions' inside the dark UI (do NOT add any yellow warning banner).\n"
        "7. After drawing the first frame, call:\n"
        '   window.parent.postMessage({ source: "curiofy-sandbox", type: "ready" }, "*");\n'
        "Return strict JSON: {\"html\": \"<!doctype html>...\"}."
    )

    contents: list[Any] = ["\n".join(parts)]
    if req.image_base64:
        img_bytes = decode_base64_payload(req.image_base64, "image")
        contents.append(make_media_part(img_bytes, req.image_mime_type))
    if req.audio_base64:
        audio_bytes = decode_base64_payload(req.audio_base64, "audio")
        contents.append(make_media_part(audio_bytes, req.audio_mime_type))

    sys_inst = (
        "You build bug-free, compact, studio-grade, self-contained HTML5 + Canvas interactive science laboratories "
        "using pure inline CSS and plain vanilla inline JavaScript (no React, Tailwind, Babel, ES modules, "
        "or CDNs) with direct canvas drag-and-drop, explicit non-zero canvas height, live telemetry, and presets. "
        "Output ONLY valid JSON matching the schema."
    )

    def _run_codegen(model_id: str) -> dict[str, Any]:
        return generate_validated_json(
            transport=client,
            model=model_id,
            contents=contents,
            json_schema=GENERIC_SIM_SCHEMA,
            system_instruction=sys_inst,
            temperature=0.2,
            max_output_tokens=10240,
        )

    try:
        data = _run_codegen(settings.gemini_model_codegen)
    except Exception as exc:
        err_text = str(exc).upper()
        is_transient = any(
            tok in err_text
            for tok in ("504", "DEADLINE_EXCEEDED", "503", "UNAVAILABLE", "TIMED OUT", "TIMEOUT")
        )
        if is_transient and settings.gemini_model_runtime != settings.gemini_model_codegen:
            logger.warning(
                "generic_sim codegen model %s hit transient error (%s); falling back to %s",
                settings.gemini_model_codegen,
                exc,
                settings.gemini_model_runtime,
            )
            data = _run_codegen(settings.gemini_model_runtime)
        else:
            raise

    raw_html = data["html"]
    hardened = harden_sandbox_html(raw_html)
    logger.info(
        "generic_sim generated html_len=%d has_canvas=%s has_script=%s retry=%s",
        len(hardened),
        "<canvas" in hardened.lower(),
        "<script" in raw_html.lower(),
        bool(req.error_message),
    )
    return GenericSimResponse(html=hardened)
