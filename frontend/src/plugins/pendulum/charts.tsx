import type { SimulationFrame } from "@shared/types/envelope";
import type { PendulumFrameState } from "@shared/types/pendulum";

interface SeriesDef {
  label: string;
  color: string;
  dashed?: boolean;
  value: (s: PendulumFrameState) => number;
}

interface TimeChartProps {
  title: string;
  unit: string;
  frames: SimulationFrame<PendulumFrameState>[];
  activeIndex: number;
  series: SeriesDef[];
}

const W = 320;
const H = 175;
const PAD = { top: 18, right: 12, bottom: 26, left: 42 };

function fmt(n: number): string {
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

/**
 * Dark oscilloscope-style multi-series SVG chart with a synced playhead line.
 */
export function TimeChart({
  title,
  unit,
  frames,
  activeIndex,
  series,
}: TimeChartProps) {
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const tMax = Math.max(0.01, frames[frames.length - 1]?.t ?? 1);
  const allVals: number[] = [];
  for (const f of frames) {
    for (const s of series) allVals.push(s.value(f.state));
  }
  let yMin = allVals.length ? Math.min(...allVals) : -1;
  let yMax = allVals.length ? Math.max(...allVals) : 1;
  if (Math.abs(yMax - yMin) < 1e-4) {
    yMin -= 1;
    yMax += 1;
  } else {
    const pad = (yMax - yMin) * 0.1;
    yMin -= pad;
    yMax += pad;
  }

  const mapX = (t: number) => PAD.left + (t / tMax) * plotW;
  const mapY = (y: number) =>
    PAD.top + plotH - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const activeFrame = frames[Math.min(activeIndex, frames.length - 1)];
  const cursorX = activeFrame ? mapX(activeFrame.t) : PAD.left;

  return (
    <div className="lab-chart-card">
      <div className="lab-chart-head">
        <strong>{title}</strong>
        <div className="lab-chart-legend">
          {series.map((s) => (
            <span key={s.label} style={{ color: s.color }}>
              ● {s.label}
            </span>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="lab-chart-svg" aria-label={title}>
        {[0, 0.5, 1].map((frac) => {
          const gy = PAD.top + plotH - frac * plotH;
          const val = yMin + frac * (yMax - yMin);
          return (
            <g key={frac}>
              <line x1={PAD.left} y1={gy} x2={W - PAD.right} y2={gy} stroke="#1e293b" />
              <text x={PAD.left - 5} y={gy + 3} textAnchor="end" fontSize={9.5} fill="#94a3b8">
                {fmt(val)}
              </text>
            </g>
          );
        })}

        <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#334155" />
        <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} stroke="#334155" />

        {series.map((s) => {
          const pts = frames
            .map((f) => `${mapX(f.t).toFixed(1)},${mapY(s.value(f.state)).toFixed(1)}`)
            .join(" ");
          return (
            <polyline
              key={s.label}
              fill="none"
              stroke={s.color}
              strokeWidth={2.2}
              strokeDasharray={s.dashed ? "5 3" : undefined}
              points={pts}
            />
          );
        })}

        <line
          x1={cursorX}
          y1={PAD.top}
          x2={cursorX}
          y2={H - PAD.bottom}
          stroke="#fb7185"
          strokeWidth={1.5}
          strokeDasharray="3 2"
        />

        <text x={PAD.left + plotW / 2} y={H - 5} textAnchor="middle" fontSize={9.5} fill="#94a3b8">
          time (s) · {unit}
        </text>
      </svg>
    </div>
  );
}
