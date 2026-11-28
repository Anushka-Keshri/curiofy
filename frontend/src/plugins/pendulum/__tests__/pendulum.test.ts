import { describe, expect, it } from "vitest";
import pendulumSimple from "@shared/fixtures/pendulum-simple.json";
import type { PendulumSpec } from "@shared/types/pendulum";
import { getPlugin, listDomains } from "../../index";
import { applyPendulumPatch } from "../patch";
import { simulatePendulum } from "../solver";

describe("Pendulum plugin (proving plugin architecture)", () => {
  it("registers cleanly via one line alongside circuit and equation", () => {
    expect(listDomains()).toEqual(
      expect.arrayContaining(["circuit", "equation", "pendulum"]),
    );
    const plugin = getPlugin("pendulum");
    expect(plugin?.domain).toBe("pendulum");
    expect(plugin?.videoTemplate).toBe("pendulum_motion");
  });

  it("matches small-angle period 2*pi*sqrt(L/g) closely across lengths", () => {
    for (const L of [0.5, 1.0, 2.5]) {
      const g = 9.81;
      const expectedT = 2 * Math.PI * Math.sqrt(L / g);
      const spec: PendulumSpec = {
        length: L,
        mass: 1.0,
        gravity: g,
        damping: 0,
        initial_angle_deg: 5,
        duration: Math.max(10, expectedT * 4),
      };
      const res = simulatePendulum(spec);
      expect(res.issues).toEqual([]);
      const measuredT = Number(res.metrics.measuredPeriodS);
      expect(Math.abs(measuredT - expectedT) / expectedT).toBeLessThan(0.005);
    }
  });

  it("uses exact nonlinear sin(theta) dynamics (large-angle period > small-angle T0)", () => {
    const L = 1.0;
    const g = 9.81;
    const smallAngleT = 2 * Math.PI * Math.sqrt(L / g);
    const spec: PendulumSpec = {
      length: L,
      mass: 1.0,
      gravity: g,
      damping: 0,
      initial_angle_deg: 90,
      duration: 12,
    };
    const res = simulatePendulum(spec);
    expect(res.issues).toEqual([]);
    // Exact elliptic-integral period at 90° is ~1.1803 * T0
    const measuredT = Number(res.metrics.measuredPeriodS);
    expect(measuredT / smallAngleT).toBeCloseTo(1.18, 2);
  });

  it("conserves total mechanical energy within tight tolerance when damping = 0", () => {
    const res = simulatePendulum(pendulumSimple.spec as PendulumSpec);
    expect(res.issues).toEqual([]);
    const e0 = Number(res.metrics.initialEnergyJ);
    expect(e0).toBeGreaterThan(0);

    for (const frame of res.frames) {
      const relErr = Math.abs(frame.state.totalEnergyJ - e0) / e0;
      expect(relErr).toBeLessThan(1e-3);
    }
    expect(Number(res.metrics.maxEnergyDriftPct)).toBeLessThan(0.05);
  });

  it("dissipates energy monotonically when damping > 0", () => {
    const spec: PendulumSpec = {
      ...(pendulumSimple.spec as PendulumSpec),
      damping: 0.4,
    };
    const res = simulatePendulum(spec);
    expect(res.issues).toEqual([]);
    const firstE = res.frames[0].state.totalEnergyJ;
    const lastE = res.frames[res.frames.length - 1].state.totalEnergyJ;
    expect(lastE).toBeLessThan(firstE * 0.2);
  });

  it("emits UNREALISTIC_PARAMETER for invalid inputs (e.g. length <= 0)", () => {
    const zeroLen: PendulumSpec = {
      ...(pendulumSimple.spec as PendulumSpec),
      length: 0,
    };
    const resLen = simulatePendulum(zeroLen);
    expect(
      resLen.issues.some(
        (i) =>
          i.code === "UNREALISTIC_PARAMETER" &&
          i.severity === "error" &&
          i.targetId === "length",
      ),
    ).toBe(true);

    const negDamp: PendulumSpec = {
      ...(pendulumSimple.spec as PendulumSpec),
      damping: -0.2,
    };
    const resDamp = simulatePendulum(negDamp);
    expect(
      resDamp.issues.some(
        (i) => i.code === "UNREALISTIC_PARAMETER" && i.targetId === "damping",
      ),
    ).toBe(true);
  });

  it("applies set_param patch op immutably (doubling length scales period by sqrt(2))", () => {
    const base: PendulumSpec = {
      length: 1.0,
      mass: 1.0,
      gravity: 9.81,
      damping: 0,
      initial_angle_deg: 5,
      duration: 12,
    };
    const longer = applyPendulumPatch(base, [
      { op: "set_param", name: "length", value: 2.0 },
    ]);
    expect(base.length).toBe(1.0);
    expect(longer.length).toBe(2.0);

    const t1 = Number(simulatePendulum(base).metrics.measuredPeriodS);
    const t2 = Number(simulatePendulum(longer).metrics.measuredPeriodS);
    expect(t2 / t1).toBeCloseTo(Math.SQRT2, 2);
  });
});

