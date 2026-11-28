import type {
  SimulationFrame,
  SimulationIssue,
  SimulationResult,
} from "@shared/types/envelope";
import type {
  EcosystemFrameState,
  EcosystemSpec,
  NumericParamPatchOp,
} from "@shared/types/stretch";

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

export function applyEcosystemPatch(
  spec: EcosystemSpec,
  ops: NumericParamPatchOp<keyof EcosystemSpec>[],
): EcosystemSpec {
  const next = { ...spec };
  for (const op of ops) {
    if (op.op === "set_param" && Number.isFinite(op.value)) {
      next[op.name] = op.value;
    }
  }
  return next;
}

/** Deterministic RK4 Lotka-Volterra predator-prey integrator. */
export function simulateEcosystem(
  spec: EcosystemSpec,
): SimulationResult<EcosystemFrameState> {
  const issues: SimulationIssue[] = [];
  for (const [k, v] of [
    ["alpha", spec.alpha],
    ["beta", spec.beta],
    ["gamma", spec.gamma],
    ["delta", spec.delta],
  ] as const) {
    if (!Number.isFinite(v) || v <= 0) {
      issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: k, params: { value: v, requirement: `${k} > 0` } });
    }
  }
  if (spec.prey_initial < 0 || spec.predator_initial < 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "prey_initial", params: { requirement: "populations >= 0" } });
  }
  if (issues.length > 0) {
    return {
      frames: [{ t: 0, state: { prey: 0, predator: 0 } }],
      metrics: { issueCount: issues.length },
      issues,
    };
  }

  const { alpha, beta, gamma, delta } = spec;
  const duration = Math.min(120, Math.max(2, spec.duration ?? 30));
  const dt = 0.02;
  const steps = Math.ceil(duration / dt);
  const stride = Math.max(1, Math.floor(steps / 200));

  let r = spec.prey_initial;
  let f = spec.predator_initial;
  const dR = (R: number, F: number) => alpha * R - beta * R * F;
  const dF = (R: number, F: number) => delta * beta * R * F - gamma * F;

  const frames: SimulationFrame<EcosystemFrameState>[] = [
    { t: 0, state: { prey: round4(r), predator: round4(f) } },
  ];
  let minPrey = r, maxPrey = r, minPred = f, maxPred = f;

  for (let i = 1; i <= steps; i++) {
    const k1r = dR(r, f), k1f = dF(r, f);
    const k2r = dR(r + 0.5 * dt * k1r, f + 0.5 * dt * k1f);
    const k2f = dF(r + 0.5 * dt * k1r, f + 0.5 * dt * k1f);
    const k3r = dR(r + 0.5 * dt * k2r, f + 0.5 * dt * k2f);
    const k3f = dF(r + 0.5 * dt * k2r, f + 0.5 * dt * k2f);
    const k4r = dR(r + dt * k3r, f + dt * k3f);
    const k4f = dF(r + dt * k3r, f + dt * k3f);

    r = Math.max(0, r + (dt / 6) * (k1r + 2 * k2r + 2 * k3r + k4r));
    f = Math.max(0, f + (dt / 6) * (k1f + 2 * k2f + 2 * k3f + k4f));

    if (r < minPrey) minPrey = r;
    if (r > maxPrey) maxPrey = r;
    if (f < minPred) minPred = f;
    if (f > maxPred) maxPred = f;

    if (i % stride === 0 || i === steps) {
      frames.push({ t: round4(i * dt), state: { prey: round4(r), predator: round4(f) } });
    }
  }

  if (minPrey < 1.0 && spec.prey_initial >= 1) {
    issues.push({ code: "EXTINCTION_RISK", severity: "warning", targetId: "prey", params: { minPrey: round4(minPrey) } });
  }
  if (minPred < 1.0 && spec.predator_initial >= 1) {
    issues.push({ code: "EXTINCTION_RISK", severity: "warning", targetId: "predator", params: { minPredator: round4(minPred) } });
  }

  return {
    frames,
    metrics: {
      equilibriumPrey: round4(gamma / (delta * beta)),
      equilibriumPredator: round4(alpha / beta),
      peakPrey: round4(maxPrey),
      peakPredator: round4(maxPred),
      minPrey: round4(minPrey),
      minPredator: round4(minPred),
      issueCount: issues.length,
    },
    issues,
  };
}

