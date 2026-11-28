import type {
  SimulationFrame,
  SimulationIssue,
  SimulationResult,
} from "@shared/types/envelope";
import type {
  NumericParamPatchOp,
  ProjectileFrameState,
  ProjectileSpec,
} from "@shared/types/stretch";

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

export function applyProjectilePatch(
  spec: ProjectileSpec,
  ops: NumericParamPatchOp<keyof ProjectileSpec>[],
): ProjectileSpec {
  const next = { ...spec };
  for (const op of ops) {
    if (op.op === "set_param" && Number.isFinite(op.value)) {
      next[op.name] = op.value;
    }
  }
  return next;
}

/** Deterministic RK4 2D projectile solver with optional linear air drag. */
export function simulateProjectile(
  spec: ProjectileSpec,
): SimulationResult<ProjectileFrameState> {
  const issues: SimulationIssue[] = [];
  if (spec.initial_speed < 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "initial_speed", params: { value: spec.initial_speed, requirement: "initial_speed >= 0" } });
  }
  if (spec.gravity <= 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "gravity", params: { value: spec.gravity, requirement: "gravity > 0" } });
  }
  if (spec.initial_height < 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "initial_height", params: { value: spec.initial_height, requirement: "initial_height >= 0" } });
  }
  if (spec.drag < 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "drag", params: { value: spec.drag, requirement: "drag >= 0" } });
  }
  if (issues.length > 0) {
    return {
      frames: [{ t: 0, state: { x: 0, y: 0, vx: 0, vy: 0, speed: 0 } }],
      metrics: { issueCount: issues.length },
      issues,
    };
  }

  const rad = (spec.launch_angle_deg * Math.PI) / 180;
  let x = 0;
  let y = spec.initial_height;
  let vx = spec.initial_speed * Math.cos(rad);
  let vy = spec.initial_speed * Math.sin(rad);
  let t = 0;
  const g = spec.gravity;
  const k = spec.drag;
  const dt = 0.01;
  const maxSteps = 10000;

  const raw: SimulationFrame<ProjectileFrameState>[] = [
    { t: 0, state: { x: 0, y: round4(y), vx: round4(vx), vy: round4(vy), speed: round4(spec.initial_speed) } },
  ];
  let maxH = y;

  for (let step = 1; step <= maxSteps; step++) {
    const px = x;
    const py = y;
    const pt = t;
    const ax = (u: number) => -k * u;
    const ay = (v: number) => -g - k * v;

    const k1x = vx, k1y = vy, k1vx = ax(vx), k1vy = ay(vy);
    const k2x = vx + 0.5 * dt * k1vx, k2y = vy + 0.5 * dt * k1vy;
    const k2vx = ax(k2x), k2vy = ay(k2y);
    const k3x = vx + 0.5 * dt * k2vx, k3y = vy + 0.5 * dt * k2vy;
    const k3vx = ax(k3x), k3vy = ay(k3y);
    const k4x = vx + dt * k3vx, k4y = vy + dt * k3vy;
    const k4vx = ax(k4x), k4vy = ay(k4y);

    x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    vx += (dt / 6) * (k1vx + 2 * k2vx + 2 * k3vx + k4vx);
    vy += (dt / 6) * (k1vy + 2 * k2vy + 2 * k3vy + k4vy);
    t = step * dt;

    if (y > maxH) maxH = y;

    // Linearly interpolate exact ground impact y = 0
    if (y <= 0 && step > 1) {
      const frac = py / Math.max(1e-9, py - y);
      const hitX = px + frac * (x - px);
      const hitT = pt + frac * dt;
      raw.push({
        t: round4(hitT),
        state: { x: round4(hitX), y: 0, vx: round4(vx), vy: round4(vy), speed: round4(Math.hypot(vx, vy)) },
      });
      break;
    }

    raw.push({
      t: round4(t),
      state: { x: round4(x), y: round4(y), vx: round4(vx), vy: round4(vy), speed: round4(Math.hypot(vx, vy)) },
    });
  }

  const stride = Math.max(1, Math.floor(raw.length / 160));
  const frames = raw.filter((_, i) => i % stride === 0 || i === raw.length - 1);
  const last = frames[frames.length - 1];

  return {
    frames,
    metrics: {
      rangeM: last.state.x,
      maxHeightM: round4(maxH),
      flightTimeS: last.t,
      issueCount: 0,
    },
    issues,
  };
}

