import { useEffect, useState } from "react";
import type { Envelope, SimulationResult } from "@shared/types/envelope";
import type { HealthResponse } from "../api/client";
import type { MediaCapabilities } from "../meet/mediaCapabilities";
import { getPlugin, listDomains } from "../plugins";
import { FIXTURES } from "../fixtures";
import "../plugins/lab-theme.css";
import { AskBar } from "./AskBar";
import { CaptureBar } from "./CaptureBar";
import { EnvelopePanel } from "./EnvelopePanel";
import { GenericSandbox } from "./GenericSandbox";

interface LiveLabViewProps {
  health: HealthResponse | null;
  media: MediaCapabilities;
  language: string;
  selectedKey: string;
  envelope: Envelope;
  edited: boolean;
  snapBusy: boolean;
  askBusy: boolean;
  explainBusy: boolean;
  saveBusy: boolean;
  askNote: string;
  apiError: string | null;
  explanation: string;
  genericHtml: string | null;
  genericGenKey: number;
  lastSnapImageBase64?: string;
  lastSnapImageMimeType?: string;
  onLanguageChange: (lang: string) => void;
  onSelectFixture: (key: string) => void;
  onSnap: (input: {
    imageBase64?: string;
    mimeType?: string;
    question: string;
  }) => void;
  onAsk: (input: {
    questionText?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => void;
  onSaveMoment: () => void;
  onApplyEnvelope: (next: Envelope) => void;
  onSpecChange: (nextSpec: Record<string, unknown>) => void;
  onGenericHtmlReady: (html: string) => void;
  onExplain: (env: Envelope, sim: SimulationResult<unknown>, lang: string) => void;
}

/** Main in-class simulation workspace (Capture + Ask + Active Plugin or Sandbox + Explanation). */
export function LiveLabView(props: LiveLabViewProps) {
  const { envelope, language, health } = props;
  const [pluginFullscreen, setPluginFullscreen] = useState(false);
  const plugin = getPlugin(envelope.domain);
  const simResult = plugin ? plugin.simulate(envelope.spec) : null;

  useEffect(() => {
    if (!pluginFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPluginFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pluginFullscreen]);

  return (
    <>
      <CaptureBar
        language={language}
        onLanguageChange={props.onLanguageChange}
        busy={props.snapBusy}
        media={props.media}
        onSnap={props.onSnap}
      />

      {props.apiError && (
        <div role="alert" className="api-error">
          <strong>API Error:</strong> {props.apiError}
        </div>
      )}

      <nav className="fixture-bar" aria-label="Simulation fixtures">
        {Object.entries(FIXTURES).map(([key, env]) => (
          <button
            key={key}
            type="button"
            onClick={() => props.onSelectFixture(key)}
            className={`fixture-btn ${props.selectedKey === key ? "fixture-btn--active" : ""}`}
          >
            {env.title}
          </button>
        ))}
        {props.edited && (
          <button
            type="button"
            className="fixture-btn fixture-btn--reset"
            onClick={() => props.onSelectFixture(props.selectedKey)}
          >
            Reset
          </button>
        )}
        <button
          type="button"
          className="fixture-btn fixture-btn--primary-upload"
          disabled={props.saveBusy}
          onClick={props.onSaveMoment}
        >
          {props.saveBusy ? "Saving..." : "Save Moment"}
        </button>
      </nav>

      <AskBar
        domain={envelope.domain}
        language={language}
        busy={props.askBusy}
        media={props.media}
        lastNote={props.askNote}
        onAsk={props.onAsk}
      />

      <EnvelopePanel
        envelope={envelope}
        onApplyEnvelope={props.onApplyEnvelope}
      />

      <section
        className={`sim-panel ${plugin ? "sim-panel--lab" : ""} ${
          plugin && pluginFullscreen ? "sim-panel--fullscreen" : ""
        }`}
      >
        {plugin && simResult ? (
          <>
            <div className="sim-panel-header">
              <div className="sim-panel-title-group">
                <h2 className="sim-panel-title">{envelope.title}</h2>
                <span className="lab-pill lab-pill--verified">Verified Solver</span>
                <span className="lab-pill lab-pill--domain">{envelope.domain}</span>
              </div>
              <button
                type="button"
                className="lab-btn"
                onClick={() => setPluginFullscreen((v) => !v)}
                aria-label={pluginFullscreen ? "Exit fullscreen" : "Open fullscreen"}
              >
                {pluginFullscreen ? "✕ Exit Fullscreen" : "⛶ Fullscreen"}
              </button>
            </div>
            <plugin.View
              spec={envelope.spec}
              result={simResult}
              uncertain={envelope.uncertain}
              onSpecChange={props.onSpecChange}
            />
          </>
        ) : (
          <GenericSandbox
            envelope={envelope}
            language={language}
            imageBase64={props.lastSnapImageBase64}
            imageMimeType={props.lastSnapImageMimeType}
            overrideHtml={props.genericHtml}
            generationKey={props.genericGenKey}
            onHtmlReady={props.onGenericHtmlReady}
          />
        )}
      </section>

      {plugin && simResult && (
        <section className="explain-card">
          <div className="understood-head">
            <h2>AI Explanation</h2>
            <button
              type="button"
              className="fixture-btn fixture-btn--active"
              disabled={props.explainBusy}
              onClick={() => props.onExplain(envelope, simResult, language)}
            >
              {props.explainBusy ? "Explaining..." : "Explain Current State"}
            </button>
          </div>
          {props.explanation ? (
            <p className="explain-text">{props.explanation}</p>
          ) : (
            <p className="explain-placeholder">
              Plugins: {listDomains().join(", ")} · Storage:{" "}
              {health?.storage?.moments ?? "offline"} · Mode:{" "}
              {health?.mock_gemini === false
                ? `Live (${health.models.runtime})`
                : "MOCK_GEMINI=true"}
            </p>
          )}
        </section>
      )}
    </>
  );
}

