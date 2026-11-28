import { useEffect, useState } from "react";
import type { WavesFrameState, WavesSpec } from "@shared/types/stretch";
import type { PluginViewProps } from "../types";
import { applyWavesPatch } from "./solver";

const W = 640;
const H = 260;
const MID = H / 2;

const PRESETS: Array<{ label: string; patch: Partial<WavesSpec> }> = [
  { label: "Constructive (0°)", patch: { amplitude: 1.2, second_amplitude: 1.2, phase_deg: 0, frequency: 1.2, wavelength: 4 } },
  { label: "Destructive (180°)", patch: { amplitude: 1.2, second_amplitude: 1.2, phase_deg: 180, frequency: 1.2, wavelength: 4 } },
  { label: "Quarter Shift (90°)", patch: { amplitude: 1.2, second_amplitude: 1.2, phase_deg: 90, frequency: 1.5, wavelength: 3.5 } },
  { label: "Single Wave", patch: { amplitude: 1.5, second_amplitude: 0, phase_deg: 0, frequency: 1.4, wavelength: 4 } },
];

export function WavesView({
  spec,
  result,
  onSpecChange,
}: PluginViewProps<WavesSpec, WavesFrameState>) {
  const frames = result.frames;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const hasError = result.issues.some((i) => i.severity === "error");

  useEffect(() => {
    if (!playing || hasError || frames.length <= 1) return;
    const id = setInterval(() => setIdx((c) => (c + 1) % frames.length), 32);
    return () => clearInterval(id);
  }, [playing, hasError, frames.length]);

  const samples = frames[Math.min(idx, frames.length - 1)]?.state.samples ?? [];
  const xMax = Math.max(1, samples[samples.length - 1]?.x ?? 1);
  const yScale = 90 / Math.max(1, spec.amplitude + (spec.second_amplitude ?? 0));
  const mapX = (x: number) => 28 + (x / xMax) * (W - 56);
  const mapY = (y: number) => MID - y * yScale;

  const line1 = samples.map((s) => `${mapX(s.x).toFixed(1)},${mapY(s.y1).toFixed(1)}`).join(" ");
  const line2 = samples.map((s) => `${mapX(s.x).toFixed(1)},${mapY(s.y2).toFixed(1)}`).join(" ");
  const lineSum = samples.map((s) => `${mapX(s.x).toFixed(1)},${mapY(s.yTotal).toFixed(1)}`).join(" ");

  const phaseNorm = ((spec.phase_deg % 360) + 360) % 360;
  const hasWave2 = (spec.second_amplitude ?? 0) > 0.01;
  const interferenceLabel = !hasWave2
    ? "Single Wave"
    : phaseNorm < 30 || phaseNorm > 330
      ? "Constructive"
      : Math.abs(phaseNorm - 180) <= 30
        ? "Destructive"
        : "Partial Shift";

  const setField = (name: keyof WavesSpec, raw: string) => {
    if (!onSpecChange) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onSpecChange(applyWavesPatch(spec, [{ op: "set_param", name, value: val }]));
  };

  return (
    <div className="lab-shell">
      {/* Live Wave Telemetry */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Wave Speed (v)</span>
          <span className="lab-metric-val">{String(result.metrics.waveSpeed ?? 0)} m/s</span>
          <span className="lab-metric-sub">v = f · λ</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Period (T)</span>
          <span className="lab-metric-val lab-metric-val--amber">
            {String(result.metrics.periodS ?? 0)} s
          </span>
          <span className="lab-metric-sub">T = 1 / f</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Max |y|</span>
          <span className="lab-metric-val lab-metric-val--emerald">
            {String(result.metrics.maxDisplacement ?? 0)} m
          </span>
          <span className="lab-metric-sub">Superposition peak</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Interference</span>
          <span
            className={`lab-metric-val ${
              interferenceLabel === "Destructive"
                ? "lab-metric-val--rose"
                : interferenceLabel === "Constructive"
                  ? "lab-metric-val--emerald"
                  : "lab-metric-val--violet"
            }`}
          >
            {interferenceLabel}
          </span>
          <span className="lab-metric-sub">Phase Δφ = {spec.phase_deg}°</span>
        </div>
      </div>

      {/* Dark Oscilloscope Stage */}
      <div className={`lab-stage ${hasError ? "lab-stage--error" : ""}`}>
        <div className="lab-stage-hint">
          <span style={{ color: "#38bdf8" }}>— y₁</span> &nbsp;
          {hasWave2 && <span style={{ color: "#fb7185" }}>-- y₂</span>} &nbsp;
          <span style={{ color: "#34d399", fontWeight: 700 }}>━ y₁ + y₂ (Sum)</span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="eq-svg" aria-label="Wave superposition animation">
          {/* Equilibrium & amplitude guide lines */}
          <line x1={28} y1={MID - 70} x2={W - 28} y2={MID - 70} stroke="#1e293b" strokeDasharray="3 4" />
          <line x1={28} y1={MID + 70} x2={W - 28} y2={MID + 70} stroke="#1e293b" strokeDasharray="3 4" />
          <line x1={28} y1={MID} x2={W - 28} y2={MID} stroke="#475569" strokeDasharray="4 4" />

          {!hasError && samples.length > 0 && (
            <>
              <polyline fill="none" stroke="rgba(56, 189, 248, 0.7)" strokeWidth={1.8} points={line1} />
              {hasWave2 && (
                <polyline
                  fill="none"
                  stroke="rgba(251, 113, 133, 0.7)"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                  points={line2}
                />
              )}
              {/* Glowing superposition resultant */}
              <polyline
                fill="none"
                stroke="rgba(52, 211, 153, 0.25)"
                strokeWidth={7}
                strokeLinejoin="round"
                points={lineSum}
              />
              <polyline
                fill="none"
                stroke="#34d399"
                strokeWidth={3}
                strokeLinejoin="round"
                points={lineSum}
              />
            </>
          )}
        </svg>
      </div>

      {/* Playback & Presets */}
      <div className="lab-toolbar">
        <div className="lab-presets">
          <button type="button" className="lab-btn lab-btn--primary" onClick={() => setPlaying((p) => !p)}>
            {playing ? "⏸ Pause" : "▶ Play"}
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

      {/* Physics Insight */}
      <div role="status" className={`lab-insight ${hasError ? "lab-insight--error" : ""}`}>
        {hasError ? (
          result.issues.map((i, k) => (
            <div key={k}>
              <strong>{i.code}</strong> ({i.targetId})
            </div>
          ))
        ) : (
          <>
            <strong>Superposition Principle:</strong>{" "}
            {interferenceLabel === "Destructive"
              ? `At Δφ = ${spec.phase_deg}°, crests of y₁ align with troughs of y₂, canceling displacement along the medium.`
              : interferenceLabel === "Constructive"
                ? `In-phase waves (Δφ = ${spec.phase_deg}°) add together constructively, doubling peak amplitude when A₁ = A₂.`
                : `Resultant displacement at every point x equals y₁(x,t) + y₂(x,t) traveling at v = ${String(result.metrics.waveSpeed)} m/s.`}
          </>
        )}
      </div>

      {/* Interactive Controls */}
      {onSpecChange && (
        <div className="lab-controls">
          {(
            [
              ["amplitude", "Wave 1 Amp A₁", spec.amplitude, 0.1, 3, 0.1],
              ["frequency", "Freq f₁ (Hz)", spec.frequency, 0.2, 4, 0.1],
              ["wavelength", "Wavelength λ₁", spec.wavelength, 1, 10, 0.2],
              ["phase_deg", "Phase φ (deg)", spec.phase_deg, 0, 360, 15],
              ["second_amplitude", "Wave 2 Amp A₂", spec.second_amplitude ?? 0, 0, 3, 0.1],
            ] as Array<[keyof WavesSpec, string, number, number, number, number]>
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
