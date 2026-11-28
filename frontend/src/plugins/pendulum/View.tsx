import { useEffect, useRef, useState } from "react";
import type {
  PendulumFrameState,
  PendulumPatchField,
  PendulumSpec,
} from "@shared/types/pendulum";
import type { PluginViewProps } from "../types";
import { TimeChart } from "./charts";
import { applyPendulumPatch } from "./patch";
import "./pendulum.css";

const PRESETS: Array<{ label: string; patch: Partial<PendulumSpec> }> = [
  { label: "Earth 1 m", patch: { length: 1, gravity: 9.81, damping: 0, initial_angle_deg: 25, driving_amplitude: 0 } },
  { label: "Moon (g=1.62)", patch: { length: 1, gravity: 1.62, damping: 0, initial_angle_deg: 30, driving_amplitude: 0 } },
  { label: "Large Angle 120°", patch: { length: 1.2, gravity: 9.81, damping: 0, initial_angle_deg: 120, driving_amplitude: 0 } },
  { label: "Damped Decay", patch: { length: 1, gravity: 9.81, damping: 0.45, initial_angle_deg: 65, driving_amplitude: 0 } },
];

/**
 * Studio dark-lab RK4 Pendulum View with direct bob drag-to-release,
 * protractor arc, velocity vector, presets, and synced oscilloscope charts.
 */
