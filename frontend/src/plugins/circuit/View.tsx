import type { CSSProperties } from "react";
import type { CircuitSimState, CircuitSpec } from "@shared/types/circuit";
import type { SimulationIssue } from "@shared/types/envelope";
import type { PluginViewProps } from "../types";
import { layoutCircuit } from "./layout";
import { applyCircuitPatch } from "./patch";
import { CircuitSymbol } from "./symbols";
import "./circuit.css";

function describeIssue(issue: SimulationIssue): string {
  const target = issue.targetId ? ` (${issue.targetId})` : "";
  const p = issue.params ?? {};
  switch (issue.code) {
    case "SHORT_CIRCUIT":
      return `SHORT_CIRCUIT${target}: Direct low-resistance path across ${p.voltage ?? "?"}V source (${p.current ?? "high"} A surge).`;
    case "OVERVOLTAGE":
      return `OVERVOLTAGE${target}: Applied ${p.voltage ?? "?"}V exceeds ${p.ratedVoltage ?? "?"}V rating — bulb burned out!`;
    case "OPEN_CIRCUIT":
      return `OPEN_CIRCUIT${target}: No complete conducting loop from battery ${p.batteryId ?? ""} — current is 0 A.`;
    case "FLOATING_NODE":
      return `FLOATING_NODE${target}: Terminal ${p.terminal ?? ""} is disconnected from the main circuit.`;
    default:
      return `${issue.code}${target}`;
  }
}

function flowDurationSec(current: number, shorted: boolean): string {
  if (shorted) return "0.18s";
  const speed = Math.sqrt(Math.max(0.05, Math.abs(current)));
  const sec = Math.min(2.2, Math.max(0.28, 1.0 / speed));
  return `${sec.toFixed(2)}s`;
}

/**
 * Interactive dark-lab Circuit View driven by the deterministic MNA solver.
 */
