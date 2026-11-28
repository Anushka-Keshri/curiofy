import { describe, expect, it } from "vitest";
import singleBulbFixture from "@shared/fixtures/circuit-single-bulb.json";
import seriesFixture from "@shared/fixtures/circuit-series.json";
import parallelFixture from "@shared/fixtures/circuit-parallel.json";
import shortFixture from "@shared/fixtures/circuit-short.json";
import openSwitchFixture from "@shared/fixtures/circuit-open-switch.json";
import overvoltageFixture from "@shared/fixtures/circuit-overvoltage.json";
import type { CircuitSpec } from "@shared/types/circuit";
import { getPlugin, listDomains } from "../../index";
import { applyCircuitPatch } from "../patch";
import { simulateCircuit } from "../solver";

describe("Plugin registry", () => {
  it("registers circuit plugin and returns undefined for unknown/generic domains", () => {
    expect(listDomains()).toContain("circuit");
    const plugin = getPlugin("circuit");
    expect(plugin).toBeDefined();
    expect(plugin?.domain).toBe("circuit");
    expect(plugin?.videoTemplate).toBe("circuit_basic");
    expect(getPlugin("generic")).toBeUndefined();
  });
});

describe("Circuit MNA solver", () => {
  it("1. solves a single bulb circuit", () => {
    const res = simulateCircuit(singleBulbFixture.spec as CircuitSpec);
    const state = res.frames[0].state;

    expect(res.issues).toEqual([]);
    expect(state.components.B1.voltage).toBeCloseTo(9, 3);
    expect(state.components.B1.current).toBeCloseTo(0.9, 3);
    expect(state.components.L1.voltage).toBeCloseTo(9, 3);
    expect(state.components.L1.current).toBeCloseTo(0.9, 3);
    expect(state.components.L1.power).toBeCloseTo(8.1, 3);
    expect(state.components.L1.brightness).toBeCloseTo(1, 3);
    expect(state.components.L1.burnedOut).toBe(false);
  });

  it("2. solves two identical bulbs in series (each gets half the voltage)", () => {
    const res = simulateCircuit(seriesFixture.spec as CircuitSpec);
    const state = res.frames[0].state;

    expect(res.issues).toEqual([]);
    expect(state.components.L1.voltage).toBeCloseTo(4.5, 3);
    expect(state.components.L2.voltage).toBeCloseTo(4.5, 3);
    expect(state.components.L1.current).toBeCloseTo(0.45, 3);
    expect(state.components.L2.current).toBeCloseTo(0.45, 3);
    expect(state.components.B1.current).toBeCloseTo(0.45, 3);
    // Half voltage -> quarter power -> dimmer than single bulb
    expect(state.components.L1.brightness).toBeCloseTo(0.25, 3);
    expect(state.components.L2.brightness).toBeCloseTo(0.25, 3);
  });

  it("3. solves two identical bulbs in parallel (full voltage each, double battery current)", () => {
    const res = simulateCircuit(parallelFixture.spec as CircuitSpec);
    const state = res.frames[0].state;

    expect(res.issues).toEqual([]);
    expect(state.components.L1.voltage).toBeCloseTo(9, 3);
    expect(state.components.L2.voltage).toBeCloseTo(9, 3);
    expect(state.components.L1.current).toBeCloseTo(0.9, 3);
    expect(state.components.L2.current).toBeCloseTo(0.9, 3);
    expect(state.components.B1.current).toBeCloseTo(1.8, 3);
    expect(state.components.L1.brightness).toBeCloseTo(1, 3);
    expect(state.components.L2.brightness).toBeCloseTo(1, 3);
  });

  it("4. detects a shorted battery (direct wire and closed-switch short)", () => {
    const directRes = simulateCircuit(shortFixture.spec as CircuitSpec);
    expect(directRes.issues.some((i) => i.code === "SHORT_CIRCUIT")).toBe(true);
    expect(directRes.issues[0].severity).toBe("error");
    expect(directRes.issues[0].targetId).toBe("B1");
    expect(Number.isFinite(directRes.frames[0].state.components.B1.current)).toBe(
      true,
    );

    const switchShortSpec: CircuitSpec = {
      components: [
        { id: "B1", type: "battery", voltage: 9 },
        { id: "S1", type: "switch", closed: true },
      ],
      connections: [
        ["B1.+", "S1.a"],
        ["S1.b", "B1.-"],
      ],
    };
    const switchShortRes = simulateCircuit(switchShortSpec);
    expect(
      switchShortRes.issues.some(
        (i) => i.code === "SHORT_CIRCUIT" && i.targetId === "B1",
      ),
    ).toBe(true);
  });

  it("5. detects an open switch (zero current, OPEN_CIRCUIT warning)", () => {
    const res = simulateCircuit(openSwitchFixture.spec as CircuitSpec);
    const state = res.frames[0].state;

    expect(state.components.B1.current).toBeCloseTo(0, 4);
    expect(state.components.L1.voltage).toBeCloseTo(0, 4);
    expect(state.components.L1.current).toBeCloseTo(0, 4);
    expect(state.components.L1.brightness).toBe(0);
    expect(
      res.issues.some(
        (i) =>
          i.code === "OPEN_CIRCUIT" &&
          i.severity === "warning" &&
          i.targetId === "S1",
      ),
    ).toBe(true);

    // Closing the switch via patch op restores current and clears the issue
    const closedSpec = applyCircuitPatch(openSwitchFixture.spec as CircuitSpec, [
      { op: "toggle_switch", id: "S1" },
    ]);
    const closedRes = simulateCircuit(closedSpec);
    expect(closedRes.issues).toEqual([]);
    expect(closedRes.frames[0].state.components.L1.voltage).toBeCloseTo(9, 2);
    expect(closedRes.frames[0].state.components.L1.current).toBeCloseTo(0.9, 2);
  });

  it("6. detects an overvoltage bulb (burns out with OVERVOLTAGE error)", () => {
    const res = simulateCircuit(overvoltageFixture.spec as CircuitSpec);
    const state = res.frames[0].state;

    expect(state.components.L1.voltage).toBeCloseTo(9, 3);
    expect(state.components.L1.burnedOut).toBe(true);
    expect(state.components.L1.brightness).toBe(0);
    expect(
      res.issues.some(
        (i) =>
          i.code === "OVERVOLTAGE" &&
          i.severity === "error" &&
          i.targetId === "L1" &&
          i.params?.ratedVoltage === 6,
      ),
    ).toBe(true);
  });

  it("7. detects a floating disconnected component (FLOATING_NODE)", () => {
    const spec: CircuitSpec = {
      components: [
        { id: "B1", type: "battery", voltage: 9 },
        { id: "L1", type: "bulb", resistance: 10, rated_voltage: 9 },
        { id: "L2", type: "bulb", resistance: 10, rated_voltage: 9 },
      ],
      connections: [
        ["B1.+", "L1.a"],
        ["L1.b", "B1.-"],
      ],
    };
    const res = simulateCircuit(spec);
    expect(
      res.issues.some(
        (i) => i.code === "FLOATING_NODE" && i.targetId === "L2",
      ),
    ).toBe(true);
    // Connected portion still solves accurately
    expect(res.frames[0].state.components.L1.voltage).toBeCloseTo(9, 3);
  });

  it("8. applies circuit patch ops immutably to add a second bulb in series", () => {
    const base = singleBulbFixture.spec as CircuitSpec;
    const patched = applyCircuitPatch(base, [
      {
        op: "add_component",
        component: { id: "L2", type: "bulb", resistance: 10, rated_voltage: 9 },
      },
      { op: "disconnect", from: "L1.b", to: "B1.-" },
      { op: "connect", from: "L1.b", to: "L2.a" },
      { op: "connect", from: "L2.b", to: "B1.-" },
    ]);

    expect(base.components).toHaveLength(2);
    expect(patched.components).toHaveLength(3);

    const res = simulateCircuit(patched);
    expect(res.issues).toEqual([]);
    expect(res.frames[0].state.components.L1.voltage).toBeCloseTo(4.5, 3);
    expect(res.frames[0].state.components.L2.voltage).toBeCloseTo(4.5, 3);
  });
});

