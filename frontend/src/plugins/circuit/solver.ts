import type {
  CircuitComponent,
  CircuitSimState,
  CircuitSpec,
  ComponentSimState,
} from "@shared/types/circuit";
import type { SimulationIssue, SimulationResult } from "@shared/types/envelope";
import { solveLinearSystem } from "./mna";
import { analyzeTopology, getComponentTerminals } from "./netlist";

/** Closed switch modeled as near-zero resistance so MNA handles switch shorts cleanly. */
const CLOSED_SWITCH_OHMS = 1e-3;
/** Effective load resistance below this threshold flags a SHORT_CIRCUIT. */
const SHORT_RESISTANCE_THRESHOLD_OHMS = 0.05;
/** Battery current below this threshold (with nonzero voltage) flags OPEN_CIRCUIT. */
const OPEN_CURRENT_THRESHOLD_A = 1e-6;
/** Tolerance above rated_voltage before a bulb burns out (avoids float noise). */
const OVERVOLTAGE_EPS = 1e-3;

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function buildEmptyComponentStates(
  components: CircuitComponent[],
): Record<string, ComponentSimState> {
  const states: Record<string, ComponentSimState> = {};
  for (const comp of components) {
    states[comp.id] = {
      id: comp.id,
      type: comp.type,
      voltage: 0,
      current: 0,
      power: 0,
      ...(comp.type === "bulb" ? { brightness: 0, burnedOut: false } : {}),
      ...(comp.type === "switch" ? { closed: comp.closed } : {}),
    };
  }
  return states;
}

/**
 * Deterministic DC circuit solver using Modified Nodal Analysis (MNA).
 * Always returns finite, JSON-safe numbers and structured SimulationIssues so
 * Gemini can explain faults strictly from solver facts.
 */