export function PendulumView({
  spec,
  result,
  uncertain = [],
  onSpecChange,
}: PluginViewProps<PendulumSpec, PendulumFrameState>) {
  const frames = result.frames;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [frameIdx, setFrameIdx] = useState(0);

  const uncertainSet = new Set(uncertain);
  const hasError = result.issues.some((i) => i.severity === "error");
  const hasWarning = result.issues.some((i) => i.severity === "warning");
  const duration = Math.max(0.1, frames[frames.length - 1]?.t ?? 1);

  useEffect(() => {
    setFrameIdx(0);
  }, [spec]);

  useEffect(() => {
    if (!playing || dragging || hasError || frames.length <= 1) return;
    let rafId = 0;
    const startWall = performance.now();
    const startSimT = frames[frameIdx]?.t ?? 0;

    const tick = (now: number) => {
      const elapsedS = (now - startWall) / 1000;
      const targetT = (startSimT + elapsedS) % duration;
      const nextIdx = Math.min(
        frames.length - 1,
        Math.floor((targetT / duration) * (frames.length - 1)),
      );
      setFrameIdx(nextIdx);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, dragging, hasError, frames, duration]);

  const current = frames[Math.min(frameIdx, frames.length - 1)] ?? frames[0];
  const st = current?.state;

  const rodPx = Math.min(148, Math.max(58, 66 + Math.sqrt(Math.max(0.05, spec.length)) * 52));
  const pivotX = 220;
  const pivotY = 34;
  const angleRad = st?.angleRad ?? 0;
  const bobX = pivotX + rodPx * Math.sin(angleRad);
  const bobY = pivotY + rodPx * Math.cos(angleRad);
  const bobRadius = Math.min(20, Math.max(11, 10 + Math.cbrt(Math.max(0.1, spec.mass)) * 4));

  // Tangent velocity vector arrow
  const velScale = 18;
  const vx = (st?.omega ?? 0) * velScale * Math.cos(angleRad);
  const vy = -(st?.omega ?? 0) * velScale * Math.sin(angleRad);

  const updateParam = (name: PendulumPatchField, raw: string | number) => {
    if (!onSpecChange) return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    onSpecChange(applyPendulumPatch(spec, [{ op: "set_param", name, value }]));
  };

  const handlePointerAngle = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSpecChange || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * 440;
    const sy = ((e.clientY - rect.top) / rect.height) * 235;
    const deg = Math.round(
      Math.max(-165, Math.min(165, (Math.atan2(sx - pivotX, sy - pivotY) * 180) / Math.PI)),
    );
    updateParam("initial_angle_deg", deg);
  };

  return (
    <div className="lab-shell">
      {/* Live Telemetry Cards */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Period (T)</span>
          <span className="lab-metric-val">{String(result.metrics.measuredPeriodS ?? "—")} s</span>
          <span className="lab-metric-sub">
            2π√(L/g) = {String(result.metrics.theoreticalSmallAnglePeriodS ?? "—")} s
          </span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Angle (θ)</span>
          <span className="lab-metric-val lab-metric-val--emerald">
            {(st?.angleDeg ?? 0).toFixed(1)}°
          </span>
          <span className="lab-metric-sub">Initial θ₀ = {spec.initial_angle_deg}°</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Angular Vel (ω)</span>
          <span className="lab-metric-val lab-metric-val--amber">
            {(st?.omega ?? 0).toFixed(2)} rad/s
          </span>
          <span className="lab-metric-sub">t = {(current?.t ?? 0).toFixed(2)} s</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Total Energy (E)</span>
          <span className="lab-metric-val lab-metric-val--violet">
            {(st?.totalEnergyJ ?? 0).toFixed(2)} J
          </span>
          <span className="lab-metric-sub">
            RK4 drift: {String(result.metrics.maxEnergyDriftPct ?? 0)}%
          </span>
        </div>
      </div>

      {/* Interactive Dark Pendulum Chamber */}
      <div className={`lab-stage ${hasError ? "lab-stage--error" : ""}`}>
        {onSpecChange && (
          <div className="lab-stage-hint">
            ⇄ <strong>Drag the bob</strong> to set release angle θ₀
          </div>
        )}
        <svg
          ref={svgRef}
          viewBox="0 0 440 235"
          className="pend-svg"
          aria-label="Animated pendulum"
          onPointerMove={(e) => {
            if (dragging) handlePointerAngle(e);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <radialGradient id="bobGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#7dd3fc" />
              <stop offset="55%" stopColor="#0ea5e9" />
              <stop offset="100%" stopColor="#0369a1" />
            </radialGradient>
          </defs>

          {/* Mounting beam */}
          <line x1={120} y1={pivotY} x2={320} y2={pivotY} stroke="#475569" strokeWidth={5} strokeLinecap="round" />

          {/* Protractor reference arc */}
          <path
            d={`M ${pivotX - rodPx} ${pivotY} A ${rodPx} ${rodPx} 0 0 0 ${pivotX + rodPx} ${pivotY}`}
            fill="none"
            stroke="rgba(56, 189, 248, 0.16)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />

          {/* Vertical equilibrium axis */}
          <line
            x1={pivotX}
            y1={pivotY}
            x2={pivotX}
            y2={pivotY + rodPx + 18}
            stroke="#334155"
            strokeDasharray="4 4"
          />

          {/* Rod */}
          <line x1={pivotX} y1={pivotY} x2={bobX} y2={bobY} stroke="#cbd5e1" strokeWidth={2.6} />
          <circle cx={pivotX} cy={pivotY} r={5} fill="#38bdf8" stroke="#0f172a" strokeWidth={2} />

          {/* Live velocity vector */}
          {Math.hypot(vx, vy) > 4 && (
            <line
              x1={bobX}
              y1={bobY}
              x2={bobX + vx}
              y2={bobY + vy}
              stroke="#34d399"
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          )}

          {/* Bob glow & draggable sphere */}
          <g
            className="pend-bob-handle"
            onPointerDown={(e) => {
              if (!onSpecChange) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              handlePointerAngle(e as unknown as React.PointerEvent<SVGSVGElement>);
            }}
          >
            <circle cx={bobX} cy={bobY} r={bobRadius + 10} fill="rgba(56, 189, 248, 0.18)" />
            <circle
              cx={bobX}
              cy={bobY}
              r={bobRadius}
              fill={hasError ? "#ef4444" : "url(#bobGrad)"}
              stroke="#e0f2fe"
              strokeWidth={1.8}
            />
          </g>
        </svg>
      </div>

      {/* Playback & Quick Presets Toolbar */}
      <div className="lab-toolbar">
        <div className="lab-presets">
          <button
            type="button"
            className="lab-btn lab-btn--primary"
            disabled={hasError}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? "⏸ Pause" : "▶ Play"}
          </button>
          <button
            type="button"
            className="lab-btn"
            disabled={hasError}
            onClick={() => setFrameIdx(0)}
          >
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

      {/* Physics Insight / Solver Warnings */}
      <div
        role="status"
        className={`lab-insight ${
          hasError ? "lab-insight--error" : hasWarning ? "lab-insight--warn" : ""
        }`}
      >
        {result.issues.length === 0 ? (
          <>
            <strong>Nonlinear RK4 Dynamics:</strong>{" "}
            {Math.abs(spec.initial_angle_deg) > 40
              ? `At θ₀ = ${spec.initial_angle_deg}°, the small-angle approximation breaks down — the true period (${String(result.metrics.measuredPeriodS)} s) is visibly longer than 2π√(L/g) (${String(result.metrics.theoreticalSmallAnglePeriodS)} s).`
              : spec.damping > 0
                ? `Damping b = ${spec.damping} continuously drains mechanical energy, causing amplitude to decay exponentially.`
                : `Undamped harmonic swing: kinetic energy K and potential energy U trade continuously while total energy E stays conserved.`}
          </>
        ) : (
          result.issues.map((issue, idx) => (
            <div key={`${issue.code}-${idx}`}>
              <strong>{issue.code}</strong>
              {issue.targetId ? ` (${issue.targetId})` : ""}:{" "}
              {String(issue.params?.requirement ?? JSON.stringify(issue.params ?? {}))}
            </div>
          ))
        )}
      </div>

      {/* Synced Oscilloscope Charts */}
      {!hasError && (
        <div className="lab-charts-grid">
          <TimeChart
            title="Angle vs. Time"
            unit="deg"
            frames={frames}
            activeIndex={frameIdx}
            series={[{ label: "θ (deg)", color: "#38bdf8", value: (s) => s.angleDeg }]}
          />
          <TimeChart
            title="Energy vs. Time"
            unit="J"
            frames={frames}
            activeIndex={frameIdx}
            series={[
              { label: "Total E", color: "#c084fc", value: (s) => s.totalEnergyJ },
              { label: "Kinetic K", color: "#34d399", value: (s) => s.kineticJ },
              { label: "Potential U", color: "#fbbf24", dashed: true, value: (s) => s.potentialJ },
            ]}
          />
        </div>
      )}

      {/* Interactive Physics Sliders */}
      {onSpecChange && (
        <div className="lab-controls">
          {(
            [
              ["length", "Length L (m)", spec.length, 0.1, 5, 0.1],
              ["mass", "Mass m (kg)", spec.mass, 0.1, 10, 0.1],
              ["gravity", "Gravity g (m/s²)", spec.gravity, 1, 25, 0.1],
              ["damping", "Damping b", spec.damping, 0, 2, 0.05],
              ["initial_angle_deg", "Initial θ₀ (deg)", spec.initial_angle_deg, -170, 170, 1],
              ["driving_amplitude", "Drive A (rad/s²)", spec.driving_amplitude ?? 0, 0, 5, 0.1],
            ] as Array<[PendulumPatchField, string, number, number, number, number]>
          ).map(([field, label, val, min, max, step]) => (
            <label
              key={field}
              className={`lab-control-card ${
                uncertainSet.has(field) ? "lab-control-card--uncertain" : ""
              }`}
            >
              <div className="lab-control-head">
                <strong>{label}</strong>
                <input
                  type="number"
                  step={step}
                  value={val}
                  className="lab-num-input"
                  onChange={(e) => updateParam(field, e.target.value)}
                />
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={Math.min(max, Math.max(min, val))}
                onChange={(e) => updateParam(field, e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
