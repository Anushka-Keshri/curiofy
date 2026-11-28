/**
 * Common platform types shared across all Curiofy plugins and API contracts.
 * Every built-in plugin and the generic fallback communicate through Envelope.
 */

export type DomainId =
  | "circuit"
  | "pendulum"
  | "equation"
  | "projectile"
  | "ecosystem"
  | "waves"
  | "generic";

export interface Envelope<TSpec = Record<string, unknown>> {
  domain: DomainId;
  title: string;
  summary: string;
  spec: TSpec;
  /** Component or parameter IDs that Gemini was uncertain about during extraction. */
  uncertain: string[];
  /** Explicit assumptions made when extracting the diagram into a runnable spec. */
  assumptions: string[];
}

export type IssueSeverity = "error" | "warning" | "info";

export interface SimulationIssue {
  code: string;
  severity: IssueSeverity;
  targetId?: string;
  params?: Record<string, number | string | boolean>;
}

export interface SimulationFrame<TState = unknown> {
  t: number;
  state: TState;
}

export interface SimulationResult<TState = unknown> {
  /** Time series of simulation states (steady-state plugins emit a single frame at t = 0). */
  frames: SimulationFrame<TState>[];
  /** Flat summary metrics passed to UI readouts and /api/explain. */
  metrics: Record<string, number | string | boolean>;
  issues: SimulationIssue[];
}

export type JsonSchema = Record<string, unknown>;

export interface PluginMetadata {
  domain: Exclude<DomainId, "generic">;
  specSchema: JsonSchema;
  extractionHints: string;
  allowedPatchOps: JsonSchema;
  videoTemplate: string;
}

