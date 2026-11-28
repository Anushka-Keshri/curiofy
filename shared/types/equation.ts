/**
 * Equation domain types: interactive mathjs formula graph with slider variables.
 */

export interface EquationVariable {
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label?: string;
}

export interface EquationSpec {
  /** Right-hand-side mathjs expression, e.g. "V / R" or "v0 * t + 0.5 * a * t^2". */
  formula: string;
  /** Dependent Y-axis variable name, e.g. "I" or "d". */
  outputVar: string;
  outputUnit?: string;
  /** Independent X-axis variable name, e.g. "V" or "t". */
  xVar: string;
  xRange: [number, number];
  xUnit?: string;
  /** Primary interactive slider variable (must match one entry in variables). */
  sliderVar: string;
  variables: EquationVariable[];
}

export type EquationPatchOp =
  | { op: "set_param"; name: string; value: number }
  | {
      op: "change_formula";
      formula: string;
      outputVar?: string;
      xVar?: string;
      xRange?: [number, number];
      sliderVar?: string;
      variables?: EquationVariable[];
    };

export interface GraphPoint {
  x: number;
  y: number;
}

export interface EquationSimState {
  formula: string;
  xVar: string;
  outputVar: string;
  points: GraphPoint[];
  yMin: number;
  yMax: number;
  /** Value at x midpoint for quick readout and /api/explain grounding. */
  sampleX: number;
  sampleY: number | null;
}

