import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SANDBOX_READY_TIMEOUT_MS,
  SandboxLifecycle,
  type SandboxState,
} from "../sandboxController";

describe("Generic sandbox iframe retry lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("transitions loading -> ready when iframe posts ready within 5 seconds", () => {
    vi.useFakeTimers();
    const states: SandboxState[] = [];
    const onRetry = vi.fn();

    const lc = new SandboxLifecycle({
      onChange: (s) => states.push(s),
      onRetry,
    });

    lc.loadHtml("<html>ok</html>");
    expect(states[states.length - 1].status).toBe("loading");

    vi.advanceTimersByTime(1000);
    lc.handleReady();
    expect(states[states.length - 1].status).toBe("ready");

    // Advancing past 5s must NOT trigger retry once ready
    vi.advanceTimersByTime(SANDBOX_READY_TIMEOUT_MS + 1000);
    expect(onRetry).not.toHaveBeenCalled();
    lc.dispose();
  });

  it("retries ONCE on runtime error passing previous_code + error text, then succeeds", async () => {
    vi.useFakeTimers();
    const states: SandboxState[] = [];
    const onRetry = vi.fn().mockResolvedValue("<html>fixed</html>");

    const lc = new SandboxLifecycle({
      onChange: (s) => states.push(s),
      onRetry,
    });

    lc.loadHtml("<html>broken</html>");
    await lc.handleFailure("ReferenceError: badVar is not defined");

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(
      "<html>broken</html>",
      "ReferenceError: badVar is not defined",
    );
    expect(states[states.length - 1].status).toBe("retrying");
    expect(states[states.length - 1].html).toBe("<html>fixed</html>");

    lc.handleReady();
    expect(states[states.length - 1].status).toBe("ready");
    expect(states[states.length - 1].attempt).toBe(1);
    lc.dispose();
  });

  it("retries ONCE on 5s readiness timeout, then shows friendly failure if retry also fails", async () => {
    vi.useFakeTimers();
    const states: SandboxState[] = [];
    const onRetry = vi.fn().mockResolvedValue("<html>still-broken</html>");

    const lc = new SandboxLifecycle({
      onChange: (s) => states.push(s),
      onRetry,
    });

    lc.loadHtml("<html>never-ready</html>");
    await vi.advanceTimersByTimeAsync(SANDBOX_READY_TIMEOUT_MS);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0][1]).toContain("5 seconds");

    // Second attempt also times out -> must stop retrying and fail cleanly
    await vi.advanceTimersByTimeAsync(SANDBOX_READY_TIMEOUT_MS);
    expect(onRetry).toHaveBeenCalledTimes(1);
    const last = states[states.length - 1];
    expect(last.status).toBe("failed");
    expect(last.error).toContain("5 seconds");
    lc.dispose();
  });
});

