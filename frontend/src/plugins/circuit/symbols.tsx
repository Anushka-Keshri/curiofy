import type { ComponentSimState } from "@shared/types/circuit";
import type { PlacedComponent } from "./layout";

interface SymbolProps {
  placed: PlacedComponent;
  state?: ComponentSimState;
  isShorted: boolean;
  isUncertain: boolean;
  onToggleSwitch?: (id: string) => void;
}

function formatNum(n: number): string {
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

/**
 * Dark-lab SVG symbols (battery, bulb, resistor, switch) with radiant glow,
 * burst-bulb cracks, short-circuit sparks, and clickable illuminated switches.
 */
export function CircuitSymbol({
  placed,
  state,
  isShorted,
  isUncertain,
  onToggleSwitch,
}: SymbolProps) {
  const { component, x, y, orientation, floating } = placed;
  const voltage = state?.voltage ?? 0;
  const current = state?.current ?? 0;
  const brightness = state?.brightness ?? 0;
  const burnedOut = state?.burnedOut ?? false;

  const isHorizontal = orientation === "horizontal";
  const labelY = isHorizontal ? -44 : -56;
  const readoutY = isHorizontal ? 50 : 62;

  return (
    <g transform={`translate(${x}, ${y})`} className="curiofy-comp">
      {(isUncertain || floating) && (
        <rect
          x={-48}
          y={-36}
          width={96}
          height={72}
          rx={12}
          fill={isUncertain ? "rgba(245, 158, 11, 0.14)" : "rgba(148, 163, 184, 0.12)"}
          stroke={isUncertain ? "#fbbf24" : "#64748b"}
          strokeWidth={1.8}
          strokeDasharray="5 4"
        />
      )}

      {(burnedOut || isShorted) && (
        <circle
          cx={0}
          cy={0}
          r={42}
          fill="rgba(239, 68, 68, 0.2)"
          stroke="#f87171"
          strokeWidth={2.5}
          className="curiofy-danger-pulse"
        />
      )}

      {component.type === "battery" && (
        <g>
          <line x1={0} y1={-44} x2={0} y2={-12} stroke="#94a3b8" strokeWidth={3} />
          <line x1={0} y1={12} x2={0} y2={44} stroke="#94a3b8" strokeWidth={3} />
          <line x1={-26} y1={-12} x2={26} y2={-12} stroke="#fb7185" strokeWidth={4.5} strokeLinecap="round" />
          <line x1={-14} y1={12} x2={14} y2={12} stroke="#38bdf8" strokeWidth={6} strokeLinecap="round" />
          <text x={22} y={-18} fontSize={14} fontWeight={700} fill="#fb7185">+</text>
          <text x={22} y={24} fontSize={14} fontWeight={700} fill="#7dd3fc">−</text>
          {isShorted && (
            <g className="curiofy-spark">
              <path d="M -32 -24 L -18 -14 L -26 -8 L -14 2" fill="none" stroke="#f87171" strokeWidth={2.5} />
              <path d="M 32 -18 L 18 -6 L 26 2 L 16 14" fill="none" stroke="#fbbf24" strokeWidth={2.5} />
              <text x={0} y={-52} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fca5a5">
                SHORT!
              </text>
            </g>
          )}
        </g>
      )}

      {component.type === "bulb" && (
        <g>
          {isHorizontal ? (
            <>
              <line x1={-44} y1={0} x2={-24} y2={0} stroke="#94a3b8" strokeWidth={3} />
              <line x1={24} y1={0} x2={44} y2={0} stroke="#94a3b8" strokeWidth={3} />
            </>
          ) : (
            <>
              <line x1={0} y1={-44} x2={0} y2={-24} stroke="#94a3b8" strokeWidth={3} />
              <line x1={0} y1={24} x2={0} y2={44} stroke="#94a3b8" strokeWidth={3} />
            </>
          )}

          {!burnedOut && brightness > 0.01 && (
            <>
              <circle
                cx={0}
                cy={0}
                r={30 + brightness * 30}
                fill={`rgba(250, 204, 21, ${0.12 + brightness * 0.28})`}
              />
              <circle
                cx={0}
                cy={0}
                r={24 + brightness * 14}
                fill={`rgba(254, 240, 138, ${0.2 + brightness * 0.35})`}
              />
            </>
          )}

          <circle
            cx={0}
            cy={0}
            r={24}
            fill={
              burnedOut
                ? "rgba(239, 68, 68, 0.22)"
                : brightness > 0.01
                  ? `rgba(254, 240, 138, ${0.3 + brightness * 0.65})`
                  : "#0f172a"
            }
            stroke={burnedOut ? "#f87171" : brightness > 0.15 ? "#facc15" : "#475569"}
            strokeWidth={2.5}
          />

          {burnedOut ? (
            <g>
              <path d="M -14 4 L -5 -6" stroke="#fca5a5" strokeWidth={2.5} />
              <path d="M 5 -2 L 14 4" stroke="#fca5a5" strokeWidth={2.5} />
              <path d="M -14 -14 L -3 -2 L -11 11" fill="none" stroke="#f87171" strokeWidth={1.8} />
              <path d="M 12 -16 L 2 -4 L 15 8" fill="none" stroke="#f87171" strokeWidth={1.8} />
              <text x={0} y={-32} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fca5a5">
                BURST!
              </text>
            </g>
          ) : (
            <path
              d="M -14 6 L -8 -8 L -2 4 L 4 -8 L 10 4 L 14 -2"
              fill="none"
              stroke={brightness > 0.05 ? "#d97706" : "#64748b"}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
          )}
        </g>
      )}

      {component.type === "resistor" && (
        <g transform={isHorizontal ? undefined : "rotate(90)"}>
          <line x1={-44} y1={0} x2={-28} y2={0} stroke="#94a3b8" strokeWidth={3} />
          <line x1={28} y1={0} x2={44} y2={0} stroke="#94a3b8" strokeWidth={3} />
          <path
            d="M -28 0 L -22 -11 L -13 11 L -4 -11 L 5 11 L 14 -11 L 23 11 L 28 0"
            fill="none"
            stroke="#38bdf8"
            strokeWidth={3}
            strokeLinejoin="round"
          />
        </g>
      )}

      {component.type === "switch" && (
        <g
          className="curiofy-switch"
          onClick={() => onToggleSwitch?.(component.id)}
          role="button"
          tabIndex={0}
          aria-label={`Toggle switch ${component.id}`}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleSwitch?.(component.id);
            }
          }}
          transform={isHorizontal ? undefined : "rotate(90)"}
        >
          <rect x={-44} y={-28} width={88} height={56} fill="transparent" />
          <line x1={-44} y1={0} x2={-20} y2={0} stroke="#94a3b8" strokeWidth={3} />
          <line x1={20} y1={0} x2={44} y2={0} stroke="#94a3b8" strokeWidth={3} />
          <circle cx={-20} cy={0} r={4.5} fill="#e2e8f0" />
          <circle cx={20} cy={0} r={4.5} fill="#e2e8f0" />
          <line
            x1={-20}
            y1={0}
            x2={component.closed ? 20 : 14}
            y2={component.closed ? 0 : -22}
            stroke={component.closed ? "#34d399" : "#fbbf24"}
            strokeWidth={4}
            strokeLinecap="round"
            className="curiofy-switch-arm"
          />
          <text
            x={0}
            y={23}
            textAnchor="middle"
            fontSize={10}
            fontWeight={700}
            fill={component.closed ? "#6ee7b7" : "#fde68a"}
          >
            {component.closed ? "CLOSED (click)" : "OPEN (click)"}
          </text>
        </g>
      )}

      <text
        x={0}
        y={labelY}
        textAnchor="middle"
        fontSize={12}
        fontWeight={700}
        fill="#f1f5f9"
      >
        {component.id}
        {component.type === "battery" ? ` (${component.voltage}V)` : ""}
        {component.type === "resistor" ? ` (${component.resistance}Ω)` : ""}
        {component.type === "bulb"
          ? ` (${component.resistance}Ω, ${component.rated_voltage}V max)`
          : ""}
        {isUncertain ? " ?" : ""}
      </text>

      <text
        x={0}
        y={readoutY}
        textAnchor="middle"
        fontSize={11}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fill="#7dd3fc"
      >
        {formatNum(Math.abs(voltage))}V · {formatNum(Math.abs(current))}A
        {component.type === "bulb" && !burnedOut
          ? ` · ${Math.round(brightness * 100)}%`
          : ""}
      </text>
    </g>
  );
}
