import singleBulb from "@shared/fixtures/circuit-single-bulb.json";
import series from "@shared/fixtures/circuit-series.json";
import parallel from "@shared/fixtures/circuit-parallel.json";
import shortCircuit from "@shared/fixtures/circuit-short.json";
import openSwitch from "@shared/fixtures/circuit-open-switch.json";
import overvoltage from "@shared/fixtures/circuit-overvoltage.json";
import ohmsLaw from "@shared/fixtures/equation-ohms-law.json";
import kinematics from "@shared/fixtures/equation-kinematics.json";
import pendulumSimple from "@shared/fixtures/pendulum-simple.json";
import genericFoodWeb from "@shared/fixtures/generic-food-web.json";
import genericRayDiagram from "@shared/fixtures/generic-ray-diagram.json";
import projectileLaunch from "@shared/fixtures/projectile-launch.json";
import ecosystemLV from "@shared/fixtures/ecosystem-lotka-volterra.json";
import wavesSuper from "@shared/fixtures/waves-superposition.json";
import type { DomainId, Envelope } from "@shared/types/envelope";

export const FIXTURES: Record<string, Envelope> = {
  "circuit-single-bulb": singleBulb as Envelope,
  "circuit-series": series as Envelope,
  "circuit-parallel": parallel as Envelope,
  "circuit-short": shortCircuit as Envelope,
  "circuit-open-switch": openSwitch as Envelope,
  "circuit-overvoltage": overvoltage as Envelope,
  "equation-ohms-law": ohmsLaw as Envelope,
  "equation-kinematics": kinematics as Envelope,
  "pendulum-simple": pendulumSimple as Envelope,
  "projectile-launch": projectileLaunch as Envelope,
  "ecosystem-lotka-volterra": ecosystemLV as Envelope,
  "waves-superposition": wavesSuper as Envelope,
  "generic-food-web": genericFoodWeb as Envelope,
  "generic-ray-diagram": genericRayDiagram as Envelope,
};

export function cloneEnvelope(env: Envelope): Envelope {
  return JSON.parse(JSON.stringify(env)) as Envelope;
}

export function defaultFixtureForDomain(domain: DomainId): Envelope {
  const match = Object.values(FIXTURES).find((f) => f.domain === domain);
  if (match) return cloneEnvelope(match);
  return {
    domain,
    title: `${domain} simulation`,
    summary: `Switched to ${domain} domain.`,
    spec: {},
    uncertain: [],
    assumptions: [],
  };
}

