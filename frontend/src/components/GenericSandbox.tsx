import { useEffect, useRef, useState } from "react";
import type { Envelope } from "@shared/types/envelope";
import { postGenericSim } from "../api/client";
import {
  SANDBOX_READY_TIMEOUT_MS,
  SandboxLifecycle,
  type SandboxState,
} from "./sandboxController";

const FETCH_TIMEOUT_MS = 125_000;

interface GenericSandboxProps {
  envelope: Envelope;
  language: string;
  /** Snapped diagram image so codegen matches visual objects & labels faithfully. */
  imageBase64?: string;
  imageMimeType?: string;
  /** External HTML pushed when the user submits a voice/text follow-up question. */
  overrideHtml?: string | null;
  /** Monotonic counter bumped whenever a fresh generation is requested. */
  generationKey: number;
  onHtmlReady?: (html: string) => void;
}

/**
 * Isolated sandbox iframe runner for AI-generated generic simulations with
 * fullscreen toggle and automatic 5-second readiness / runtime-error retry loop.
 *
 * Security: uses sandbox="allow-scripts" (NO allow-same-origin) combined with a
 * backend-enforced strict CSP meta tag (default-src 'none') so model code never
 * runs in the parent origin and cannot reach the network.
 */
export function GenericSandbox({
  envelope,
  language,
  imageBase64,
  imageMimeType,
  overrideHtml,
  generationKey,
  onHtmlReady,
}: GenericSandboxProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onHtmlReadyRef = useRef(onHtmlReady);
  onHtmlReadyRef.current = onHtmlReady;

  const [fetching, setFetching] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [state, setState] = useState<SandboxState>({
    status: "loading",
    html: "",
    attempt: 0,
    error: null,
  });
  const [manualNonce, setManualNonce] = useState(0);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  useEffect(() => {
    if (!fetching) {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(1);
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [fetching]);

  useEffect(() => {
    let cancelled = false;
    let activeAbort: AbortController | null = null;

    const fetchWithTimeout = async (
      payload: Parameters<typeof postGenericSim>[0],
    ) => {
      activeAbort?.abort();
      const ctrl = new AbortController();
      activeAbort = ctrl;
      const timeoutId = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      try {
        return await postGenericSim(payload, ctrl.signal);
      } catch (err) {
        if (ctrl.signal.aborted) {
          throw new Error(
            `Generation timed out after ${FETCH_TIMEOUT_MS / 1000}s. Click Try Regenerating.`,
          );
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const lifecycle = new SandboxLifecycle({
      timeoutMs: SANDBOX_READY_TIMEOUT_MS,
      onChange: (next) => {
        if (cancelled) return;
        setState(next);
        if (next.status === "ready" && next.html) {
          onHtmlReadyRef.current?.(next.html);
        }
      },
      onRetry: async (previousCode, errorMessage) => {
        setFetching(true);
        try {
          const res = await fetchWithTimeout({
            envelope,
            image_base64: imageBase64,
            image_mime_type: imageMimeType,
            previous_code: previousCode,
            error_message: errorMessage,
            language,
          });
          return res.html;
        } finally {
          if (!cancelled) setFetching(false);
        }
      },
    });

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as string | { type?: string; message?: string } | null;
      if (data === "ready" || (typeof data === "object" && data?.type === "ready")) {
        lifecycle.handleReady();
      } else if (typeof data === "object" && data?.type === "error") {
        void lifecycle.handleFailure(
          data.message || "Sandbox script threw an error.",
        );
      }
    };
    window.addEventListener("message", onMessage);

    const start = async () => {
      if (overrideHtml) {
        setFetching(false);
        lifecycle.loadHtml(overrideHtml, 0);
        return;
      }
      setFetching(true);
      setState({ status: "loading", html: "", attempt: 0, error: null });
      try {
        const res = await fetchWithTimeout({
          envelope,
          image_base64: imageBase64,
          image_mime_type: imageMimeType,
          language,
        });
        if (!cancelled) {
          setFetching(false);
          lifecycle.loadHtml(res.html, 0);
        }
      } catch (err) {
        if (!cancelled) {
          setFetching(false);
          const msg = err instanceof Error ? err.message : String(err);
          setState({ status: "failed", html: "", attempt: 0, error: msg });
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      activeAbort?.abort();
      window.removeEventListener("message", onMessage);
      lifecycle.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envelope, language, overrideHtml, generationKey, manualNonce]);

  return (
    <div className={`sandbox-wrap ${isFullscreen ? "sandbox-wrap--fullscreen" : ""}`}>
      <div className="sandbox-header">
        <span className="pill pill--accent">Interactive AI Lab</span>
        <div className="sandbox-actions">
          <span className="sandbox-status">
            {fetching && state.attempt === 0 && `Generating interactive lab (${elapsedSec}s)...`}
            {fetching &&
              state.attempt > 0 &&
              `Repairing simulation (${state.error ?? "retry"}) (${elapsedSec}s)...`}
            {!fetching && state.status === "loading" && "Starting sandbox..."}
            {!fetching && state.status === "retrying" && "Starting repaired sandbox..."}
            {!fetching &&
              state.status === "ready" &&
              (state.attempt > 0 ? "Sandbox ready (fixed on retry)" : "Sandbox ready")}
            {!fetching && state.status === "failed" && "Sandbox failed"}
          </span>
          <button
            type="button"
            className="meet-verify-btn"
            onClick={() => setIsFullscreen((v) => !v)}
            aria-label={isFullscreen ? "Exit fullscreen" : "Open fullscreen"}
          >
            {isFullscreen ? "✕ Exit Fullscreen" : "⛶ Fullscreen"}
          </button>
        </div>
      </div>

      {state.status === "failed" ? (
        <div role="alert" className="curiofy-banner curiofy-banner--error">
          <strong>We couldn&rsquo;t run this AI-generated simulation.</strong>
          <div>{state.error}</div>
          <div style={{ marginTop: 6 }}>
            <button
              type="button"
              className="fixture-btn"
              onClick={() => setManualNonce((n) => n + 1)}
            >
              Try Regenerating
            </button>
          </div>
        </div>
      ) : fetching ? (
        <div className="sandbox-loading">
          <div className="sandbox-spinner" aria-hidden="true" />
          <p>
            {state.attempt > 0
              ? `Fixing sandbox error and regenerating (${elapsedSec}s)...`
              : `Building interactive lab with draggable canvas & controls for "${envelope.title}" (${elapsedSec}s)...`}
          </p>
        </div>
      ) : (
        <iframe
          key={state.attempt}
          ref={iframeRef}
          title={envelope.title || "AI-generated simulation"}
          sandbox="allow-scripts"
          srcDoc={state.html}
          className={`sandbox-iframe ${isFullscreen ? "sandbox-iframe--fullscreen" : ""}`}
        />
      )}
    </div>
  );
}
