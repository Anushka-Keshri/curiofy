import { useEffect, useRef, useState } from "react";
import type {
  ProjectileFrameState,
  ProjectileSpec,
} from "@shared/types/stretch";
import type { PluginViewProps } from "../types";
import { applyProjectilePatch } from "./solver";

const W = 640;
const H = 285;
const PAD = { top: 24, right: 24, bottom: 38, left: 50 };

const PRESETS: Array<{ label: string; patch: Partial<ProjectileSpec> }> = [
  { label: "Optimal 45°", patch: { initial_speed: 22, launch_angle_deg: 45, initial_height: 0, gravity: 9.81, drag: 0 } },
  { label: "High Lob 72°", patch: { initial_speed: 24, launch_angle_deg: 72, initial_height: 0, gravity: 9.81, drag: 0 } },
  { label: "Cliff Shot", patch: { initial_speed: 18, launch_angle_deg: 20, initial_height: 15, gravity: 9.81, drag: 0 } },
  { label: "With Air Drag", patch: { initial_speed: 26, launch_angle_deg: 45, initial_height: 0, gravity: 9.81, drag: 0.35 } },
];

export function ProjectileView({
  spec,
  result,
  onSpecChange,
}: PluginViewProps<ProjectileSpec, ProjectileFrameState>) {
  const frames = result.frames;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [aiming, setAiming] = useState(false);
  const hasError = result.issues.some((i) => i.severity === "error");

  useEffect(() => {
    setIdx(0);
  }, [spec]);

  useEffect(() => {
    if (!playing || aiming || hasError || frames.length <= 1) return;
    const id = setInterval(() => {
      setIdx((cur) => (cur + 1) % frames.length);
    }, 28);
    return () => clearInterval(id);
  }, [playing, aiming, hasError, frames.length]);

  const maxX = Math.max(1, ...frames.map((f) => f.state.x)) * 1.08;
  const maxY = Math.max(1, ...frames.map((f) => f.state.y)) * 1.18;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const mapX = (x: number) => PAD.left + (x / maxX) * plotW;
  const mapY = (y: number) => PAD.top + plotH - (y / maxY) * plotH;

  const curIdx = Math.min(idx, frames.length - 1);
  const cur = frames[curIdx] ?? frames[0];
  const fullLine = frames
    .map((f) => `${mapX(f.state.x).toFixed(1)},${mapY(f.state.y).toFixed(1)}`)
    .join(" ");
  const trailLine = frames
    .slice(0, curIdx + 1)
    .map((f) => `${mapX(f.state.x).toFixed(1)},${mapY(f.state.y).toFixed(1)}`)
    .join(" ");

  // Launch cannon arrow
  const originX = mapX(0);
  const originY = mapY(spec.initial_height);
  const rad = (spec.launch_angle_deg * Math.PI) / 180;
  const aimLen = 28 + Math.min(44, spec.initial_speed * 0.9);
  const aimX = originX + aimLen * Math.cos(rad);
  const aimY = originY - aimLen * Math.sin(rad);

  // Instantaneous velocity vector
  const vxPx = (cur?.state.vx ?? 0) * 1.6;
  const vyPx = -(cur?.state.vy ?? 0) * 1.6;

  const setField = (name: keyof ProjectileSpec, raw: string | number) => {
    if (!onSpecChange) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onSpecChange(applyProjectilePatch(spec, [{ op: "set_param", name, value: val }]));
  };

  const handleAimPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSpecChange || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    const dx = Math.max(4, sx - originX);
    const dy = Math.max(4, originY - sy);
    const angle = Math.round(Math.max(5, Math.min(85, (Math.atan2(dy, dx) * 180) / Math.PI)));
    setField("launch_angle_deg", angle);
  };

  return (
    <div className="lab-shell">
      {/* Live Ballistics Telemetry */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Range (R)</span>
          <span className="lab-metric-val">{String(result.metrics.rangeM ?? 0)} m</span>
          <span className="lab-metric-sub">Horizontal impact</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Max Height (H)</span>
          <span className="lab-metric-val lab-metric-val--emerald">
            {String(result.metrics.maxHeightM ?? 0)} m
          </span>
          <span className="lab-metric-sub">Apex elevation</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Flight Time (T)</span>
          <span className="lab-metric-val lab-metric-val--amber">
            {String(result.metrics.flightTimeS ?? 0)} s
          </span>
          <span className="lab-metric-sub">t = {(cur?.t ?? 0).toFixed(2)} s</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Instant Speed</span>
          <span className="lab-metric-val lab-metric-val--rose">
            {(cur?.state.speed ?? 0).toFixed(1)} m/s
          </span>
          <span className="lab-metric-sub">
            ({(cur?.state.x ?? 0).toFixed(1)}m, {(cur?.state.y ?? 0).toFixed(1)}m)
          </span>
        </div>
      </div>

      {/* Dark Ballistic Range Stage */}
      <div className={`lab-stage ${hasError ? "lab-stage--error" : ""}`}>
        {onSpecChange && (
          <div className="lab-stage-hint">
            ⇄ <strong>Drag on range</strong> to aim launch angle ({spec.launch_angle_deg}°)
          </div>
        )}
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="eq-svg"
          aria-label="Projectile trajectory"
          onPointerDown={(e) => {
            if (!onSpecChange) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setAiming(true);
            handleAimPointer(e);
          }}
          onPointerMove={(e) => {
            if (aiming) handleAimPointer(e);
          }}
          onPointerUp={() => setAiming(false)}
          onPointerCancel={() => setAiming(false)}
        >
          {/* Grid ticks */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const gx = PAD.left + frac * plotW;
            const gy = PAD.top + plotH - frac * plotH;
            return (
              <g key={frac}>
                <line x1={gx} y1={PAD.top} x2={gx} y2={H - PAD.bottom} stroke="#1e293b" />
                <line x1={PAD.left} y1={gy} x2={W - PAD.right} y2={gy} stroke="#1e293b" />
                <text x={gx} y={H - PAD.bottom + 15} textAnchor="middle" fontSize={10} fill="#94a3b8">
                  {(frac * maxX).toFixed(0)}m
                </text>
                <text x={PAD.left - 6} y={gy + 3} textAnchor="end" fontSize={10} fill="#94a3b8">
                  {(frac * maxY).toFixed(0)}m
                </text>
              </g>
            );
          })}

          {/* Ground horizon */}
          <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} stroke="#34d399" strokeWidth={2} />
          <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#475569" strokeWidth={1.6} />

          {/* Launch platform + aim vector */}
          <line x1={originX} y1={originY} x2={aimX} y2={aimY} stroke="#fbbf24" strokeWidth={3} strokeLinecap="round" />
          <circle cx={originX} cy={originY} r={5} fill="#fbbf24" />

          {!hasError && cur && (
            <>
              <polyline fill="none" stroke="rgba(56, 189, 248, 0.35)" strokeWidth={2} strokeDasharray="5 4" points={fullLine} />
              <polyline fill="none" stroke="#38bdf8" strokeWidth={3} points={trailLine} />

              {/* Instantaneous velocity vector */}
              <line
                x1={mapX(cur.state.x)}
                y1={mapY(cur.state.y)}
                x2={mapX(cur.state.x) + vxPx}
                y2={mapY(cur.state.y) + vyPx}
                stroke="#34d399"
                strokeWidth={2.2}
                strokeLinecap="round"
              />

              <circle cx={mapX(cur.state.x)} cy={mapY(cur.state.y)} r={12} fill="rgba(251, 113, 133, 0.25)" />
              <circle cx={mapX(cur.state.x)} cy={mapY(cur.state.y)} r={6.5} fill="#fb7185" stroke="#fff1f2" strokeWidth={1.8} />
            </>
          )}
        </svg>
      </div>

      {/* Playback + Quick Presets */}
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
            <strong>Trajectory Physics:</strong>{" "}
            {spec.drag > 0
              ? `Quadratic air drag (${spec.drag}) breaks symmetry — the projectile drops steeper on descent and falls short of the vacuum range.`
              : `Ideal parabolic arc under g = ${spec.gravity} m/s². On level ground without drag, 45° maximizes horizontal range (${String(result.metrics.rangeM)} m).`}
          </>
        )}
      </div>

      {/* Interactive Controls */}
      {onSpecChange && (
        <div className="lab-controls">
          {(
            [
              ["initial_speed", "Speed v₀ (m/s)", spec.initial_speed, 1, 50, 1],
              ["launch_angle_deg", "Angle θ (deg)", spec.launch_angle_deg, 5, 85, 1],
              ["initial_height", "Height y₀ (m)", spec.initial_height, 0, 30, 1],
              ["gravity", "Gravity g (m/s²)", spec.gravity, 1, 25, 0.2],
              ["drag", "Air Drag", spec.drag, 0, 1, 0.05],
            ] as Array<[keyof ProjectileSpec, string, number, number, number, number]>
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
