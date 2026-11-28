import wavesSchema from "@shared/schemas/waves.json";
import type { JsonSchema } from "@shared/types/envelope";
import type {
  NumericParamPatchOp,
  WavesFrameState,
  WavesSpec,
} from "@shared/types/stretch";
import type { SimPlugin } from "../types";
import { applyWavesPatch, simulateWaves } from "./solver";
import { WavesView } from "./View";

export const wavesPlugin: SimPlugin<
  WavesSpec,
  WavesFrameState,
  NumericParamPatchOp<keyof WavesSpec>
> = {
  domain: "waves",
  specSchema: wavesSchema.specSchema as JsonSchema,
  extractionHints: wavesSchema.extractionHints,
  allowedPatchOps: wavesSchema.allowedPatchOps as JsonSchema,
  videoTemplate: wavesSchema.videoTemplate,
  applyPatch: applyWavesPatch,
  simulate: simulateWaves,
  View: WavesView,
};

