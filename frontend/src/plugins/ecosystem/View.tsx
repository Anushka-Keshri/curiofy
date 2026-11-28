import { useEffect, useState } from "react";
import type { EcosystemFrameState, EcosystemSpec } from "@shared/types/stretch";
import type { PluginViewProps } from "../types";
import { applyEcosystemPatch } from "./solver";

const W = 400;
const H = 225;
const PAD = { top: 20, right: 16, bottom: 30, left: 42 };

const PRESETS: Array<{ label: string; patch: Partial<EcosystemSpec> }> = [
  { label: "Balanced Cycle", patch: { prey_initial: 30, predator_initial: 10, alpha: 0.8, beta: 0.04, gamma: 0.5, delta: 0.5 } },
  { label: "Predator Surge", patch: { prey_initial: 28, predator_initial: 24, alpha: 0.8, beta: 0.05, gamma: 0.45, delta: 0.55 } },
  { label: "Boom & Bust", patch: { prey_initial: 55, predator_initial: 6, alpha: 1.2, beta: 0.045, gamma: 0.65, delta: 0.5 } },
];

export function EcosystemView({
  spec,
  result,
  onSpecChange,
}: PluginViewProps<EcosystemSpec, EcosystemFrameState>) {
  const frames = result.frames;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const hasError = result.issues.some((i) => i.severity === "error");
  const hasWarn = result.issues.some((i) => i.severity === "warning");

  useEffect(() => {
    setIdx(0);
  }, [spec]);

  useEffect(() => {
    if (!playing || hasError || frames.length <= 1) return;
    const id = setInterval(() => setIdx((c) => (c + 1) % frames.length), 35);
    return () => clearInterval(id);
  }, [playing, hasError, frames.length]);

  const cur = frames[Math.min(idx, frames.length - 1)] ?? frames[0];
  const tMax = Math.max(1, frames[frames.length - 1]?.t ?? 1);
  const maxPrey = Math.max(10, ...frames.map((f) => f.state.prey)) * 1.12;
  const maxPred = Math.max(10, ...frames.map((f) => f.state.predator)) * 1.12;
  const yMax = Math.max(maxPrey, maxPred);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const mapX = (t: number) => PAD.left + (t / tMax) * plotW;
  const mapY = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  // Phase-space mapping (Prey on X, Predator on Y)
  const phaseX = (prey: number) => PAD.left + (prey / maxPrey) * plotW;
  const phaseY = (pred: number) => PAD.top + plotH - (pred / maxPred) * plotH;

  const preyLine = frames.map((f) => `${mapX(f.t).toFixed(1)},${mapY(f.state.prey).toFixed(1)}`).join(" ");
  const predLine = frames.map((f) => `${mapX(f.t).toFixed(1)},${mapY(f.state.predator).toFixed(1)}`).join(" ");
  const orbitLine = frames
    .map((f) => `${phaseX(f.state.prey).toFixed(1)},${phaseY(f.state.predator).toFixed(1)}`)
    .join(" ");

  const eqPrey = Number(result.metrics.equilibriumPrey ?? 0);
  const eqPred = Number(result.metrics.equilibriumPredator ?? 0);

  const setField = (name: keyof EcosystemSpec, raw: string) => {
    if (!onSpecChange) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onSpecChange(applyEcosystemPatch(spec, [{ op: "set_param", name, value: val }]));
  };

  return (
    <div className="lab-shell">
      {/* Live Telemetry HUD */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Live Prey (R)</span>
          <span className="lab-metric-val lab-metric-val--emerald">
            {(cur?.state.prey ?? 0).toFixed(1)}
          </span>
          <span className="lab-metric-sub">Equilibrium R* = {eqPrey}</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Live Predators (F)</span>
          <span className="lab-metric-val lab-metric-val--rose">
            {(cur?.state.predator ?? 0).toFixed(1)}
          </span>
          <span className="lab-metric-sub">Equilibrium F* = {eqPred}</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Sim Time</span>
          <span className="lab-metric-val">{(cur?.t ?? 0).toFixed(1)} s</span>
          <span className="lab-metric-sub">dR/dt = αR − βRF</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Ecosystem State</span>
          <span
            className={`lab-metric-val ${
              hasError
                ? "lab-metric-val--rose"
                : hasWarn
                  ? "lab-metric-val--amber"
                  : "lab-metric-val--emerald"
            }`}
          >
            {hasError ? "INVALID" : hasWarn ? "AT RISK" : "CYCLIC"}
          </span>
          <span className="lab-metric-sub">
            {hasWarn ? "Near-extinction dip" : "Stable predator-prey orbit"}
          </span>
        </div>
      </div>

      {/* Dual Dark Visualizations: Population Time-Series + Phase Orbit */}
      <div className="lab-charts-grid">
        <div className="lab-chart-card">
          <div className="lab-chart-head">
            <strong>Population vs. Time</strong>
            <div className="lab-chart-legend">
              <span style={{ color: "#34d399" }}>● Prey</span>
              <span style={{ color: "#fb7185" }}>● Predators</span>
            </div>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="lab-chart-svg" aria-label="Lotka-Volterra population graph">
            {[0, 0.5, 1].map((frac) => {
              const gy = PAD.top + plotH - frac * plotH;
              return (
                <g key={frac}>
                  <line x1={PAD.left} y1={gy} x2={W - PAD.right} y2={gy} stroke="#1e293b" />
                  <text x={PAD.left - 5} y={gy + 3} textAnchor="end" fontSize={9.5} fill="#94a3b8">
                    {(frac * yMax).toFixed(0)}
                  </text>
                </g>
              );
            })}
            <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} stroke="#475569" />
            <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#475569" />
            {!hasError && cur && (
              <>
                <polyline fill="none" stroke="#34d399" strokeWidth={2.5} points={preyLine} />
                <polyline fill="none" stroke="#fb7185" strokeWidth={2.5} points={predLine} />
                <line
                  x1={mapX(cur.t)}
                  y1={PAD.top}
                  x2={mapX(cur.t)}
                  y2={H - PAD.bottom}
                  stroke="#38bdf8"
                  strokeWidth={1.4}
                  strokeDasharray="3 2"
                />
                <circle cx={mapX(cur.t)} cy={mapY(cur.state.prey)} r={4.5} fill="#34d399" />
                <circle cx={mapX(cur.t)} cy={mapY(cur.state.predator)} r={4.5} fill="#fb7185" />
              </>
            )}
            <text x={PAD.left + plotW / 2} y={H - 6} textAnchor="middle" fontSize={9.5} fill="#94a3b8">
              time (generations)
            </text>
          </svg>
        </div>

        <div className="lab-chart-card">
          <div className="lab-chart-head">
            <strong>Phase-Space Orbit (Prey vs. Predators)</strong>
            <div className="lab-chart-legend">
              <span style={{ color: "#38bdf8" }}>● Orbit</span>
              <span style={{ color: "#fbbf24" }}>+ Eq*</span>
            </div>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="lab-chart-svg" aria-label="Lotka-Volterra phase portrait">
            <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} stroke="#475569" />
            <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#475569" />
            {!hasError && cur && (
              <>
                <polyline fill="none" stroke="rgba(56, 189, 248, 0.7)" strokeWidth={2.2} points={orbitLine} />
                {/* Equilibrium point */}
                <circle cx={phaseX(eqPrey)} cy={phaseY(eqPred)} r={5} fill="none" stroke="#fbbf24" strokeWidth={2} />
                {/* Live state marker */}
                <circle cx={phaseX(cur.state.prey)} cy={phaseY(cur.state.predator)} r={9} fill="rgba(56, 189, 248, 0.25)" />
                <circle cx={phaseX(cur.state.prey)} cy={phaseY(cur.state.predator)} r={5} fill="#38bdf8" stroke="#090d16" strokeWidth={1.5} />
              </>
            )}
            <text x={PAD.left + plotW / 2} y={H - 6} textAnchor="middle" fontSize={9.5} fill="#94a3b8">
              Prey Population (R) →
            </text>
          </svg>
        </div>
      </div>

      {/* Playback & Presets */}
      <div className="lab-toolbar">
        <div className="lab-presets">
          <button type="button" className="lab-btn lab-btn--primary" onClick={() => setPlaying((p) => !p)}>
            {playing ? "⏸ Pause" : "▶ Play"}
          </button>
          <button type="button" className="lab-btn" onClick={() => setIdx(0)}>
            ↺ Restart
          </button>
        </div>
        {onSpecChange && (
          <div className="lab-presets">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="lab-preset-btn"
                onClick={() => onSpecChange({ ...spec, ...p.patch })}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Insight Banner */}
      <div
        role="status"
        className={`lab-insight ${
          hasError ? "lab-insight--error" : hasWarn ? "lab-insight--warn" : ""
        }`}
      >
        {hasError ? (
          result.issues.map((i, k) => (
            <div key={k}>
              <strong>{i.code}</strong> ({i.targetId})
            </div>
          ))
        ) : (
          <>
            <strong>Lotka–Volterra Dynamics:</strong> Prey peaks lead predator peaks by roughly a quarter cycle.
            The closed loop on the right shows populations orbiting equilibrium ({eqPrey}, {eqPred}).
            {hasWarn ? " Warning: EXTINCTION_RISK — population dips critically low." : ""}
          </>
        )}
      </div>

      {/* Sliders */}
      {onSpecChange && (
        <div className="lab-controls">
          {(
            [
              ["prey_initial", "Initial Prey", spec.prey_initial, 2, 100, 1],
              ["predator_initial", "Initial Predators", spec.predator_initial, 1, 60, 1],
              ["alpha", "Prey Growth α", spec.alpha, 0.1, 2.0, 0.05],
              ["beta", "Predation β", spec.beta, 0.01, 0.15, 0.005],
              ["gamma", "Predator Death γ", spec.gamma, 0.1, 2.0, 0.05],
              ["delta", "Efficiency δ", spec.delta, 0.1, 1.5, 0.05],
            ] as Array<[keyof EcosystemSpec, string, number, number, number, number]>
          ).map(([field, label, val, min, max, step]) => (
            <label key={field} className="lab-control-card">
              <div className="lab-control-head">
                <strong>{label}</strong>
                <span className="lab-value-pill">{val}</span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={val}
                onChange={(e) => setField(field, e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
