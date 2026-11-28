import { describe, expect, it } from "vitest";
import projectileFixture from "@shared/fixtures/projectile-launch.json";
import ecosystemFixture from "@shared/fixtures/ecosystem-lotka-volterra.json";
import wavesFixture from "@shared/fixtures/waves-superposition.json";
import type {
  EcosystemSpec,
  ProjectileSpec,
  WavesSpec,
} from "@shared/types/stretch";
import { getPlugin, listDomains } from "../index";
import { simulateEcosystem } from "../ecosystem/solver";
import { simulateProjectile } from "../projectile/solver";
import { simulateWaves } from "../waves/solver";

describe("Stretch plugins (projectile, ecosystem, waves)", () => {
  it("registers all 6 built-in plugins in the shared registry", () => {
    expect(listDomains()).toEqual(
      expect.arrayContaining([
        "circuit",
        "equation",
        "pendulum",
        "projectile",
        "ecosystem",
        "waves",
      ]),
    );
    expect(getPlugin("ecosystem")?.videoTemplate).toBe("population_curve");
  });

  it("projectile RK4 matches analytic range v0^2*sin(2*theta)/g without drag", () => {
    const spec = projectileFixture.spec as ProjectileSpec;
    const res = simulateProjectile(spec);
    expect(res.issues).toEqual([]);
    const expectedRange =
      (spec.initial_speed * spec.initial_speed * Math.sin(Math.PI / 2)) / spec.gravity;
    const actualRange = Number(res.metrics.rangeM);
    expect(Math.abs(actualRange - expectedRange) / expectedRange).toBeLessThan(0.005);

    // Air drag reduces range
    const dragged = simulateProjectile({ ...spec, drag: 0.25 });
    expect(Number(dragged.metrics.rangeM)).toBeLessThan(actualRange);
  });

  it("ecosystem Lotka-Volterra stays constant at equilibrium and oscillates off-equilibrium", () => {
    const spec = ecosystemFixture.spec as EcosystemSpec;
    const res = simulateEcosystem(spec);
    expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(Number(res.metrics.peakPrey)).toBeGreaterThan(spec.prey_initial);

    // Equilibrium: R* = gamma / (delta * beta), F* = alpha / beta
    const eqR = spec.gamma / (spec.delta * spec.beta);
    const eqF = spec.alpha / spec.beta;
    const eqRes = simulateEcosystem({
      ...spec,
      prey_initial: eqR,
      predator_initial: eqF,
    });
    for (const frame of eqRes.frames) {
      expect(frame.state.prey).toBeCloseTo(eqR, 2);
      expect(frame.state.predator).toBeCloseTo(eqF, 2);
    }
  });

  it("waves plugin computes v = f * lambda and destructive interference when phase = 180 deg", () => {
    const spec = wavesFixture.spec as WavesSpec;
    const res = simulateWaves(spec);
    expect(res.issues).toEqual([]);
    expect(Number(res.metrics.waveSpeed)).toBeCloseTo(
      spec.frequency * spec.wavelength,
      3,
    );

    // Identical waves 180° out of phase cancel identically to 0
    const destructive = simulateWaves({
      amplitude: 1.0,
      frequency: 1.0,
      wavelength: 4.0,
      phase_deg: 180,
      second_amplitude: 1.0,
      second_frequency: 1.0,
      second_wavelength: 4.0,
    });
    expect(Number(destructive.metrics.maxDisplacement)).toBeCloseTo(0, 3);
  });
});

