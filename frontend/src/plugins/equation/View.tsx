import { useRef, useState } from "react";
import type { EquationSimState, EquationSpec } from "@shared/types/equation";
import type { PluginViewProps } from "../types";
import { applyEquationPatch } from "./patch";
import "./equation.css";

const W = 640;
const H = 300;
const PAD = { top: 26, right: 24, bottom: 44, left: 60 };

function fmt(n: number): string {
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

/**
 * Dark oscilloscope Equation View with interactive hover/drag crosshair probe,
 * glowing curve + area gradient, live telemetry HUD, and editable formula bar.
 */
export function EquationView({
  spec,
  result,
  uncertain = [],
  onSpecChange,
}: PluginViewProps<EquationSpec, EquationSimState>) {
  const [formulaDraft, setFormulaDraft] = useState(spec.formula);
  const [probeIdx, setProbeIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const state = result.frames[0]?.state;
  const points = state?.points ?? [];
  const uncertainSet = new Set(uncertain);
  const hasError = result.issues.some((i) => i.severity === "error");
  const hasWarning = result.issues.some((i) => i.severity === "warning");

  if (
    formulaDraft !== spec.formula &&
    !document.activeElement?.classList.contains("eq-formula-input")
  ) {
    setFormulaDraft(spec.formula);
  }

  const [xMin, xMax] = spec.xRange;
  const yMin = state?.yMin ?? 0;
  const yMax = state?.yMax ?? 1;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const mapX = (x: number) =>
    PAD.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * plotW;
  const mapY = (y: number) =>
    PAD.top + plotH - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const polyline = points
    .map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 1
      ? `M ${mapX(points[0].x).toFixed(1)} ${(PAD.top + plotH).toFixed(1)} ` +
        points.map((p) => `L ${mapX(p.x).toFixed(1)} ${mapY(p.y).toFixed(1)}`).join(" ") +
        ` L ${mapX(points[points.length - 1].x).toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`
      : "";

  const activePoint =
    probeIdx !== null && points[probeIdx]
      ? points[probeIdx]
      : state && state.sampleY !== null
        ? { x: state.sampleX, y: state.sampleY }
        : null;

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const handleParam = (name: string, value: number) => {
    if (!onSpecChange || !Number.isFinite(value)) return;
    onSpecChange(applyEquationPatch(spec, [{ op: "set_param", name, value }]));
  };

  const handleApplyFormula = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSpecChange || !formulaDraft.trim()) return;
    onSpecChange(
      applyEquationPatch(spec, [{ op: "change_formula", formula: formulaDraft.trim() }]),
    );
  };

  const handleProbeMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || points.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (sx - PAD.left) / plotW));
    setProbeIdx(Math.round(frac * (points.length - 1)));
  };

  return (
    <div className="lab-shell">
      {/* Live Formula Telemetry */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Formula</span>
          <span className="lab-metric-val lab-metric-val--violet" style={{ fontSize: 13 }}>
            {spec.outputVar} = {spec.formula}
          </span>
          <span className="lab-metric-sub">mathjs deterministic eval</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Probe {spec.xVar}</span>
          <span className="lab-metric-val">
            {activePoint ? fmt(activePoint.x) : "—"} {spec.xUnit ?? ""}
          </span>
          <span className="lab-metric-sub">
            Domain [{fmt(xMin)}, {fmt(xMax)}]
          </span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Output {spec.outputVar}</span>
          <span className="lab-metric-val lab-metric-val--emerald">
            {activePoint ? fmt(activePoint.y) : "—"} {spec.outputUnit ?? ""}
          </span>
          <span className="lab-metric-sub">
            {probeIdx !== null ? "Live cursor probe" : "Midpoint sample"}
          </span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Output Range</span>
          <span className="lab-metric-val lab-metric-val--amber">
            {fmt(yMin)} → {fmt(yMax)}
          </span>
          <span className="lab-metric-sub">{points.length} plotted samples</span>
        </div>
      </div>

      {/* Interactive Dark Graph */}
      <div className={`lab-stage ${hasError ? "lab-stage--error" : ""}`}>
        <div className="lab-stage-hint">
          Move cursor across curve to <strong>probe ({spec.xVar}, {spec.outputVar})</strong>
        </div>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="eq-svg"
          aria-label="Equation graph"
          onPointerMove={handleProbeMove}
          onPointerLeave={() => setProbeIdx(null)}
        >
          <defs>
            <linearGradient id="eqAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {ticks.map((t) => {
            const gx = PAD.left + t * plotW;
            const gy = PAD.top + plotH - t * plotH;
            const xv = xMin + t * (xMax - xMin);
            const yv = yMin + t * (yMax - yMin);
            return (
              <g key={t}>
                <line x1={gx} y1={PAD.top} x2={gx} y2={H - PAD.bottom} stroke="#1e293b" />
                <line x1={PAD.left} y1={gy} x2={W - PAD.right} y2={gy} stroke="#1e293b" />
                <text x={gx} y={H - PAD.bottom + 16} textAnchor="middle" fontSize={10.5} fill="#94a3b8">
                  {fmt(xv)}
                </text>
                <text x={PAD.left - 8} y={gy + 4} textAnchor="end" fontSize={10.5} fill="#94a3b8">
                  {fmt(yv)}
                </text>
              </g>
            );
          })}

          <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#475569" strokeWidth={1.6} />
          <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} stroke="#475569" strokeWidth={1.6} />

          <text x={PAD.left + plotW / 2} y={H - 8} textAnchor="middle" fontSize={12} fontWeight={700} fill="#cbd5e1">
            {spec.xVar}
            {spec.xUnit ? ` (${spec.xUnit})` : ""}
          </text>
          <text
            x={16}
            y={PAD.top + plotH / 2}
            textAnchor="middle"
            fontSize={12}
            fontWeight={700}
            fill="#cbd5e1"
            transform={`rotate(-90 16 ${PAD.top + plotH / 2})`}
          >
            {spec.outputVar}
            {spec.outputUnit ? ` (${spec.outputUnit})` : ""}
          </text>

          {areaPath && <path d={areaPath} fill="url(#eqAreaGrad)" />}

          {polyline && (
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polyline}
            />
          )}

          {activePoint && (
            <g>
              <line
                x1={mapX(activePoint.x)}
                y1={PAD.top}
                x2={mapX(activePoint.x)}
                y2={H - PAD.bottom}
                stroke="rgba(52, 211, 153, 0.45)"
                strokeDasharray="4 3"
              />
              <line
                x1={PAD.left}
                y1={mapY(activePoint.y)}
                x2={W - PAD.right}
                y2={mapY(activePoint.y)}
                stroke="rgba(52, 211, 153, 0.45)"
                strokeDasharray="4 3"
              />
              <circle cx={mapX(activePoint.x)} cy={mapY(activePoint.y)} r={10} fill="rgba(52, 211, 153, 0.22)" />
              <circle
                cx={mapX(activePoint.x)}
                cy={mapY(activePoint.y)}
                r={5.5}
                fill="#34d399"
                stroke="#090d16"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
      </div>

      {/* Status / Solver Issues */}
      <div
        role="status"
        className={`lab-insight ${
          hasError ? "lab-insight--error" : hasWarning ? "lab-insight--warn" : ""
        }`}
      >
        {result.issues.length === 0 ? (
          <>
            <strong>Live Evaluation:</strong>{" "}
            {spec.outputVar}({spec.xVar}) = <code>{spec.formula}</code> — at{" "}
            {spec.xVar} = {activePoint ? fmt(activePoint.x) : "—"}
            {spec.xUnit ?? ""}, {spec.outputVar} ={" "}
            <strong>
              {activePoint ? fmt(activePoint.y) : "—"}
              {spec.outputUnit ?? ""}
            </strong>
            . Drag any parameter slider below or edit the formula directly to see the curve respond.
          </>
        ) : (
          result.issues.map((issue, idx) => (
            <div key={`${issue.code}-${idx}`}>
              <strong>{issue.code}:</strong>{" "}
              {String(issue.params?.message ?? JSON.stringify(issue.params ?? {}))}
            </div>
          ))
        )}
      </div>

      {/* Interactive Variable Sliders */}
      <div className="lab-controls">
        {spec.variables.map((v) => {
          const isPrimary = v.name === spec.sliderVar;
          const isUncertain = uncertainSet.has(v.name);
          const step = v.step ?? (v.max - v.min) / 100;
          return (
            <label
              key={v.name}
              className={`lab-control-card ${isPrimary ? "lab-control-card--primary" : ""} ${
                isUncertain ? "lab-control-card--uncertain" : ""
              }`}
            >
              <div className="lab-control-head">
                <span>
                  <strong>{v.label ? `${v.label} (${v.name})` : v.name}</strong>
                  {isPrimary && <span className="eq-tag">Primary</span>}
                </span>
                <span className="lab-value-pill">
                  {fmt(v.value)} {v.unit ?? ""}
                </span>
              </div>
              <input
                type="range"
                min={v.min}
                max={v.max}
                step={step}
                value={v.value}
                onChange={(e) => handleParam(v.name, Number(e.target.value))}
              />
            </label>
          );
        })}
      </div>

      {/* Editable Formula Bar */}
      {onSpecChange && (
        <form className="eq-formula-bar" onSubmit={handleApplyFormula}>
          <span className="eq-formula-lhs">{spec.outputVar} =</span>
          <input
            type="text"
            className="eq-formula-input"
            value={formulaDraft}
            onChange={(e) => setFormulaDraft(e.target.value)}
            aria-label="Formula expression"
          />
          <button type="submit" className="lab-btn lab-btn--primary">
            Update Formula
          </button>
        </form>
      )}
    </div>
  );
}