export function CircuitView({
  spec,
  result,
  uncertain = [],
  onSpecChange,
}: PluginViewProps<CircuitSpec, CircuitSimState>) {
  const state = result.frames[0]?.state;
  const layout = layoutCircuit(spec, state, result.issues);
  const uncertainSet = new Set(uncertain);
  const hasError = result.issues.some((i) => i.severity === "error");
  const hasWarning = result.issues.some((i) => i.severity === "warning");

  const shortedIds = new Set(
    result.issues
      .filter((i) => i.code === "SHORT_CIRCUIT" && i.targetId)
      .map((i) => i.targetId!),
  );
  const faultIds = new Set(
    result.issues
      .filter((i) => i.severity === "error" && i.targetId)
      .map((i) => i.targetId!),
  );

  const peakCurrent = Math.max(
    0,
    ...Object.values(state?.components ?? {}).map((c) => Math.abs(c.current)),
  );
  const totalPower = Number(result.metrics.totalPowerW ?? 0);

  const handleToggleSwitch = (id: string) => {
    if (!onSpecChange) return;
    onSpecChange(applyCircuitPatch(spec, [{ op: "toggle_switch", id }]));
  };

  const handleSetNumber = (
    id: string,
    field: "voltage" | "resistance" | "rated_voltage",
    raw: string,
  ) => {
    if (!onSpecChange) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    if (field !== "voltage" && val <= 0) return;
    onSpecChange(applyCircuitPatch(spec, [{ op: "set_value", id, field, value: val }]));
  };

  const hasFloating = layout.components.some((c) => c.floating);

  return (
    <div className="lab-shell curiofy-circuit">
      {/* Live MNA Telemetry HUD */}
      <div className="lab-telemetry">
        <div className="lab-metric">
          <span className="lab-metric-label">Total Power</span>
          <span className="lab-metric-val lab-metric-val--amber">{totalPower.toFixed(2)} W</span>
          <span className="lab-metric-sub">P = Σ(V · I)</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Peak Current</span>
          <span className="lab-metric-val">{peakCurrent.toFixed(2)} A</span>
          <span className="lab-metric-sub">Max branch flow</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Components</span>
          <span className="lab-metric-val lab-metric-val--violet">{spec.components.length}</span>
          <span className="lab-metric-sub">MNA nodes solved</span>
        </div>
        <div className="lab-metric">
          <span className="lab-metric-label">Circuit Status</span>
          <span
            className={`lab-metric-val ${
              hasError
                ? "lab-metric-val--rose"
                : hasWarning
                  ? "lab-metric-val--amber"
                  : "lab-metric-val--emerald"
            }`}
          >
            {hasError ? "FAULT" : hasWarning ? "WARNING" : "HEALTHY"}
          </span>
          <span className="lab-metric-sub">
            {result.issues.length === 0 ? "All branches nominal" : `${result.issues.length} alert(s)`}
          </span>
        </div>
      </div>

      {/* Animated dark schematic blueprint */}
      <div className={`lab-stage ${hasError ? "lab-stage--error" : ""}`}>
        {spec.components.some((c) => c.type === "switch") && (
          <div className="lab-stage-hint">
            Click any <strong>Switch</strong> directly on the schematic to toggle flow
          </div>
        )}
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="curiofy-svg"
          aria-label="Interactive circuit simulation"
        >
          {hasFloating && (
            <g>
              <rect
                x={240}
                y={294}
                width={415}
                height={76}
                rx={10}
                fill="rgba(15, 23, 42, 0.85)"
                stroke="#475569"
                strokeDasharray="6 4"
              />
              <text x={252} y={310} fontSize={10} fontWeight={700} fill="#94a3b8">
                DISCONNECTED / FLOATING
              </text>
            </g>
          )}

          {layout.wires.map((wire) => (
            <g key={wire.id}>
              <path
                d={wire.path}
                fill="none"
                stroke={wire.shorted ? "#ef4444" : "#475569"}
                strokeWidth={wire.shorted ? 5.5 : 3.4}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {(Math.abs(wire.current) > 1e-4 || wire.shorted) && (
                <path
                  d={wire.path}
                  fill="none"
                  stroke={wire.shorted ? "#fde047" : "#38bdf8"}
                  strokeWidth={wire.shorted ? 3.5 : 3}
                  strokeLinecap="round"
                  className={`curiofy-wire-flow ${
                    wire.current < 0 ? "curiofy-wire-flow--reverse" : ""
                  }`}
                  style={
                    {
                      "--flow-duration": flowDurationSec(wire.current, wire.shorted),
                    } as CSSProperties
                  }
                />
              )}
            </g>
          ))}

          {layout.junctions.map((pt, idx) => (
            <circle key={idx} cx={pt.x} cy={pt.y} r={4.5} fill="#e2e8f0" />
          ))}

          {layout.components.map((placed) => (
            <CircuitSymbol
              key={placed.component.id}
              placed={placed}
              state={state?.components[placed.component.id]}
              isShorted={shortedIds.has(placed.component.id)}
              isUncertain={uncertainSet.has(placed.component.id)}
              onToggleSwitch={handleToggleSwitch}
            />
          ))}
        </svg>
      </div>

      {/* Deterministic solver status / physics readout */}
      <div
        role="status"
        className={`lab-insight ${
          hasError ? "lab-insight--error" : hasWarning ? "lab-insight--warn" : ""
        }`}
      >
        {result.issues.length === 0 ? (
          <>
            <strong>Circuit Healthy:</strong> Kirchhoff&rsquo;s current &amp; voltage laws solved cleanly. Adjust any battery voltage, resistance, or switch below to observe live current &amp; bulb brightness changes.
          </>
        ) : (
          <>
            <strong>
              {hasError ? "Circuit Fault Detected" : "Circuit Warning"} ({result.issues.length})
            </strong>
            {result.issues.map((issue, idx) => (
              <div key={`${issue.code}-${issue.targetId ?? idx}`}>
                {describeIssue(issue)}
              </div>
            ))}
          </>
        )}
      </div>

      {/* Interactive dark component inspector cards with sliders + numeric precision */}
      <div className="lab-controls">
        {spec.components.map((comp) => {
          const st = state?.components[comp.id];
          const isUncertain = uncertainSet.has(comp.id);
          const isFault = faultIds.has(comp.id) || Boolean(st?.burnedOut);

          return (
            <div
              key={comp.id}
              className={`lab-control-card ${
                isFault
                  ? "lab-control-card--fault"
                  : isUncertain
                    ? "lab-control-card--uncertain"
                    : ""
              }`}
            >
              <div className="lab-control-head">
                <strong>
                  {comp.id} · {comp.type}
                </strong>
                {isFault && <span className="curiofy-badge curiofy-badge--err">FAULT</span>}
                {!isFault && isUncertain && (
                  <span className="curiofy-badge curiofy-badge--warn">Verify</span>
                )}
              </div>

              <div className="curiofy-card-metrics">
                <span>V: <strong>{st?.voltage ?? 0} V</strong></span>
                <span>I: <strong>{st?.current ?? 0} A</strong></span>
                <span>P: <strong>{st?.power ?? 0} W</strong></span>
              </div>

              {comp.type === "battery" && onSpecChange && (
                <label>
                  <div className="curiofy-field-row">
                    <span>Voltage (V)</span>
                    <input
                      type="number"
                      step={0.5}
                      value={comp.voltage}
                      className="lab-num-input"
                      onChange={(e) => handleSetNumber(comp.id, "voltage", e.target.value)}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={0.5}
                    value={Math.min(24, Math.max(0, comp.voltage))}
                    onChange={(e) => handleSetNumber(comp.id, "voltage", e.target.value)}
                  />
                </label>
              )}

              {(comp.type === "resistor" || comp.type === "bulb") && onSpecChange && (
                <label>
                  <div className="curiofy-field-row">
                    <span>Resistance (Ω)</span>
                    <input
                      type="number"
                      min={0.5}
                      step={1}
                      value={comp.resistance}
                      className="lab-num-input"
                      onChange={(e) => handleSetNumber(comp.id, "resistance", e.target.value)}
                    />
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    step={1}
                    value={Math.min(100, Math.max(1, comp.resistance))}
                    onChange={(e) => handleSetNumber(comp.id, "resistance", e.target.value)}
                  />
                </label>
              )}

              {comp.type === "bulb" && onSpecChange && (
                <label className="curiofy-field-row">
                  <span>Rated Max (V)</span>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={comp.rated_voltage}
                    className="lab-num-input"
                    onChange={(e) => handleSetNumber(comp.id, "rated_voltage", e.target.value)}
                  />
                </label>
              )}

              {comp.type === "switch" && onSpecChange && (
                <button
                  type="button"
                  className={`lab-btn ${comp.closed ? "lab-btn--primary" : ""}`}
                  onClick={() => handleToggleSwitch(comp.id)}
                >
                  {comp.closed ? "● Switch Closed — Open" : "○ Switch Open — Close"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
