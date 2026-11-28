import pendulumSchemaDoc from "@shared/schemas/pendulum.json";
import type { JsonSchema } from "@shared/types/envelope";
import type {
  PendulumFrameState,
  PendulumPatchOp,
  PendulumSpec,
} from "@shared/types/pendulum";
import type { SimPlugin } from "../types";
import { applyPendulumPatch } from "./patch";
import { simulatePendulum } from "./solver";
import { PendulumView } from "./View";

export const pendulumPlugin: SimPlugin<
  PendulumSpec,
  PendulumFrameState,
  PendulumPatchOp
> = {
  domain: "pendulum",
  specSchema: pendulumSchemaDoc.specSchema as JsonSchema,
  extractionHints: pendulumSchemaDoc.extractionHints,
  allowedPatchOps: pendulumSchemaDoc.allowedPatchOps as JsonSchema,
  videoTemplate: pendulumSchemaDoc.videoTemplate,
  applyPatch: applyPendulumPatch,
  simulate: simulatePendulum,
  View: PendulumView,
};