export function simulateCircuit(
  spec: CircuitSpec,
): SimulationResult<CircuitSimState> {
  const issues: SimulationIssue[] = [];
  const topo = analyzeTopology(spec);
  const { terminalToNode, reachableNodes, floatingComponentIds } = topo;

  const batteries = spec.components.filter((c) => c.type === "battery");
  const openSwitches = spec.components.filter(
    (c) => c.type === "switch" && !c.closed,
  );

  // Detect direct wire shorts across any battery before assembling MNA.
  const directlyShortedBatteryIds = new Set<string>();
  for (const bat of batteries) {
    const nPos = terminalToNode[`${bat.id}.+`];
    const nNeg = terminalToNode[`${bat.id}.-`];
    if (nPos === nNeg && Math.abs(bat.voltage) > 0) {
      directlyShortedBatteryIds.add(bat.id);
      const estCurrent = round4(Math.abs(bat.voltage) / CLOSED_SWITCH_OHMS);
      issues.push({
        code: "SHORT_CIRCUIT",
        severity: "error",
        targetId: bat.id,
        params: { voltage: bat.voltage, current: estCurrent },
      });
    }
  }

  for (const [compId, terminal] of topo.floatingTerminals.entries()) {
    issues.push({
      code: "FLOATING_NODE",
      severity: "warning",
      targetId: compId,
      params: { terminal },
    });
  }

  // Assemble MNA linear system A * x = z for the ground-referenced subgraph.
  const nonGroundNodes = Array.from(reachableNodes).filter((n) => n !== "GND");
  const nodeIndex = new Map<string, number>();
  nonGroundNodes.forEach((id, idx) => nodeIndex.set(id, idx));

  const activeBatteries = batteries.filter(
    (b) =>
      !directlyShortedBatteryIds.has(b.id) &&
      reachableNodes.has(terminalToNode[`${b.id}.+`]) &&
      reachableNodes.has(terminalToNode[`${b.id}.-`]),
  );

  const N = nonGroundNodes.length;
  const M = activeBatteries.length;
  const size = N + M;
  const A = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const z = new Array<number>(size).fill(0);

  const stampConductance = (nA: string, nB: string, r: number) => {
    if (nA === nB) return;
    const g = 1 / Math.max(r, CLOSED_SWITCH_OHMS);
    const i = nodeIndex.get(nA);
    const j = nodeIndex.get(nB);
    if (i !== undefined) A[i][i] += g;
    if (j !== undefined) A[j][j] += g;
    if (i !== undefined && j !== undefined) {
      A[i][j] -= g;
      A[j][i] -= g;
    }
  };

  for (const comp of spec.components) {
    const [t1, t2] = getComponentTerminals(comp);
    const n1 = terminalToNode[t1];
    const n2 = terminalToNode[t2];
    if (!reachableNodes.has(n1) || !reachableNodes.has(n2)) continue;

    if (comp.type === "resistor" || comp.type === "bulb") {
      stampConductance(n1, n2, comp.resistance);
    } else if (comp.type === "switch" && comp.closed) {
      stampConductance(n1, n2, CLOSED_SWITCH_OHMS);
    }
  }

  activeBatteries.forEach((bat, k) => {
    const p = nodeIndex.get(terminalToNode[`${bat.id}.+`]);
    const n = nodeIndex.get(terminalToNode[`${bat.id}.-`]);
    const row = N + k;
    if (p !== undefined) {
      A[p][row] += 1;
      A[row][p] += 1;
    }
    if (n !== undefined) {
      A[n][row] -= 1;
      A[row][n] -= 1;
    }
    z[row] = bat.voltage;
  });

  const nodeVoltages: Record<string, number> = {};
  for (const nodeId of topo.allNodeIds) nodeVoltages[nodeId] = 0;

  const compStates = buildEmptyComponentStates(spec.components);
  const solution = size > 0 ? solveLinearSystem(A, z) : [];

  if (solution === null) {
    // Singular MNA matrix on a reachable subgraph means conflicting voltage sources.
    for (const bat of activeBatteries) {
      issues.push({
        code: "SHORT_CIRCUIT",
        severity: "error",
        targetId: bat.id,
        params: { voltage: bat.voltage, reason: "voltage_source_conflict" },
      });
    }
    return {
      frames: [{ t: 0, state: { nodeVoltages, terminalToNode, components: compStates } }],
      metrics: { totalPowerW: 0, issueCount: issues.length },
      issues,
    };
  }

  nonGroundNodes.forEach((id, idx) => {
    nodeVoltages[id] = round4(solution[idx]);
  });

  // Compute component voltages, currents, power, brightness, and post-solve issues.
  let totalPowerW = 0;
  const activeBatteryIndex = new Map<string, number>();
  activeBatteries.forEach((b, k) => activeBatteryIndex.set(b.id, k));

  for (const comp of spec.components) {
    const [t1, t2] = getComponentTerminals(comp);
    const vDrop =
      (nodeVoltages[terminalToNode[t1]] ?? 0) -
      (nodeVoltages[terminalToNode[t2]] ?? 0);

    if (comp.type === "battery") {
      if (directlyShortedBatteryIds.has(comp.id)) {
        const estI = Math.abs(comp.voltage) / CLOSED_SWITCH_OHMS;
        compStates[comp.id] = {
          id: comp.id,
          type: "battery",
          voltage: 0,
          current: round4(estI),
          power: round4(Math.abs(comp.voltage) * estI),
        };
        continue;
      }

      const k = activeBatteryIndex.get(comp.id);
      // In our MNA stamp, x[N + k] is current entering '+'; negate for supplied current.
      const suppliedCurrent = k !== undefined ? -solution[N + k] : 0;
      compStates[comp.id] = {
        id: comp.id,
        type: "battery",
        voltage: round4(vDrop),
        current: round4(suppliedCurrent),
        power: round4(vDrop * suppliedCurrent),
      };

      const absV = Math.abs(comp.voltage);
      const absI = Math.abs(suppliedCurrent);
      if (absV > 0 && absI > 1e-9 && absV / absI < SHORT_RESISTANCE_THRESHOLD_OHMS) {
        issues.push({
          code: "SHORT_CIRCUIT",
          severity: "error",
          targetId: comp.id,
          params: { voltage: comp.voltage, current: round4(suppliedCurrent) },
        });
      } else if (absV > 0 && absI < OPEN_CURRENT_THRESHOLD_A) {
        issues.push({
          code: "OPEN_CIRCUIT",
          severity: "warning",
          targetId: openSwitches[0]?.id ?? comp.id,
          params: { batteryId: comp.id, batteryVoltage: comp.voltage },
        });
      }
    } else if (comp.type === "resistor" || comp.type === "bulb") {
      const r = Math.max(comp.resistance, CLOSED_SWITCH_OHMS);
      const current = floatingComponentIds.has(comp.id) ? 0 : vDrop / r;
      const power = vDrop * current;
      totalPowerW += Math.abs(power);

      if (comp.type === "bulb") {
        const burnedOut = Math.abs(vDrop) > comp.rated_voltage + OVERVOLTAGE_EPS;
        const ratedPower = (comp.rated_voltage * comp.rated_voltage) / r;
        const brightness = burnedOut
          ? 0
          : Math.min(1, Math.max(0, power / ratedPower));
        if (burnedOut) {
          issues.push({
            code: "OVERVOLTAGE",
            severity: "error",
            targetId: comp.id,
            params: { voltage: round4(Math.abs(vDrop)), ratedVoltage: comp.rated_voltage },
          });
        }
        compStates[comp.id] = {
          id: comp.id,
          type: "bulb",
          voltage: round4(vDrop),
          current: round4(current),
          power: round4(power),
          brightness: round4(brightness),
          burnedOut,
        };
      } else {
        compStates[comp.id] = {
          id: comp.id,
          type: "resistor",
          voltage: round4(vDrop),
          current: round4(current),
          power: round4(power),
        };
      }
    } else if (comp.type === "switch") {
      const current = comp.closed ? vDrop / CLOSED_SWITCH_OHMS : 0;
      compStates[comp.id] = {
        id: comp.id,
        type: "switch",
        voltage: round4(vDrop),
        current: round4(current),
        power: round4(vDrop * current),
        closed: comp.closed,
      };
    }
  }

  return {
    frames: [{ t: 0, state: { nodeVoltages, terminalToNode, components: compStates } }],
    metrics: {
      totalPowerW: round4(totalPowerW),
      issueCount: issues.length,
      componentCount: spec.components.length,
    },
    issues,
  };
}
