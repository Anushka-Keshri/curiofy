/**
 * Pendulum domain types: nonlinear RK4 simulation spec, patch ops, and time-series state.
 */

export interface PendulumSpec {
  /** String/rod length in meters (must be > 0). */
  length: number;
  /** Bob mass in kilograms (must be > 0). */
  mass: number;
  /** Gravitational acceleration in m/s^2 (must be > 0; Earth ~ 9.81). */
  gravity: number;
  /** Linear viscous damping coefficient (>= 0; 0 = undamped). */
  damping: number;
  /** Initial release angle from vertical in degrees. */
  initial_angle_deg: number;
  /** Optional initial angular velocity in rad/s (default 0). */
  initial_omega?: number;
  /** Optional periodic driving angular acceleration amplitude in rad/s^2 (default 0). */
  driving_amplitude?: number;
  /** Optional driving angular frequency in rad/s (default 0). */
  driving_frequency?: number;
  /** Simulation duration in seconds (default 10). */
  duration?: number;
}

export type PendulumPatchField =
  | "length"
  | "mass"
  | "gravity"
  | "damping"
  | "initial_angle_deg"
  | "initial_omega"
  | "driving_amplitude"
  | "driving_frequency"
  | "duration";

export type PendulumPatchOp = {
  op: "set_param";
  name: PendulumPatchField;
  value: number;
};

export interface PendulumFrameState {
  /** Angle from vertical in radians. */
  angleRad: number;
  /** Angle from vertical in degrees. */
  angleDeg: number;
  /** Angular velocity in rad/s. */
  omega: number;
  /** Kinetic energy in Joules. */
  kineticJ: number;
  /** Potential energy in Joules (zero at bottom). */
  potentialJ: number;
  /** Total mechanical energy K + U in Joules. */
  totalEnergyJ: number;
}

