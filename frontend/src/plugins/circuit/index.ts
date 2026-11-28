import circuitSchemaDoc from "@shared/schemas/circuit.json";
import type {
  CircuitPatchOp,
  CircuitSimState,
  CircuitSpec,
} from "@shared/types/circuit";
import type { JsonSchema } from "@shared/types/envelope";
import type { SimPlugin } from "../types";
import { applyCircuitPatch } from "./patch";
import { simulateCircuit } from "./solver";
import { CircuitView } from "./View";

export const circuitPlugin: SimPlugin<
  CircuitSpec,
  CircuitSimState,
  CircuitPatchOp
> = {
  domain: "circuit",
  specSchema: circuitSchemaDoc.specSchema as JsonSchema,
  extractionHints: circuitSchemaDoc.extractionHints,
  allowedPatchOps: circuitSchemaDoc.allowedPatchOps as JsonSchema,
  videoTemplate: circuitSchemaDoc.videoTemplate,
  applyPatch: applyCircuitPatch,
  simulate: simulateCircuit,
  View: CircuitView,
};

