/**
 * Circuit domain types: spec, patch operations, and deterministic MNA simulation output.
 */

export interface BatteryComponent {
  id: string;
  type: "battery";
  voltage: number;
}

export interface ResistorComponent {
  id: string;
  type: "resistor";
  resistance: number;
}

export interface BulbComponent {
  id: string;
  type: "bulb";
  resistance: number;
  rated_voltage: number;
}

export interface SwitchComponent {
  id: string;
  type: "switch";
  closed: boolean;
}

export type CircuitComponent =
  | BatteryComponent
  | ResistorComponent
  | BulbComponent
  | SwitchComponent;

/** Wire connecting two named terminals, e.g. ["B1.+", "L1.a"]. */
export type CircuitConnection = [string, string];

export interface CircuitSpec {
  components: CircuitComponent[];
  connections: CircuitConnection[];
}

export type CircuitPatchOp =
  | { op: "add_component"; component: CircuitComponent }
  | { op: "remove_component"; id: string }
  | {
      op: "set_value";
      id: string;
      field: "voltage" | "resistance" | "rated_voltage" | "closed";
      value: number | boolean;
    }
  | { op: "connect"; from: string; to: string }
  | { op: "disconnect"; from: string; to: string }
  | { op: "toggle_switch"; id: string; closed?: boolean };

export type CircuitIssueCode =
  | "SHORT_CIRCUIT"
  | "OPEN_CIRCUIT"
  | "OVERVOLTAGE"
  | "FLOATING_NODE";

export interface ComponentSimState {
  id: string;
  type: CircuitComponent["type"];
  /** Voltage drop across the component (V_+ - V_- for battery, V_a - V_b for passive). */
  voltage: number;
  /** Current through the component in Amperes (positive = supplied by battery, or a -> b). */
  current: number;
  /** Dissipated (or supplied) power in Watts. */
  power: number;
  /** Normalized bulb brightness in [0, 1]; 0 when off or burned out. */
  brightness?: number;
  /** True when a bulb exceeded its rated_voltage and failed. */
  burnedOut?: boolean;
  /** Current switch state when type === "switch". */
  closed?: boolean;
}

export interface CircuitSimState {
  /** Solved voltage (V) per electrical net ID, with ground = 0V. */
  nodeVoltages: Record<string, number>;
  /** Mapping from terminal string (e.g. "B1.+") to its net ID. */
  terminalToNode: Record<string, string>;
  /** Per-component solved electrical quantities keyed by component ID. */
  components: Record<string, ComponentSimState>;
}

