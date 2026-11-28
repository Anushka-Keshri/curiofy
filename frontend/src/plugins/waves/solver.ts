import type {
  SimulationFrame,
  SimulationIssue,
  SimulationResult,
} from "@shared/types/envelope";
import type {
  NumericParamPatchOp,
  WavesFrameState,
  WavesSpec,
  WaveSample,
} from "@shared/types/stretch";

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

export function applyWavesPatch(
  spec: WavesSpec,
  ops: NumericParamPatchOp<keyof WavesSpec>[],
): WavesSpec {
  const next = { ...spec };
  for (const op of ops) {
    if (op.op === "set_param" && Number.isFinite(op.value)) {
      next[op.name] = op.value;
    }
  }
  return next;
}

/** Deterministic 1D traveling wave & two-wave superposition simulator. */
export function simulateWaves(
  spec: WavesSpec,
): SimulationResult<WavesFrameState> {
  const issues: SimulationIssue[] = [];
  if (spec.frequency <= 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "frequency", params: { value: spec.frequency, requirement: "frequency > 0" } });
  }
  if (spec.wavelength <= 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "wavelength", params: { value: spec.wavelength, requirement: "wavelength > 0" } });
  }
  if (spec.amplitude < 0) {
    issues.push({ code: "UNREALISTIC_PARAMETER", severity: "error", targetId: "amplitude", params: { value: spec.amplitude, requirement: "amplitude >= 0" } });
  }
  if (issues.length > 0) {
    return { frames: [{ t: 0, state: { samples: [] } }], metrics: { issueCount: issues.length }, issues };
  }

  const a2 = spec.second_amplitude ?? 0;
  const f2 = spec.second_frequency ?? spec.frequency;
  const lam2 = spec.second_wavelength ?? spec.wavelength;
  const phi = (spec.phase_deg * Math.PI) / 180;
  const xSpan = spec.wavelength * 3;
  const xSteps = 90;
  const timeFrames = 48;
  const duration = 2 / spec.frequency;

  const frames: SimulationFrame<WavesFrameState>[] = [];
  let maxDisp = 0;

  for (let ti = 0; ti < timeFrames; ti++) {
    const t = (ti / timeFrames) * duration;
    const samples: WaveSample[] = [];
    for (let xi = 0; xi <= xSteps; xi++) {
      const x = (xi / xSteps) * xSpan;
      const y1 = spec.amplitude * Math.sin(2 * Math.PI * (x / spec.wavelength - spec.frequency * t) + phi);
      const y2 = a2 > 0 && lam2 > 0 ? a2 * Math.sin(2 * Math.PI * (x / lam2 - f2 * t)) : 0;
      const yTotal = y1 + y2;
      if (Math.abs(yTotal) > maxDisp) maxDisp = Math.abs(yTotal);
      samples.push({ x: round4(x), y1: round4(y1), y2: round4(y2), yTotal: round4(yTotal) });
    }
    frames.push({ t: round4(t), state: { samples } });
  }

  return {
    frames,
    metrics: {
      waveSpeed: round4(spec.frequency * spec.wavelength),
      periodS: round4(1 / spec.frequency),
      maxDisplacement: round4(maxDisp),
      issueCount: 0,
    },
    issues,
  };
}

