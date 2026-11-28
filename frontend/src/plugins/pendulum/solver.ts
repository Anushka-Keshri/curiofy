import type {
  PendulumFrameState,
  PendulumSpec,
} from "@shared/types/pendulum";
import type {
  SimulationFrame,
  SimulationIssue,
  SimulationResult,
} from "@shared/types/envelope";

/** Relative energy drift above 1% on an undamped, undriven pendulum flags a warning. */
const ENERGY_DRIFT_WARN_TOL = 0.01;
const MAX_OUTPUT_FRAMES = 240;

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function energies(
  theta: number,
  omega: number,
  m: number,
  g: number,
  L: number,
): { k: number; u: number; e: number } {
  const v = L * omega;
  const k = 0.5 * m * v * v;
  const u = m * g * L * (1 - Math.cos(theta));
  return { k, u, e: k + u };
}

function validateSpec(spec: PendulumSpec): SimulationIssue[] {
  const issues: SimulationIssue[] = [];
  if (!Number.isFinite(spec.length) || spec.length <= 0 || spec.length > 1000) {
    issues.push({
      code: "UNREALISTIC_PARAMETER",
      severity: "error",
      targetId: "length",
      params: { parameter: "length", value: spec.length, requirement: "0 < length <= 1000 m" },
    });
  }
  if (!Number.isFinite(spec.mass) || spec.mass <= 0 || spec.mass > 10000) {
    issues.push({
      code: "UNREALISTIC_PARAMETER",
      severity: "error",
      targetId: "mass",
      params: { parameter: "mass", value: spec.mass, requirement: "0 < mass <= 10000 kg" },
    });
  }
  if (!Number.isFinite(spec.gravity) || spec.gravity <= 0 || spec.gravity > 500) {
    issues.push({
      code: "UNREALISTIC_PARAMETER",
      severity: "error",
      targetId: "gravity",
      params: { parameter: "gravity", value: spec.gravity, requirement: "0 < gravity <= 500 m/s^2" },
    });
  }
  if (!Number.isFinite(spec.damping) || spec.damping < 0) {
    issues.push({
      code: "UNREALISTIC_PARAMETER",
      severity: "error",
      targetId: "damping",
      params: { parameter: "damping", value: spec.damping, requirement: "damping >= 0" },
    });
  }
  const duration = spec.duration ?? 10;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 120) {
    issues.push({
      code: "UNREALISTIC_PARAMETER",
      severity: "error",
      targetId: "duration",
      params: { parameter: "duration", value: duration, requirement: "0 < duration <= 120 s" },
    });
  }
  return issues;
}

/**
 * Nonlinear pendulum integrator using 4th-order Runge-Kutta (RK4).
 * Uses the exact sin(theta) restoring torque (never the small-angle approximation):
 *   d(theta)/dt = omega
 *   d(omega)/dt = -(g/L) * sin(theta) - damping * omega + A * cos(W * t)
 */
