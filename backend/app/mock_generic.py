"""Self-contained interactive mock HTML simulations for MOCK_GEMINI=true mode."""

from app.generic_sim import harden_sandbox_html
from app.models import GenericSimRequest

FOOD_WEB_HTML = """<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Forest Food Web Simulation</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 12px; background: #f8fafc; color: #0f172a; }
    .warn { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 6px 10px; border-radius: 8px; font-size: 12px; font-weight: 700; margin-bottom: 10px; }
    canvas { width: 100%; height: 210px; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; display: block; }
    .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 10px 0; }
    label { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 8px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
    .meta { font-size: 12px; color: #334155; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
    .meta p { margin: 4px 0; }
  </style>
</head>
<body>
  <canvas id="c" width="600" height="210"></canvas>
  <div class="controls">
    <label>Prey Growth (α): <strong id="av">0.80</strong><input id="a" type="range" min="0.2" max="1.6" step="0.05" value="0.8" /></label>
    <label>Predation Rate (β): <strong id="bv">0.04</strong><input id="b" type="range" min="0.01" max="0.10" step="0.005" value="0.04" /></label>
    <label>Predator Decay (γ): <strong id="gv">0.50</strong><input id="g" type="range" min="0.1" max="1.2" step="0.05" value="0.5" /></label>
  </div>
  <div class="meta">
    <p><strong>Governing Equations:</strong> dR/dt = αR − βRF &nbsp;|&nbsp; dF/dt = δβRF − γF (Lotka–Volterra)</p>
    <p><strong>Assumptions:</strong> Abundant grass, closed forest habitat, no migration or seasonality.</p>
  </div>
  <script>
    const canvas = document.getElementById("c");
    const ctx = canvas.getContext("2d");
    const aEl = document.getElementById("a");
    const bEl = document.getElementById("b");
    const gEl = document.getElementById("g");

    function simulate() {
      const alpha = parseFloat(aEl.value);
      const beta = parseFloat(bEl.value);
      const gamma = parseFloat(gEl.value);
      const delta = 0.5;
      document.getElementById("av").textContent = alpha.toFixed(2);
      document.getElementById("bv").textContent = beta.toFixed(3);
      document.getElementById("gv").textContent = gamma.toFixed(2);

      let R = 30, F = 10;
      const dt = 0.05, steps = 400;
      const rabbits = [R], foxes = [F];
      for (let i = 0; i < steps; i++) {
        const dR = (alpha * R - beta * R * F) * dt;
        const dF = (delta * beta * R * F - gamma * F) * dt;
        R = Math.max(0.1, Math.min(200, R + dR));
        F = Math.max(0.1, Math.min(200, F + dF));
        rabbits.push(R); foxes.push(F);
      }

      const maxPop = Math.max(40, ...rabbits, ...foxes);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#e2e8f0";
      ctx.strokeRect(36, 14, 548, 170);

      function drawCurve(arr, color) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        arr.forEach((v, i) => {
          const x = 36 + (i / steps) * 548;
          const y = 184 - (v / maxPop) * 165;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      drawCurve(rabbits, "#16a34a");
      drawCurve(foxes, "#dc2626");
      ctx.fillStyle = "#16a34a"; ctx.font = "12px system-ui"; ctx.fillText("● Rabbits (prey)", 46, 30);
      ctx.fillStyle = "#dc2626"; ctx.fillText("● Foxes (predators)", 170, 30);
    }

    [aEl, bEl, gEl].forEach(el => el.addEventListener("input", simulate));
    simulate();
    window.parent.postMessage({ source: "curiofy-sandbox", type: "ready" }, "*");
  </script>
</body>
</html>"""

