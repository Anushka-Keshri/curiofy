/**
 * Stretch domain types: projectile motion, Lotka-Volterra ecosystem, and traveling waves.
 */

export interface ProjectileSpec {
  initial_speed: number;
  launch_angle_deg: number;
  initial_height: number;
  gravity: number;
  drag: number;
}

export interface ProjectileFrameState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
}

export interface EcosystemSpec {
  prey_initial: number;
  predator_initial: number;
  alpha: number;
  beta: number;
  gamma: number;
  delta: number;
  duration?: number;
}

export interface EcosystemFrameState {
  prey: number;
  predator: number;
}

export interface WavesSpec {
  amplitude: number;
  frequency: number;
  wavelength: number;
  phase_deg: number;
  second_amplitude?: number;
  second_frequency?: number;
  second_wavelength?: number;
}

export interface WaveSample {
  x: number;
  y1: number;
  y2: number;
  yTotal: number;
}

export interface WavesFrameState {
  samples: WaveSample[];
}

export type NumericParamPatchOp<TField extends string = string> = {
  op: "set_param";
  name: TField;
  value: number;
};

