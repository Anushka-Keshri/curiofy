import { describe, expect, it } from "vitest";
import ohmsLaw from "@shared/fixtures/equation-ohms-law.json";
import kinematics from "@shared/fixtures/equation-kinematics.json";
import type { EquationSpec } from "@shared/types/equation";
import { getPlugin, listDomains } from "../../index";
import { applyEquationPatch } from "../patch";
import { simulateEquation } from "../solver";

describe("Equation plugin", () => {
  it("registers cleanly in the shared plugin registry alongside circuit", () => {
    expect(listDomains()).toContain("circuit");
    expect(listDomains()).toContain("equation");
    const plugin = getPlugin("equation");
    expect(plugin?.videoTemplate).toBe("equation_sweep");
  });

  it("evaluates Ohm's Law accurately and reacts to set_param + change_formula patches", () => {
    const base = ohmsLaw.spec as EquationSpec;
    const res = simulateEquation(base);
    expect(res.issues).toEqual([]);
    // Midpoint V = 6V, R = 10 Ohm -> I = 0.6 A
    expect(res.frames[0].state.sampleX).toBeCloseTo(6, 3);
    expect(res.frames[0].state.sampleY).toBeCloseTo(0.6, 3);

    const doubledR = applyEquationPatch(base, [
      { op: "set_param", name: "R", value: 20 },
    ]);
    const res2 = simulateEquation(doubledR);
    expect(res2.frames[0].state.sampleY).toBeCloseTo(0.3, 3);

    const powerSpec = applyEquationPatch(base, [
      { op: "change_formula", formula: "V^2 / R", outputVar: "P" },
    ]);
    const resPower = simulateEquation(powerSpec);
    // Midpoint V = 6V, R = 10 Ohm -> P = 36 / 10 = 3.6 W
    expect(resPower.frames[0].state.sampleY).toBeCloseTo(3.6, 3);
  });

  it("evaluates nonlinear kinematics formula", () => {
    const res = simulateEquation(kinematics.spec as EquationSpec);
    expect(res.issues).toEqual([]);
    // At t = 5s, v0 = 2, a = 9.8 -> d = 2*5 + 0.5*9.8*25 = 132.5 m
    expect(res.frames[0].state.sampleX).toBeCloseTo(5, 3);
    expect(res.frames[0].state.sampleY).toBeCloseTo(132.5, 2);
  });

  it("reports INVALID_FORMULA on syntax errors and DOMAIN_ERROR on poles", () => {
    const badSpec: EquationSpec = {
      ...(ohmsLaw.spec as EquationSpec),
      formula: "V / * R",
    };
    const badRes = simulateEquation(badSpec);
    expect(badRes.issues.some((i) => i.code === "INVALID_FORMULA")).toBe(true);

    const poleSpec: EquationSpec = {
      formula: "1 / x",
      outputVar: "y",
      xVar: "x",
      xRange: [-4, 4],
      sliderVar: "k",
      variables: [{ name: "k", value: 1, min: 1, max: 5 }],
    };
    const poleRes = simulateEquation(poleSpec);
    expect(poleRes.issues.some((i) => i.code === "DOMAIN_ERROR")).toBe(true);
    expect(poleRes.frames[0].state.points.length).toBeGreaterThan(70);
  });
});

