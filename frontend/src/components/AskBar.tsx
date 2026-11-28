import { useRef, useState } from "react";
import type { DomainId } from "@shared/types/envelope";
import { postTranscribe } from "../api/client";
import type { MediaCapabilities } from "../meet/mediaCapabilities";

interface AskBarProps {
  domain: DomainId;
  language: string;
  busy: boolean;
  media: MediaCapabilities;
  lastNote: string;
  onAsk: (input: {
    questionText?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SUGGESTIONS: Partial<Record<DomainId, string[]>> = {
  circuit: [
    "What if I add a second bulb?",
    "What if I add a second bulb in parallel?",
    "What if the battery is 12V?",
  ],
  equation: [
    "What if R is 25?",
    "Change to power formula P = V^2 / R",
  ],
  pendulum: [
    "What if the string is longer?",
    "What if we test on the Moon (g = 1.62)?",
    "What if damping is 0.4?",
  ],
  projectile: ["What if launch angle is 30 degrees?", "What if air drag is 0.2?"],
  ecosystem: ["What if predation rate doubles?"],
  waves: ["What if phase is 180 degrees (destructive interference)?"],
  generic: [
    "Show a converging lens ray diagram",
    "Add a preset comparison and live controls",
  ],
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Failed to encode audio."));
    reader.onerror = () => reject(reader.error ?? new Error("Audio read failed."));
    reader.readAsDataURL(blob);
  });
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Interactive "What if...?" voice + typed question bar.
 * Voice recordings are transcribed into the text input first so users can
 * see and edit what they spoke before clicking Ask to apply it.
 */
export function AskBar({
  domain,
  language,
  busy,
  media,
  lastNote,
  onAsk,
}: AskBarProps) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveTranscriptRef = useRef<string>("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const micBlocked =
    media.microphone === "blocked" || media.microphone === "unsupported";

  const startRecording = async () => {
    setMicError(null);
    liveTranscriptRef.current = "";

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicError("Voice recording unavailable here — please type your question.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      // Optional live browser speech preview while recording so words appear immediately
      const SpeechCtor = getSpeechRecognitionCtor();
      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.lang = language || "en";
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (ev) => {
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i++) {
              const phrase = ev.results[i]?.[0]?.transcript;
              if (phrase) parts.push(phrase.trim());
            }
            const joined = parts.join(" ").trim();
            if (joined) {
              liveTranscriptRef.current = joined;
              setText(joined);
            }
          };
          rec.onerror = () => {};
          rec.start();
          recognitionRef.current = rec;
        } catch {
          recognitionRef.current = null;
        }
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore stop errors if recognition already ended
        }
        recognitionRef.current = null;

        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });

        // If browser SpeechRecognition already captured text, keep it editable in the input box;
        // otherwise transcribe the recorded audio via Gemini so every language/browser works.
        if (liveTranscriptRef.current.trim()) {
          setText(liveTranscriptRef.current.trim());
          inputRef.current?.focus();
          return;
        }
        if (blob.size === 0) return;

        setTranscribing(true);
        try {
          const audioBase64 = await blobToDataUrl(blob);
          const res = await postTranscribe({
            audio_base64: audioBase64,
            audio_mime_type: mimeType,
            language,
          });
          if (res.transcript) {
            setText(res.transcript);
            inputRef.current?.focus();
          } else {
            setMicError("Could not hear speech clearly — please try again or type your question.");
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Transcription failed";
          setMicError(`Could not transcribe voice (${msg}) — please type your question.`);
        } finally {
          setTranscribing(false);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Microphone blocked";
      setMicError(`Mic unavailable (${msg}) — use the typed question box.`);
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy || transcribing) return;
    onAsk({ questionText: text.trim() });
    setText("");
  };

  const chips = SUGGESTIONS[domain] ?? [];

  return (
    <section className="ask-card" aria-label="Ask what-if question">
      <div className="understood-head">
        <h2>Ask &ldquo;What if?&rdquo;</h2>
        {lastNote && <span className="pill pill--live">{lastNote}</span>}
      </div>

      <form className="capture-row" onSubmit={handleSubmit}>
        <button
          type="button"
          className={`fixture-btn ${recording ? "fixture-btn--recording" : ""}`}
          disabled={busy || transcribing || micBlocked}
          title={
            micBlocked
              ? "Microphone blocked in Meet iframe — use typed fallback"
              : "Record voice question to text"
          }
          onClick={recording ? stopRecording : startRecording}
        >
          {recording
            ? "Stop Recording"
            : transcribing
              ? "Transcribing..."
              : micBlocked
                ? "Mic Blocked"
                : "Voice Ask"}
        </button>

        <input
          ref={inputRef}
          type="text"
          className="question-input"
          placeholder={
            recording
              ? "Listening... speak your question, then click Stop Recording"
              : transcribing
                ? "Transcribing your voice to text..."
                : "Ask 'What if I add a second bulb?' or tweak a parameter..."
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy || transcribing}
        />

        <button
          type="submit"
          className="fixture-btn fixture-btn--active"
          disabled={busy || recording || transcribing || !text.trim()}
        >
          {busy ? "Applying..." : "Ask"}
        </button>
      </form>

      {micError && <p className="json-error">{micError}</p>}

      {chips.length > 0 && (
        <div className="ask-chips">
          {chips.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="ask-chip"
              disabled={busy || recording || transcribing}
              onClick={() => onAsk({ questionText: prompt })}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
