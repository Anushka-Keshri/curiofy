import { compile, type EvalFunction } from "mathjs";
import type {
  EquationSimState,
  EquationSpec,
  GraphPoint,
} from "@shared/types/equation";
import type { SimulationIssue, SimulationResult } from "@shared/types/envelope";

const SAMPLE_COUNT = 81;

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/**
 * Deterministic formula evaluator powered by mathjs.
 * Evaluates spec.formula over spec.xRange using current variable values and
 * emits structured issues on syntax errors, invalid ranges, or domain poles.
 */
export function simulateEquation(
  spec: EquationSpec,
): SimulationResult<EquationSimState> {
  const issues: SimulationIssue[] = [];
  const [xMin, xMax] = spec.xRange;

  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
    issues.push({
      code: "INVALID_RANGE",
      severity: "error",
      targetId: spec.xVar,
      params: { xMin, xMax },
    });
    return {
      frames: [
        {
          t: 0,
          state: {
            formula: spec.formula,
            xVar: spec.xVar,
            outputVar: spec.outputVar,
            points: [],
            yMin: 0,
            yMax: 1,
            sampleX: 0,
            sampleY: null,
          },
        },
      ],
      metrics: { validPoints: 0, issueCount: issues.length },
      issues,
    };
  }

  let compiled: EvalFunction;
  try {
    compiled = compile(spec.formula);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Syntax error";
    issues.push({
      code: "INVALID_FORMULA",
      severity: "error",
      params: { formula: spec.formula, message },
    });
    return {
      frames: [
        {
          t: 0,
          state: {
            formula: spec.formula,
            xVar: spec.xVar,
            outputVar: spec.outputVar,
            points: [],
            yMin: 0,
            yMax: 1,
            sampleX: (xMin + xMax) / 2,
            sampleY: null,
          },
        },
      ],
      metrics: { validPoints: 0, issueCount: issues.length },
      issues,
    };
  }

  const baseScope: Record<string, number> = {};
  for (const v of spec.variables) {
    baseScope[v.name] = v.value;
  }

  const points: GraphPoint[] = [];
  let invalidPoints = 0;
  let lastRuntimeErr = "";

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const x = xMin + ((xMax - xMin) * i) / (SAMPLE_COUNT - 1);
    try {
      const raw = compiled.evaluate({ ...baseScope, [spec.xVar]: x });
      const y = typeof raw === "number" ? raw : Number(raw);
      if (Number.isFinite(y)) {
        points.push({ x: round4(x), y: round4(y) });
      } else {
        invalidPoints++;
      }
    } catch (err) {
      invalidPoints++;
      lastRuntimeErr = err instanceof Error ? err.message : String(err);
    }
  }

  if (points.length === 0) {
    issues.push({
      code: "INVALID_FORMULA",
      severity: "error",
      params: {
        formula: spec.formula,
        message: lastRuntimeErr || "Expression produced no finite real values.",
      },
    });
  } else if (invalidPoints > 0) {
    issues.push({
      code: "DOMAIN_ERROR",
      severity: "warning",
      params: { formula: spec.formula, invalidPoints },
    });
  }

  let yMin = 0;
  let yMax = 1;
  if (points.length > 0) {
    yMin = Math.min(...points.map((p) => p.y));
    yMax = Math.max(...points.map((p) => p.y));
    if (Math.abs(yMax - yMin) < 1e-6) {
      yMin -= 1;
      yMax += 1;
    }
  }

  const sampleX = round4((xMin + xMax) / 2);
  let sampleY: number | null = null;
  try {
    const midVal = compiled.evaluate({ ...baseScope, [spec.xVar]: sampleX });
    const num = typeof midVal === "number" ? midVal : Number(midVal);
    if (Number.isFinite(num)) sampleY = round4(num);
  } catch {
    sampleY = null;
  }

  const slider = spec.variables.find((v) => v.name === spec.sliderVar);

  return {
    frames: [
      {
        t: 0,
        state: {
          formula: spec.formula,
          xVar: spec.xVar,
          outputVar: spec.outputVar,
          points,
          yMin: round4(yMin),
          yMax: round4(yMax),
          sampleX,
          sampleY,
        },
      },
    ],
    metrics: {
      yMin: round4(yMin),
      yMax: round4(yMax),
      sampleX,
      sampleY: sampleY ?? "undefined",
      sliderVar: spec.sliderVar,
      sliderValue: slider?.value ?? 0,
      validPoints: points.length,
      issueCount: issues.length,
    },
    issues,
  };
}

