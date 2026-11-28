import { registerPlugin } from "./registry";
import { circuitPlugin } from "./circuit";
import { equationPlugin } from "./equation";
import { pendulumPlugin } from "./pendulum";
import { projectilePlugin } from "./projectile";
import { ecosystemPlugin } from "./ecosystem";
import { wavesPlugin } from "./waves";

/**
 * Central plugin registration — adding a new science topic takes one import
 * and one registerPlugin() line here.
 */
export function registerBuiltinPlugins(): void {
  registerPlugin(circuitPlugin);
  registerPlugin(equationPlugin);
  registerPlugin(pendulumPlugin);
  registerPlugin(projectilePlugin);
  registerPlugin(ecosystemPlugin);
  registerPlugin(wavesPlugin);
}

registerBuiltinPlugins();

export { getPlugin, listDomains, listPlugins, registerPlugin } from "./registry";
export type { PluginViewProps, SimPlugin } from "./types";