RAY_DIAGRAM_HTML = """<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Converging Lens Ray Diagram</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 12px; background: #f8fafc; color: #0f172a; }
    .warn { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 6px 10px; border-radius: 8px; font-size: 12px; font-weight: 700; margin-bottom: 10px; }
    canvas { width: 100%; height: 220px; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; display: block; }
    .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 10px 0; }
    label { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 8px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
    .meta { font-size: 12px; color: #334155; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
    .meta p { margin: 4px 0; }
  </style>
</head>
<body>
  <canvas id="c" width="600" height="220"></canvas>
  <div class="controls">
    <label>Focal Length f (cm): <strong id="fv">10</strong><input id="f" type="range" min="4" max="20" step="0.5" value="10" /></label>
    <label>Object Distance d_o (cm): <strong id="dv">22</strong><input id="do" type="range" min="4" max="35" step="0.5" value="22" /></label>
    <label>Object Height h_o (cm): <strong id="hv">5</strong><input id="ho" type="range" min="2" max="8" step="0.5" value="5" /></label>
  </div>
  <div class="meta">
    <p id="readout"></p>
    <p><strong>Governing Equations:</strong> 1/f = 1/d_o + 1/d_i &nbsp;|&nbsp; M = -d_i / d_o = h_i / h_o</p>
    <p><strong>Assumptions:</strong> Ideal thin converging lens, paraxial rays, monochromatic light in air.</p>
  </div>
  <script>
    const canvas = document.getElementById("c");
    const ctx = canvas.getContext("2d");
    const fEl = document.getElementById("f");
    const dEl = document.getElementById("do");
    const hEl = document.getElementById("ho");

    function draw() {
      const f = parseFloat(fEl.value);
      const dObj = parseFloat(dEl.value);
      const hObj = parseFloat(hEl.value);
      document.getElementById("fv").textContent = f.toFixed(1);
      document.getElementById("dv").textContent = dObj.toFixed(1);
      document.getElementById("hv").textContent = hObj.toFixed(1);

      const cx = 300, cy = 110, scale = 7;
      ctx.clearRect(0, 0, 600, 220);

      // Principal axis & thin lens
      ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(10, cy); ctx.lineTo(590, cy); ctx.stroke();
      ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(cx, cy, 6, 86, 0, 0, Math.PI * 2); ctx.stroke();

      // Focal points
      ctx.fillStyle = "#dc2626";
      [cx - f * scale, cx + f * scale].forEach(fx => {
        ctx.beginPath(); ctx.arc(fx, cy, 4, 0, Math.PI * 2); ctx.fill();
      });

      // Object arrow
      const ox = cx - dObj * scale, oy = cy - hObj * scale;
      ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(ox, oy); ctx.stroke();

      const denom = (1 / f) - (1 / dObj);
      if (Math.abs(denom) < 1e-4) {
        document.getElementById("readout").innerHTML = "<strong>Image:</strong> Formed at infinity (d_o = f).";
      } else {
        const dImg = 1 / denom;
        const mag = -dImg / dObj;
        const hImg = mag * hObj;
        const ix = cx + dImg * scale, iy = cy - hImg * scale;

        // Principal rays: parallel->focus & center ray
        ctx.strokeStyle = "#ea580c"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(cx, oy); ctx.lineTo(ix, iy); ctx.stroke();
        ctx.strokeStyle = "#16a34a";
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ix, iy); ctx.stroke();

        // Image arrow
        ctx.strokeStyle = dImg > 0 ? "#7c3aed" : "#db2777"; ctx.lineWidth = 3;
        ctx.setLineDash(dImg < 0 ? [5, 4] : []);
        ctx.beginPath(); ctx.moveTo(ix, cy); ctx.lineTo(ix, iy); ctx.stroke();
        ctx.setLineDash([]);

        const kind = dImg > 0 ? "Real, inverted" : "Virtual, upright";
        document.getElementById("readout").innerHTML =
          "<strong>Image:</strong> " + kind + " · d_i = " + dImg.toFixed(1) + " cm · M = " + mag.toFixed(2) + "×";
      }
    }

    [fEl, dEl, hEl].forEach(el => el.addEventListener("input", draw));
    draw();
    window.parent.postMessage({ source: "curiofy-sandbox", type: "ready" }, "*");
  </script>
</body>
</html>"""

CRASH_TEST_HTML = """<!doctype html>
<html>
<head><meta charset="utf-8" /><title>Crash Test</title></head>
<body>
  <div>AI-generated simulation, not verified</div>
  <script>throw new Error("Simulated sandbox runtime error on first attempt");</script>
</body>
</html>"""


def build_mock_generic_html(req: GenericSimRequest) -> str:
    """Return a rich interactive mock HTML sim (or crash-then-fix test) for MOCK_GEMINI=true."""
    q = (req.question or "").lower()
    title = (req.envelope.title if req.envelope else "").lower()
    topic = str((req.envelope.spec or {}).get("topic", "") if req.envelope else "").lower()

    # Supports testing the auto-retry loop live in mock mode:
    # First attempt throws a runtime error; retry (carrying error_message) returns fixed HTML.
    if ("crash" in q or "broken" in q) and not req.error_message:
        return harden_sandbox_html(CRASH_TEST_HTML)

    if "ray" in topic or "ray" in title or "lens" in title or "lens" in q or "optic" in q:
        return harden_sandbox_html(RAY_DIAGRAM_HTML)

    return harden_sandbox_html(FOOD_WEB_HTML)

