import type { DomainId } from "@shared/types/envelope";
import type { SimPlugin } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPlugin = SimPlugin<any, any, any>;

const registry = new Map<string, AnyPlugin>();

/** Register a domain plugin. Overwrites only if re-registered in tests. */
export function registerPlugin<TSpec, TState, TPatchOp>(
  plugin: SimPlugin<TSpec, TState, TPatchOp>,
): void {
  registry.set(plugin.domain, plugin);
}

/** Look up a plugin by domain ID; returns undefined for "generic" or unknown domains. */
export function getPlugin(domain: DomainId | string): AnyPlugin | undefined {
  return registry.get(domain);
}

export function listPlugins(): AnyPlugin[] {
  return Array.from(registry.values());
}

export function listDomains(): string[] {
  return Array.from(registry.keys());
}

