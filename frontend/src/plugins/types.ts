import type { ComponentType } from "react";
import type {
  DomainId,
  JsonSchema,
  SimulationResult,
} from "@shared/types/envelope";

export interface PluginViewProps<TSpec = unknown, TState = unknown> {
  spec: TSpec;
  result: SimulationResult<TState>;
  uncertain?: string[];
  onSpecChange?: (nextSpec: TSpec) => void;
}

/**
 * Single interface every built-in Curiofy topic plugin implements.
 * Adding a new science domain requires only implementing this interface
 * and adding one registerPlugin() call in src/plugins/index.ts.
 */
export interface SimPlugin<
  TSpec = Record<string, unknown>,
  TState = unknown,
  TPatchOp = Record<string, unknown>,
> {
  readonly domain: Exclude<DomainId, "generic">;
  readonly specSchema: JsonSchema;
  readonly extractionHints: string;
  readonly allowedPatchOps: JsonSchema;
  readonly videoTemplate: string;
  applyPatch(spec: TSpec, ops: TPatchOp[]): TSpec;
  simulate(spec: TSpec): SimulationResult<TState>;
  readonly View: ComponentType<PluginViewProps<TSpec, TState>>;
}

