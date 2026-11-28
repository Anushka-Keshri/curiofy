import equationSchemaDoc from "@shared/schemas/equation.json";
import type {
  EquationPatchOp,
  EquationSimState,
  EquationSpec,
} from "@shared/types/equation";
import type { JsonSchema } from "@shared/types/envelope";
import type { SimPlugin } from "../types";
import { applyEquationPatch } from "./patch";
import { simulateEquation } from "./solver";
import { EquationView } from "./View";

export const equationPlugin: SimPlugin<
  EquationSpec,
  EquationSimState,
  EquationPatchOp
> = {
  domain: "equation",
  specSchema: equationSchemaDoc.specSchema as JsonSchema,
  extractionHints: equationSchemaDoc.extractionHints,
  allowedPatchOps: equationSchemaDoc.allowedPatchOps as JsonSchema,
  videoTemplate: equationSchemaDoc.videoTemplate,
  applyPatch: applyEquationPatch,
  simulate: simulateEquation,
  View: EquationView,
};

