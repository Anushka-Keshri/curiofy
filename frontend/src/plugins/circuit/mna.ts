/**
 * Pure-TypeScript Gaussian elimination with partial pivoting for Ax = b.
 * Used by the MNA circuit solver so simulations run deterministically in-browser
 * with zero heavy math dependencies.
 */

const SINGULAR_PIVOT_EPS = 1e-12;

export function solveLinearSystem(
  matrix: number[][],
  rhs: number[],
): number[] | null {
  const n = rhs.length;
  if (n === 0) return [];

  // Work on local copies to avoid mutating caller arrays
  const a = matrix.map((row) => row.slice());
  const b = rhs.slice();

  for (let col = 0; col < n; col++) {
    // Partial pivoting improves numerical stability for wide resistance ratios
    let pivotRow = col;
    let maxAbs = Math.abs(a[col][col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(a[row][col]);
      if (candidate > maxAbs) {
        maxAbs = candidate;
        pivotRow = row;
      }
    }

    if (maxAbs < SINGULAR_PIVOT_EPS) {
      return null;
    }

    if (pivotRow !== col) {
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = a[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = a[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        a[row][k] -= factor * a[col][k];
      }
      b[row] -= factor * b[col];
    }
  }

  // Back-substitution
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < n; k++) {
      sum -= a[row][k] * x[k];
    }
    x[row] = sum / a[row][row];
    if (!Number.isFinite(x[row])) return null;
  }

  return x;
}

