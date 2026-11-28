import type { MediaAccessState, MediaCapabilities } from "../meet/mediaCapabilities";
import type { MeetContextState } from "../meet/meetClient";

interface MeetStatusBarProps {
  meet: MeetContextState;
  media: MediaCapabilities;
  probing: boolean;
  onVerifyMedia: () => void;
}

function badgeClass(state: MediaAccessState): string {
  if (state === "available") return "pill pill--live";
  if (state === "blocked") return "pill pill--warn";
  return "pill";
}

function labelFor(name: string, state: MediaAccessState): string {
  switch (state) {
    case "available":
      return `${name}: OK`;
    case "blocked":
      return `${name}: Blocked`;
    case "unsupported":
      return `${name}: N/A`;
    default:
      return `${name}: Unverified`;
  }
}

/**
 * Compact status strip showing Google Meet side-panel session info and live
 * camera/microphone iframe capability verification.
 */
export function MeetStatusBar({
  meet,
  media,
  probing,
  onVerifyMedia,
}: MeetStatusBarProps) {
  const isMeet = meet.mode === "meet";
  const isBlocked = media.camera === "blocked" || media.microphone === "blocked";

  return (
    <section className="meet-bar" aria-label="Meet add-on status">
      <div className="meet-bar-row">
        <span className={`pill ${isMeet ? "pill--live" : "pill--accent"}`}>
          {isMeet
            ? `Meet ${meet.frameType === "SIDE_PANEL" ? "Side Panel" : "Main Stage"}${
                meet.meetingInfo?.meetingCode ? ` · ${meet.meetingInfo.meetingCode}` : ""
              }`
            : media.inIframe
              ? "Embedded Iframe"
              : "Standalone Browser"}
        </span>

        <span className={badgeClass(media.camera)}>
          {labelFor("Cam", media.camera)}
        </span>
        <span className={badgeClass(media.microphone)}>
          {labelFor("Mic", media.microphone)}
        </span>

        <button
          type="button"
          className="meet-verify-btn"
          onClick={onVerifyMedia}
          disabled={probing}
        >
          {probing ? "Checking..." : "Verify Cam/Mic"}
        </button>
      </div>

      <p className={`meet-bar-note ${isBlocked ? "meet-bar-note--warn" : ""}`}>
        {media.reason}
      </p>
    </section>
  );
}

