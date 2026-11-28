import ecosystemSchema from "@shared/schemas/ecosystem.json";
import type { JsonSchema } from "@shared/types/envelope";
import type {
  EcosystemFrameState,
  EcosystemSpec,
  NumericParamPatchOp,
} from "@shared/types/stretch";
import type { SimPlugin } from "../types";
import { applyEcosystemPatch, simulateEcosystem } from "./solver";
import { EcosystemView } from "./View";

export const ecosystemPlugin: SimPlugin<
  EcosystemSpec,
  EcosystemFrameState,
  NumericParamPatchOp<keyof EcosystemSpec>
> = {
  domain: "ecosystem",
  specSchema: ecosystemSchema.specSchema as JsonSchema,
  extractionHints: ecosystemSchema.extractionHints,
  allowedPatchOps: ecosystemSchema.allowedPatchOps as JsonSchema,
  videoTemplate: ecosystemSchema.videoTemplate,
  applyPatch: applyEcosystemPatch,
  simulate: simulateEcosystem,
  View: EcosystemView,
};

