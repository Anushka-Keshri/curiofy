import type { EquationPatchOp, EquationSpec } from "@shared/types/equation";

/**
 * Purely applies set_param and change_formula patch ops to an EquationSpec.
 */
export function applyEquationPatch(
  spec: EquationSpec,
  ops: EquationPatchOp[],
): EquationSpec {
  let next: EquationSpec = {
    ...spec,
    xRange: [spec.xRange[0], spec.xRange[1]],
    variables: spec.variables.map((v) => ({ ...v })),
  };

  for (const op of ops) {
    if (op.op === "set_param") {
      const idx = next.variables.findIndex((v) => v.name === op.name);
      if (idx >= 0) {
        const current = next.variables[idx];
        // Expand slider bounds automatically if a student asks for an out-of-range value
        next.variables[idx] = {
          ...current,
          value: op.value,
          min: Math.min(current.min, op.value),
          max: Math.max(current.max, op.value),
        };
      } else {
        next.variables.push({
          name: op.name,
          value: op.value,
          min: Math.min(0, op.value * 2),
          max: Math.max(10, Math.abs(op.value) * 2),
        });
      }
    } else if (op.op === "change_formula") {
      next = {
        ...next,
        formula: op.formula,
        ...(op.outputVar ? { outputVar: op.outputVar } : {}),
        ...(op.xVar ? { xVar: op.xVar } : {}),
        ...(op.xRange ? { xRange: [op.xRange[0], op.xRange[1]] } : {}),
        ...(op.sliderVar ? { sliderVar: op.sliderVar } : {}),
        ...(op.variables
          ? { variables: op.variables.map((v) => ({ ...v })) }
          : {}),
      };
    }
  }

  return next;
}