export function simulatePendulum(
  spec: PendulumSpec,
): SimulationResult<PendulumFrameState> {
  const issues = validateSpec(spec);
  if (issues.length > 0) {
    return {
      frames: [
        {
          t: 0,
          state: {
            angleRad: 0,
            angleDeg: 0,
            omega: 0,
            kineticJ: 0,
            potentialJ: 0,
            totalEnergyJ: 0,
          },
        },
      ],
      metrics: { issueCount: issues.length },
      issues,
    };
  }

  const L = spec.length;
  const m = spec.mass;
  const g = spec.gravity;
  const b = spec.damping;
  const driveAmp = spec.driving_amplitude ?? 0;
  const driveFreq = spec.driving_frequency ?? 0;
  const duration = spec.duration ?? 10;

  // Choose an RK4 step small enough relative to the natural timescale sqrt(L/g).
  const naturalScale = Math.sqrt(L / g);
  const dt = Math.min(0.01, Math.max(0.001, naturalScale / 50));
  const totalSteps = Math.min(20000, Math.max(10, Math.ceil(duration / dt)));
  const stride = Math.max(1, Math.floor(totalSteps / MAX_OUTPUT_FRAMES));

  const accel = (theta: number, omega: number, t: number): number => {
    const drive = driveAmp !== 0 ? driveAmp * Math.cos(driveFreq * t) : 0;
    return -(g / L) * Math.sin(theta) - b * omega + drive;
  };

  let theta = (spec.initial_angle_deg * Math.PI) / 180;
  let omega = spec.initial_omega ?? 0;
  let t = 0;

  const initialE = energies(theta, omega, m, g, L).e;
  let maxRelDrift = 0;
  let maxAbsAngleDeg = Math.abs(spec.initial_angle_deg);

  const frames: SimulationFrame<PendulumFrameState>[] = [];
  const upwardCrossings: number[] = [];

  const pushFrame = (time: number, th: number, om: number) => {
    const { k, u, e } = energies(th, om, m, g, L);
    frames.push({
      t: round4(time),
      state: {
        angleRad: round4(th),
        angleDeg: round4((th * 180) / Math.PI),
        omega: round4(om),
        kineticJ: round4(k),
        potentialJ: round4(u),
        totalEnergyJ: round4(e),
      },
    });
  };

  pushFrame(0, theta, omega);

  for (let step = 1; step <= totalSteps; step++) {
    const prevTheta = theta;
    const prevT = t;

    // Standard 4th-order Runge-Kutta stage slopes
    const k1Th = omega;
    const k1Om = accel(theta, omega, t);

    const k2Th = omega + 0.5 * dt * k1Om;
    const k2Om = accel(theta + 0.5 * dt * k1Th, k2Th, t + 0.5 * dt);

    const k3Th = omega + 0.5 * dt * k2Om;
    const k3Om = accel(theta + 0.5 * dt * k2Th, k3Th, t + 0.5 * dt);

    const k4Th = omega + dt * k3Om;
    const k4Om = accel(theta + dt * k3Th, k4Th, t + dt);

    theta += (dt / 6) * (k1Th + 2 * k2Th + 2 * k3Th + k4Th);
    omega += (dt / 6) * (k1Om + 2 * k2Om + 2 * k3Om + k4Om);
    t = step * dt;

    // Linearly interpolate upward zero crossings to measure exact nonlinear period
    if (prevTheta < 0 && theta >= 0) {
      const frac = -prevTheta / (theta - prevTheta);
      upwardCrossings.push(prevT + frac * dt);
    }

    const absDeg = Math.abs((theta * 180) / Math.PI);
    if (absDeg > maxAbsAngleDeg) maxAbsAngleDeg = absDeg;

    if (b === 0 && driveAmp === 0 && initialE > 1e-9) {
      const eNow = energies(theta, omega, m, g, L).e;
      const rel = Math.abs(eNow - initialE) / initialE;
      if (rel > maxRelDrift) maxRelDrift = rel;
    }

    if (step % stride === 0 || step === totalSteps) {
      pushFrame(t, theta, omega);
    }
  }

  if (b === 0 && driveAmp === 0 && maxRelDrift > ENERGY_DRIFT_WARN_TOL) {
    issues.push({
      code: "ENERGY_DRIFT",
      severity: "warning",
      params: {
        maxRelativeDrift: round4(maxRelDrift),
        initialEnergyJ: round4(initialE),
      },
    });
  }

  const theoreticalSmallAnglePeriodS = 2 * Math.PI * Math.sqrt(L / g);
  let measuredPeriodS: number | null = null;
  if (upwardCrossings.length >= 2) {
    const spans: number[] = [];
    for (let i = 1; i < upwardCrossings.length; i++) {
      spans.push(upwardCrossings[i] - upwardCrossings[i - 1]);
    }
    measuredPeriodS =
      spans.reduce((acc, v) => acc + v, 0) / spans.length;
  }

  return {
    frames,
    metrics: {
      theoreticalSmallAnglePeriodS: round4(theoreticalSmallAnglePeriodS),
      measuredPeriodS: measuredPeriodS !== null ? round4(measuredPeriodS) : "n/a",
      initialEnergyJ: round4(initialE),
      finalEnergyJ: frames[frames.length - 1].state.totalEnergyJ,
      maxEnergyDriftPct: round4(maxRelDrift * 100),
      maxAngleDeg: round4(maxAbsAngleDeg),
      issueCount: issues.length,
    },
    issues,
  };
}

