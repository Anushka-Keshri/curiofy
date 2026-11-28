import { useState } from "react";
import {
  postGenerateRevision,
  postRenderVideo,
  resolveMediaUrl,
  type MomentRecord,
} from "../api/client";
import "./revision.css";

interface RevisionLabProps {
  session: string;
  meetingCode: string | null;
  language: string;
  moments: MomentRecord[];
  onMomentUpdated: (updated: MomentRecord) => void;
  onOpenInLab: (moment: MomentRecord) => void;
}

/**
 * Post-class Revision Lab page: displays saved moments, aligns optional Google
 * Meet transcripts (or typed teacher notes), generates 3 multiple-choice
 * practice questions + student-language recap, and plays Cloud TTS spoken audio.
 */
export function RevisionLab({
  session,
  meetingCode,
  language,
  moments,
  onMomentUpdated,
  onOpenInLab,
}: RevisionLabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    moments[moments.length - 1]?.id ?? null,
  );
  const [teacherNote, setTeacherNote] = useState("");
  const [meetToken, setMeetToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const active =
    moments.find((m) => m.id === selectedId) ?? moments[moments.length - 1] ?? null;

  const selectMoment = (m: MomentRecord) => {
    setSelectedId(m.id);
    setTeacherNote(m.teacher_note || "");
    setAnswers({});
    setError(null);
  };

  const handleGenerate = async () => {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await postGenerateRevision(active.id, {
        language,
        teacher_note: teacherNote,
        meeting_code: meetingCode || active.meeting_code || undefined,
        meet_access_token: meetToken.trim() || undefined,
      });
      onMomentUpdated(updated);
      setAnswers({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to build Revision Lab");
    } finally {
      setBusy(false);
    }
  };

  const handleRenderVideo = async () => {
    if (!active) return;
    setVideoBusy(true);
    setError(null);
    try {
      const updated = await postRenderVideo(active.id);
      onMomentUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to render video");
    } finally {
      setVideoBusy(false);
    }
  };

  const speakBrowserFallback = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language;
    window.speechSynthesis.speak(utter);
  };

  if (moments.length === 0) {
    return (
      <section className="rev-empty">
        <h2>Revision Lab · Session <code>{session}</code></h2>
        <p>
          No moments saved yet. Snap a diagram or click <strong>Save Moment</strong> in
          the Live Lab to build practice questions and a spoken recap here.
        </p>
      </section>
    );
  }

  const rev = active?.revision ?? null;
  const audioSrc = resolveMediaUrl(rev?.audio_url ?? null);
  const videoSrc = resolveMediaUrl(rev?.video_url ?? null);
  const imgSrc = resolveMediaUrl(active?.image_url ?? null);
  const correctCount = rev
    ? rev.questions.filter((q, idx) => answers[`${active?.id}-${idx}`] === q.answer)
        .length
    : 0;

  return (
    <section className="rev-shell">
      <div className="rev-header">
        <div>
          <h2>Revision Lab</h2>
          <p className="app-subtitle">
            Session: <code>{session}</code> · {moments.length} saved moment(s)
          </p>
        </div>
      </div>

      {/* Saved moments history picker */}
      <div className="rev-list" role="tablist" aria-label="Saved class moments">
        {moments.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`rev-item ${active?.id === m.id ? "rev-item--active" : ""}`}
            onClick={() => selectMoment(m)}
          >
            <strong>{m.envelope.title}</strong>
            <span>
              {m.envelope.domain} · {new Date(m.created_at).toLocaleTimeString()}
            </span>
          </button>
        ))}
      </div>

      {active && (
        <div className="rev-detail">
          <div className="understood-head">
            <h3>{active.envelope.title}</h3>
            <button
              type="button"
              className="fixture-btn"
              onClick={() => onOpenInLab(active)}
            >
              Reopen in Live Lab
            </button>
          </div>
          <p className="understood-summary">{active.envelope.summary}</p>
          {imgSrc && <img src={imgSrc} alt="Snapped class diagram" className="rev-thumb" />}

          {/* Meet transcript alignment + teacher note fallback */}
          <div className="rev-teacher-box">
            <label className="rev-label">
              Teacher Note (used if Google Meet transcript is unavailable)
              <textarea
                rows={2}
                placeholder="e.g. Teacher emphasized voltage splits equally across identical series bulbs..."
                value={teacherNote}
                onChange={(e) => setTeacherNote(e.target.value)}
              />
            </label>
            <label className="rev-label">
              Optional Meet OAuth Token (fetches class transcript for{" "}
              <code>{meetingCode || active.meeting_code || "current meeting"}</code>)
              <input
                type="password"
                placeholder="Paste OAuth access token with meetings.space.readonly scope (optional)"
                value={meetToken}
                onChange={(e) => setMeetToken(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="fixture-btn fixture-btn--active"
              disabled={busy}
              onClick={handleGenerate}
            >
              {busy
                ? "Generating Recap, Quiz & Audio..."
                : rev
                  ? "Regenerate Revision Pack"
                  : "Generate Questions, Recap & Spoken Audio"}
            </button>
          </div>

          {error && (
            <div role="alert" className="api-error">
              {error}
            </div>
          )}

          {rev && (
            <div className="rev-pack">
              {rev.aligned_transcript ? (
                <div className="rev-transcript">
                  <strong>Aligned Meet Transcript:</strong> {rev.aligned_transcript}
                </div>
              ) : (
                rev.transcript_warning && (
                  <p className="meet-bar-note">{rev.transcript_warning}</p>
                )
              )}

              {/* Spoken recap + Cloud TTS audio player */}
              <div className="rev-recap">
                <div className="understood-head">
                  <h4>Spoken Recap ({rev.language})</h4>
                  <span className="pill">{rev.audio_provider}</span>
                </div>
                <p className="explain-text">{rev.recap}</p>
                <div className="rev-audio-row">
                  {audioSrc && <audio controls src={audioSrc} className="rev-audio" />}
                  {rev.audio_provider !== "google-cloud-tts" && (
                    <button
                      type="button"
                      className="fixture-btn"
                      onClick={() => speakBrowserFallback(rev.recap)}
                    >
                      Read Aloud (Browser TTS)
                    </button>
                  )}
                </div>
              </div>

              {/* 3 interactive practice questions */}
              <div className="rev-quiz">
                <div className="understood-head">
                  <h4>Practice Questions (3)</h4>
                  <span className="pill pill--accent">
                    Score: {correctCount} / {rev.questions.length}
                  </span>
                </div>
                {rev.questions.map((q, idx) => {
                  const key = `${active.id}-${idx}`;
                  const picked = answers[key];
                  const isCorrect = picked === q.answer;
                  return (
                    <div key={key} className="rev-q-card">
                      <p className="rev-q-title">
                        {idx + 1}. {q.question}
                      </p>
                      <div className="rev-options">
                        {q.options.map((opt) => {
                          const selected = picked === opt;
                          const stateClass = !picked
                            ? ""
                            : opt === q.answer
                              ? "rev-opt--correct"
                              : selected
                                ? "rev-opt--wrong"
                                : "";
                          return (
                            <button
                              key={opt}
                              type="button"
                              className={`rev-opt ${stateClass}`}
                              onClick={() =>
                                setAnswers((prev) => ({ ...prev, [key]: opt }))
                              }
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {picked && (
                        <p className={isCorrect ? "rev-fb--ok" : "rev-fb--err"}>
                          {isCorrect ? "Correct! " : `Answer: ${q.answer}. `}
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Replayable Manim template video (built-in plugins only; omitted for generic) */}
              {active.envelope.domain === "generic" ? (
                <p className="meet-bar-note">
                  Video recap is omitted for generic AI-generated moments (recap &amp; quiz
                  above are complete).
                </p>
              ) : (
                <div className="rev-recap">
                  <div className="understood-head">
                    <h4>Replayable Video (Manim -ql Template)</h4>
                    <button
                      type="button"
                      className="fixture-btn fixture-btn--active"
                      disabled={videoBusy}
                      onClick={() => void handleRenderVideo()}
                    >
                      {videoBusy
                        ? "Rendering (-ql)..."
                        : videoSrc
                          ? "Re-render Video"
                          : "Render Recap Video"}
                    </button>
                  </div>
                  {rev.video_template && (
                    <p className="meet-bar-note" style={{ marginTop: 6 }}>
                      Template: <code>{rev.video_template}</code> · Status:{" "}
                      <code>{rev.video_status ?? "none"}</code>
                    </p>
                  )}
                  {videoSrc && rev.video_status !== "rendering" && (
                    <video controls src={videoSrc} className="rev-video" />
                  )}
                  {rev.video_status === "rendering" && (
                    <p className="meet-bar-note">
                      Cloud Run Job dispatched — refresh shortly once MP4 upload completes.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

