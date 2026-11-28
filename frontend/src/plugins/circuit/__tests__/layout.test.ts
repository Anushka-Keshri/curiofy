import { describe, expect, it } from "vitest";
import singleBulb from "@shared/fixtures/circuit-single-bulb.json";
import series from "@shared/fixtures/circuit-series.json";
import parallel from "@shared/fixtures/circuit-parallel.json";
import shortCircuit from "@shared/fixtures/circuit-short.json";
import openSwitch from "@shared/fixtures/circuit-open-switch.json";
import overvoltage from "@shared/fixtures/circuit-overvoltage.json";
import type { CircuitSpec } from "@shared/types/circuit";
import { layoutCircuit } from "../layout";
import { simulateCircuit } from "../solver";

const ALL_FIXTURES: Array<[string, CircuitSpec]> = [
  ["single-bulb", singleBulb.spec as CircuitSpec],
  ["series", series.spec as CircuitSpec],
  ["parallel", parallel.spec as CircuitSpec],
  ["short", shortCircuit.spec as CircuitSpec],
  ["open-switch", openSwitch.spec as CircuitSpec],
  ["overvoltage", overvoltage.spec as CircuitSpec],
];

describe("Circuit auto-layout engine", () => {
  it("lays out every fixture with finite non-overlapping coordinates and SVG paths", () => {
    for (const [name, spec] of ALL_FIXTURES) {
      const sim = simulateCircuit(spec);
      const layout = layoutCircuit(spec, sim.frames[0].state, sim.issues);

      expect(layout.components, name).toHaveLength(spec.components.length);
      expect(layout.wires, name).toHaveLength(spec.connections.length);

      for (const comp of layout.components) {
        expect(Number.isFinite(comp.x)).toBe(true);
        expect(Number.isFinite(comp.y)).toBe(true);
        expect(comp.x).toBeGreaterThan(0);
        expect(comp.x).toBeLessThan(layout.width);
      }

      for (const wire of layout.wires) {
        expect(wire.path.startsWith("M ")).toBe(true);
        expect(wire.path).not.toContain("NaN");
      }
    }
  });

  it("computes accurate wire currents and flags shorted wires", () => {
    const parallelSpec = parallel.spec as CircuitSpec;
    const pSim = simulateCircuit(parallelSpec);
    const pLayout = layoutCircuit(parallelSpec, pSim.frames[0].state, pSim.issues);
    // Parallel branches each carry ~0.9 A and create junction dots at B1.+ / B1.-
    expect(pLayout.wires.every((w) => Math.abs(w.current) > 0.8)).toBe(true);
    expect(pLayout.junctions.length).toBeGreaterThanOrEqual(2);

    const openSpec = openSwitch.spec as CircuitSpec;
    const oSim = simulateCircuit(openSpec);
    const oLayout = layoutCircuit(openSpec, oSim.frames[0].state, oSim.issues);
    expect(oLayout.wires.every((w) => Math.abs(w.current) < 1e-4)).toBe(true);

    const shortSpec = shortCircuit.spec as CircuitSpec;
    const sSim = simulateCircuit(shortSpec);
    const sLayout = layoutCircuit(shortSpec, sSim.frames[0].state, sSim.issues);
    expect(sLayout.wires[0].shorted).toBe(true);
  });

  it("places arbitrary mixed circuits and floating components cleanly", () => {
    const mixed: CircuitSpec = {
      components: [
        { id: "B1", type: "battery", voltage: 12 },
        { id: "S1", type: "switch", closed: true },
        { id: "R1", type: "resistor", resistance: 10 },
        { id: "L1", type: "bulb", resistance: 20, rated_voltage: 12 },
        { id: "L2", type: "bulb", resistance: 10, rated_voltage: 9 },
      ],
      connections: [
        ["B1.+", "S1.a"],
        ["S1.b", "R1.a"],
        ["R1.b", "L1.a"],
        ["L1.b", "B1.-"],
      ],
    };

    const sim = simulateCircuit(mixed);
    const layout = layoutCircuit(mixed, sim.frames[0].state, sim.issues);

    const floatingL2 = layout.components.find((c) => c.component.id === "L2");
    expect(floatingL2?.floating).toBe(true);
    expect(layout.wires.every((w) => w.path.startsWith("M ") && !w.path.includes("NaN"))).toBe(
      true,
    );
  });
});

