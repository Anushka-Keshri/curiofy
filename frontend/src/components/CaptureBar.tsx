import { useEffect, useRef, useState } from "react";
import type { MediaCapabilities } from "../meet/mediaCapabilities";

export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "hi", label: "हिन्दी" },
  { code: "zh", label: "中文" },
  { code: "ar", label: "العربية" },
  { code: "de", label: "Deutsch" },
  { code: "pt", label: "Português" },
];

interface CaptureBarProps {
  language: string;
  onLanguageChange: (lang: string) => void;
  busy: boolean;
  media: MediaCapabilities;
  onSnap: (data: {
    imageBase64?: string;
    mimeType?: string;
    question: string;
  }) => void;
}

/**
 * Primary capture controls.
 * Because Google Meet's side-panel iframe blocks camera/mic by Permissions-Policy,
 * Photo Upload (plus Ctrl+V clipboard screenshot paste) is the primary capture
 * and typed text is always immediately available.
 */
export function CaptureBar({
  language,
  onLanguageChange,
  busy,
  media,
  onSnap,
}: CaptureBarProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>("image/png");
  const [question, setQuestion] = useState<string>("");

  const loadImageFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    setMimeType(file.type || "image/png");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Allow Ctrl+V / Cmd+V screenshot paste right inside the Meet side panel.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) loadImageFile(file);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSnap({
      imageBase64: previewUrl ?? undefined,
      mimeType,
      question: question.trim(),
    });
  };

  const canShowCamera =
    media.camera !== "blocked" && media.camera !== "unsupported" && !media.inIframe;

  return (
    <form className="capture-card" onSubmit={handleSubmit}>
      <div className="capture-row">
        {/* Primary capture: photo upload (works reliably inside Meet iframe) */}
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => loadImageFile(e.target.files?.[0])}
          className="file-hidden"
        />
        <button
          type="button"
          className="fixture-btn fixture-btn--primary-upload"
          onClick={() => uploadInputRef.current?.click()}
          disabled={busy}
        >
          {previewUrl ? "Change Photo" : "Upload Photo (or Paste)"}
        </button>

        {/* Secondary camera capture shown only outside blocked iframes */}
        {canShowCamera && (
          <>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => loadImageFile(e.target.files?.[0])}
              className="file-hidden"
            />
            <button
              type="button"
              className="fixture-btn"
              onClick={() => cameraInputRef.current?.click()}
              disabled={busy}
            >
              Use Camera
            </button>
          </>
        )}

        <input
          type="text"
          className="question-input"
          placeholder={
            media.microphone === "blocked"
              ? "Type your question (mic blocked in Meet iframe)"
              : "Ask a question (e.g. 'Why isn't this bulb lit?')"
          }
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={busy}
        />

        <select
          aria-label="Language"
          className="lang-select"
          value={language}
          onChange={(e) => onLanguageChange(e.target.value)}
          disabled={busy}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="fixture-btn fixture-btn--active"
          disabled={busy}
        >
          {busy ? "Analyzing..." : "Snap & Simulate"}
        </button>
      </div>

      {previewUrl && (
        <div className="capture-preview">
          <img src={previewUrl} alt="Uploaded diagram preview" />
          <button
            type="button"
            className="fixture-btn"
            onClick={() => {
              setPreviewUrl(null);
              if (uploadInputRef.current) uploadInputRef.current.value = "";
              if (cameraInputRef.current) cameraInputRef.current.value = "";
            }}
          >
            Clear Image
          </button>
        </div>
      )}
    </form>
  );
}
