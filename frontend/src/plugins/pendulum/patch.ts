import type { PendulumPatchOp, PendulumSpec } from "@shared/types/pendulum";

/** Purely applies set_param patch ops to a PendulumSpec without mutating input. */
export function applyPendulumPatch(
  spec: PendulumSpec,
  ops: PendulumPatchOp[],
): PendulumSpec {
  const next: PendulumSpec = { ...spec };
  for (const op of ops) {
    if (op.op === "set_param" && Number.isFinite(op.value)) {
      next[op.name] = op.value;
    }
  }
  return next;
}

