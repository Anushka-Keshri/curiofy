import projectileSchema from "@shared/schemas/projectile.json";
import type { JsonSchema } from "@shared/types/envelope";
import type {
  NumericParamPatchOp,
  ProjectileFrameState,
  ProjectileSpec,
} from "@shared/types/stretch";
import type { SimPlugin } from "../types";
import { applyProjectilePatch, simulateProjectile } from "./solver";
import { ProjectileView } from "./View";

export const projectilePlugin: SimPlugin<
  ProjectileSpec,
  ProjectileFrameState,
  NumericParamPatchOp<keyof ProjectileSpec>
> = {
  domain: "projectile",
  specSchema: projectileSchema.specSchema as JsonSchema,
  extractionHints: projectileSchema.extractionHints,
  allowedPatchOps: projectileSchema.allowedPatchOps as JsonSchema,
  videoTemplate: projectileSchema.videoTemplate,
  applyPatch: applyProjectilePatch,
  simulate: simulateProjectile,
  View: ProjectileView,
};

