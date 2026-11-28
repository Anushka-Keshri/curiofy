/**
 * Deterministic lifecycle controller for the sandboxed generic simulation iframe.
 * Manages the 5-second readiness timeout and single automatic retry loop on
 * runtime errors or timeout so the behavior is 100% unit-testable.
 */

export type SandboxStatus =
  | "idle"
  | "loading"
  | "retrying"
  | "ready"
  | "failed";

export interface SandboxState {
  status: SandboxStatus;
  html: string;
  attempt: number;
  error: string | null;
}

export interface RetryHandler {
  (previousCode: string, errorMessage: string): Promise<string>;
}

export const SANDBOX_READY_TIMEOUT_MS = 5000;

export class SandboxLifecycle {
  private state: SandboxState = {
    status: "idle",
    html: "",
    attempt: 0,
    error: null,
  };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly onChange: (next: SandboxState) => void;
  private readonly onRetry: RetryHandler;
  private readonly timeoutMs: number;

  constructor(opts: {
    onChange: (next: SandboxState) => void;
    onRetry: RetryHandler;
    timeoutMs?: number;
  }) {
    this.onChange = opts.onChange;
    this.onRetry = opts.onRetry;
    this.timeoutMs = opts.timeoutMs ?? SANDBOX_READY_TIMEOUT_MS;
  }

  private emit(next: SandboxState): void {
    this.state = next;
    if (!this.disposed) this.onChange(next);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Load newly generated HTML as attempt 0 and start the 5-second readiness timer. */
  loadHtml(html: string, attempt = 0): void {
    this.clearTimer();
    this.emit({
      status: attempt === 0 ? "loading" : "retrying",
      html,
      attempt,
      error: null,
    });
    this.timer = setTimeout(() => {
      void this.handleFailure(
        `Simulation did not signal ready within ${Math.round(this.timeoutMs / 1000)} seconds.`,
      );
    }, this.timeoutMs);
  }

  /** Called when the iframe posts { type: "ready" }. */
  handleReady(): void {
    if (this.state.status !== "loading" && this.state.status !== "retrying") {
      return;
    }
    this.clearTimer();
    this.emit({ ...this.state, status: "ready", error: null });
  }

  /** Called on iframe runtime error or readiness timeout. Retries ONCE, then fails cleanly. */
  async handleFailure(errorMessage: string): Promise<void> {
    if (this.disposed || this.state.status === "ready" || this.state.status === "failed") {
      return;
    }
    this.clearTimer();

    if (this.state.attempt >= 1) {
      this.emit({
        ...this.state,
        status: "failed",
        error: errorMessage,
      });
      return;
    }

    const failedHtml = this.state.html;
    this.emit({
      ...this.state,
      status: "retrying",
      attempt: 1,
      error: errorMessage,
    });

    try {
      const repairedHtml = await this.onRetry(failedHtml, errorMessage);
      if (this.disposed) return;
      this.loadHtml(repairedHtml, 1);
    } catch (err) {
      if (this.disposed) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.emit({
        ...this.state,
        status: "failed",
        error: `Retry request failed: ${msg}`,
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }
}

