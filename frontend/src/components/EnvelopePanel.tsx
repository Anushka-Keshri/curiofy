import { useState } from "react";
import type { Envelope } from "@shared/types/envelope";

interface EnvelopePanelProps {
  envelope: Envelope;
  onApplyEnvelope: (next: Envelope) => void;
}

/**
 * Displays what Curiofy understood (title, summary, uncertain IDs, assumptions)
 * plus a collapsible JSON editor to test any valid domain envelope directly.
 */
export function EnvelopePanel({
  envelope,
  onApplyEnvelope,
}: EnvelopePanelProps) {
  const [showJson, setShowJson] = useState(false);
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);

  const handleToggleJson = () => {
    if (!showJson) setJsonDraft(JSON.stringify(envelope, null, 2));
    setJsonError(null);
    setShowJson((v) => !v);
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as Envelope;
      if (!parsed.domain || !parsed.spec) {
        throw new Error("Envelope must include 'domain' and 'spec'.");
      }
      onApplyEnvelope(parsed);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  return (
    <section className="understood-card">
      <div className="understood-head">
        <h2>{envelope.title}</h2>
        <div className="app-pills">
          <span className="pill">{envelope.domain}</span>
          <button type="button" className="meet-verify-btn" onClick={handleToggleJson}>
            {showJson ? "Hide JSON" : "JSON"}
          </button>
        </div>
      </div>

      <p className="understood-summary">{envelope.summary}</p>

      {envelope.uncertain.length > 0 && (
        <p className="understood-uncertain">
          Uncertain parts — verify or edit below:{" "}
          {envelope.uncertain.map((id) => (
            <code key={id} className="uncertain-chip">
              {id}
            </code>
          ))}
        </p>
      )}

      {envelope.assumptions.length > 0 && (
        <ul className="assumptions-list">
          {envelope.assumptions.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}

      {showJson && (
        <div className="json-editor" style={{ marginTop: 10 }}>
          <textarea
            rows={10}
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
          />
          {jsonError && <p className="json-error">{jsonError}</p>}
          <button
            type="button"
            className="fixture-btn fixture-btn--active"
            onClick={handleApplyJson}
          >
            Apply Envelope JSON
          </button>
        </div>
      )}
    </section>
  );
}

